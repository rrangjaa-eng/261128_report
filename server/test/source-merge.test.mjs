// 자료 조각 합치기 한 벌(source-merge.mjs): 서버 저장·사이트 열기·확장 채우기가 함께 쓴다.
import { describe, expect, it } from "vitest";
import { mergeSource, mergeSources, mergeUploaded, sigText } from "../source-merge.mjs";

const D = (d) => `2026-12-${d}T00:00:00Z`, part = (d, more = {}) => ({ at: D(d), rows: [d], ...more });
const src = (parts, more = {}) => ({ label: "자료", parts, ...more });
const keys = (r) => Object.keys(r.source.parts).sort();

// 2026-12-28: 12월 4일 자료(통째로 받은 때 없음)를 가진 PC가 카드 한 조각만 새로 조회하자, 최신본의 다른 조각이 빠졌다.
describe("통째로 받은 때가 한쪽에만 있을 때", () => {
  const latest = src({ a: part(24), excel: part(24) }, { at: D(24) });
  it("보낸 쪽에 없는 최신본 조각을 버리지 않고, 새로 조회한 조각은 받는다", () => {
    const r = mergeSource(src({ a: part(28), old: part("04") }), latest);
    expect(keys(r)).toEqual(["a", "excel"]);   // old: 최신본이 통째로 받을 때 이미 없던 조각
    expect(r.source.parts.a.at).toBe(D(28));
    expect(r.source.at).toBe(D(24));
  });
  it("통째로 받은 뒤에 따로 조회한 조각은 남는다", () => {
    expect(keys(mergeSource(src({ extra: part(25) }), latest))).toEqual(["a", "excel", "extra"]);
  });
  it("한 번 합친 것을 다시 합쳐도 같다", () => {
    const once = mergeSource(src({ a: part(28), old: part("04") }), latest).source;
    expect(mergeSource(once, latest).source).toEqual(once);
    expect(sigText(mergeSource(latest, once).source)).toBe(sigText(once));
  });
});

describe("백업에서 되돌린 조각", () => {
  it("되돌린 때(put)로 견주어 최신본의 더 늦게 받은 조각에 밀리지 않고, 그 뒤에 받은 것에는 진다", () => {
    const mine = src({ a: part("04", { put: D(26) }) }, { at: D(26) });
    expect(mergeSource(mine, src({ a: part(24), b: part(24) }, { at: D(24) })).source.parts).toEqual(mine.parts);
    expect(mergeSource(mine, src({ a: part(28) }, { at: D(28) })).source.parts.a).toEqual(part(28));
  });
});

describe("올린 엑셀", () => {
  it("다른 PC에서 올린 파일과 합치고, 같은 이름은 늦게 올린 것", () => {
    const r = mergeUploaded(src({ x: part(10), same: part(11) }), src({ y: part("01"), same: part(10) }));
    expect(keys(r)).toEqual(["same", "x", "y"]);
    expect(r.source.parts.same.at).toBe(D(11));
  });
  it("지운 파일은 되살리지 않고, 지운 뒤 다시 올린 것은 남긴다", () => {
    const gone = src({}, { removed: { x: D(12) } });
    for (const [a, b] of [[gone, src({ x: part(10) })], [src({ x: part(10) }), gone]]) expect(mergeUploaded(a, b).source).toEqual(gone);
    const again = mergeUploaded(gone, src({ x: part(13) })).source;
    expect(again).toEqual(src({ x: part(13) }));
  });
});

describe("기기 자료 전체", () => {
  it("한쪽에만 있는 자료는 남기고, 최신본에서 가져온 자료를 알려 준다", () => {
    const r = mergeSources({ extension: { j: src({ a: part(24) }), only: src({ a: part(1 + 9) }) }, uploads: {} },
      { extension: { j: src({ a: part(28) }), more: src({ a: part(24) }) }, uploads: { u: src({ f: part(10) }) } });
    expect(Object.keys(r.extension).sort()).toEqual(["j", "more", "only"]);
    expect(r.extension.j.parts.a.at).toBe(D(28));
    expect(r.uploads.u.parts.f.at).toBe(D(10));
    expect(r.kept.sort()).toEqual(["j", "more", "u"]);
  });
  it("지문은 조각·뺀 기록의 순서가 달라도 같고, 되돌린 때가 다르면 다르다", () => {
    const a = src({ x: part(10), y: part(11) }, { removed: { p: "1", q: "2" } }), b = src({ y: part(11), x: part(10) }, { removed: { q: "2", p: "1" } });
    expect(sigText(a)).toBe(sigText(b));
    expect(sigText(src({ x: part(10, { put: D(12) }) }))).not.toBe(sigText(src({ x: part(10) })));
  });
});

// 자료 조각 합치기 한 벌(source-merge.mjs): 서버 저장·사이트 열기·확장 채우기가 함께 쓴다.
import { describe, expect, it } from "vitest";
import { mergeSource, mergeSources, mergeUploaded, restoredSources, sigText } from "../source-merge.mjs";
import { replacedSource } from "../../extension/src/lib.js";
import { keepPart } from "../../extension/src/auto-lib.js";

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
  // 자금계획·합계잔액처럼 받을 때마다 조각 이름이 바뀌는 자료는 최신본에 그 조각을 뺀 기록이 있다.
  it("최신본의 옛 뺀 기록이 되돌린 조각을 다시 지우지 않고, 되돌린 뒤에 뺀 것은 지운다", () => {
    const cloud = src({ b: part(24) }, { at: D(24), removed: { a: D("04") } });
    const back = restoredSources({ s: src({ a: part("04") }, { at: D("04") }) }, { s: cloud }, D(26), "extension").s;
    const once = mergeSource(back, cloud).source;
    expect(once.parts).toEqual({ a: part("04", { put: D(26) }) });
    expect(mergeSource(once, cloud).source).toEqual(once);
    expect(mergeSource(cloud, once).source.parts).toEqual(once.parts);
    expect(mergeSource(back, src({}, { removed: { a: D("04") } })).source.parts).toEqual(back.parts);
    const later = replacedSource(back, { c: [1] }, D(28), "자료");
    for (const [x, y] of [[later, back], [back, later]]) expect(Object.keys(mergeSource(x, y).source.parts)).toEqual(["c"]);
  });
  it("일부만 다시 받아 옛 조각을 남겨도 되돌린 때가 남는다", () => {
    const next = replacedSource(undefined, { a: keepPart(part("04", { put: D(26) })) }, D(28), "자료");
    expect(next.parts.a).toEqual(part("04", { put: D(26) }));
  });
});

// 사이트가 열 때 합친 것을 서버가 저장할 때 다시 합친다. 두 번 합쳐 달라지면 뺀 조각이 되살아난다.
describe("두 번 합치기", () => {
  it("처음 합칠 때 뺀 조각은 다시 합쳐도 돌아오지 않는다", () => {
    const cloud = src({ c27: part(27) }, { at: D(27), removed: { c26: D(26) } }), mine = src({ c28: part(28) }, { at: D(28) });
    const once = mergeSource(mine, cloud).source;
    expect(Object.keys(once.parts)).toEqual(["c28"]);
    expect(mergeSource(once, cloud).source).toEqual(once);
  });
  it("어떤 조각 모음이든 다시 합친 결과가 같다", () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const make = (side) => {
      const parts = {}, removed = {};
      for (const k of ["a", "b", "c", "d"]) {
        const r = rnd(4), t = `2026-12-${10 + rnd(15)}T00:00:0${side}Z`;
        if (r < 2) parts[k] = { at: t, rows: [side], ...(rnd(5) ? {} : { put: `2026-12-${25 + rnd(3)}T00:00:0${side}Z` }) };
        else if (r === 2) removed[k] = t;
      }
      const has = Object.keys(removed).length > 0;
      const newest = [...Object.values(parts).map((p) => p.put ?? p.at), ...Object.values(removed)].sort().at(-1) ?? D(10);
      return src(parts, { ...(has || rnd(2) ? { at: newest } : {}), ...(has ? { removed } : {}) });
    };
    for (let i = 0; i < 20_000; i++) {
      const a = make(1), b = make(2);
      for (const f of [mergeSource, mergeUploaded]) { const once = f(a, b).source; expect(sigText(f(once, b).source), JSON.stringify([a, b])).toBe(sigText(once)); }
    }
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

// 한 자리에 여러 해를 두는 자료: 그해를 받은 적 없는 PC(또는 앞 해를 지우던 옛 확장)가 통째로 받아도 다른 해 조각은 지우지 못한다(문제 분석 1-1 검토, 2026-12-29).
describe("한 자리에 여러 해를 두는 자료", () => {
  const ck = (y, x = "") => `dt_from=${y}0101&dt_to=${y}1231&gisu=1${x}`, J = (d) => `2027-01-${d}T00:00:00Z`, p = (at) => ({ at, rows: [at] });
  const both = (name, a, b) => [[a, b], [b, a]].map(([x, y]) => Object.keys(mergeSources({ extension: { [name]: x } }, { extension: { [name]: y } }).extension[name].parts).sort());
  const cloud = src({ [ck(2026)]: p(D(28)), [ck(2026, "&자료=엑셀")]: p(D(28)) }, { at: D(28) });
  it("옛 확장이 올해만 남기고 작년을 뺀 기록을 적어도 작년 카드 목록은 남는다", () => {
    const old = replacedSource(cloud, { [ck(2027)]: [1] }, J("05"), "카드");
    for (const k of both("wehago_card", old, cloud)) expect(k).toEqual([ck(2026), ck(2026, "&자료=엑셀"), ck(2027)]);
  });
  it("작년 조각이 없는 PC가 올해 것을 받아도 작년 것은 남는다(카드·작년 장부·재무상태표)", () => {
    for (const [name, key] of [["wehago_card", ck], ["wehago_journal_prev", (y) => `start_date=${y}0101&end_date=${y}1231`], ["wehago_trial_balance_prev", (y) => `ac_start_date=${y}0101&search_date=${y}1231`], ["wehago_bs", (y) => `year=${y}`]]) {
      const mine = src({ [key(2027)]: p(J("05")) }, { at: J("05") }), top = src({ [key(2026)]: p(D(28)) }, { at: D(28) });
      for (const k of both(name, mine, top)) expect(k, name).toEqual([key(2026), key(2027)]);
    }
  });
  it("같은 해를 다시 받으며 빠진 조각, 앞 세 해보다 오래된 해, 해가 없는 조각은 전처럼 뺀다", () => {
    const top = src({ [ck(2026)]: p(D(27)), [ck(2026, "&자료=엑셀")]: p(D(27)), [ck(2022)]: p(D(27)), x: p(D(27)) }, { at: D(27) });
    for (const k of both("wehago_card", src({ [ck(2026)]: p(D(28)) }, { at: D(28) }), top)) expect(k).toEqual([ck(2026)]);
  });
  it("결산 자료가 일부러 뺀 해(처분 전 자료)와 백업으로 되돌린 자료는 되살리지 않는다", () => {
    const top = src({ "year=2025": p(D(20)), "year=2026": p(D(20)) }, { at: D(20) });
    for (const k of both("wehago_bs", replacedSource(top, { "year=2026": [1] }, D(28), "재무"), top)) expect(k).toEqual(["year=2026"]);
    const back = restoredSources({ c: src({ [ck(2025)]: p(D(10)) }, { at: D(10) }) }, { c: cloud }, D(29), "extension").c;
    for (const k of both("wehago_card", back, cloud)) expect(k).toEqual([ck(2025)]);
  });
  it("두 번 합쳐도 같다", () => {
    const old = replacedSource(cloud, { [ck(2027)]: [1] }, J("05"), "카드"), m = (a, b) => mergeSources({ extension: { wehago_card: a } }, { extension: { wehago_card: b } }).extension.wehago_card;
    const once = m(old, cloud);
    expect(sigText(m(once, cloud))).toBe(sigText(once));
    expect(sigText(m(cloud, once))).toBe(sigText(once));
  });
});

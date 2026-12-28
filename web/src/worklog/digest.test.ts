// Claude 초안(큰일 묶기와 글): 모양 검사, 지운 일지 거르기, 확인 전에는 확정본에 안 들어가기.
import { describe, expect, it } from "vitest";
import { digestFaults, digestFor, liveDigest, readDigest, takeDigest, type Digest } from "./digest";
import { emptyWorklog, type Entry, type Report } from "./model";

const e = (id: string, date: string): Entry => ({ id, date, area: "기타", text: id, createdAt: "", updatedAt: "" } as Entry);
const D: Digest = { kind: "year", start: "2031-01-01", at: "2032-01-02T00:00:00.000Z", sum: ["한 해 문장"], topics: [{ name: "가", title: "가를 마침", what: "했다", mean: "뜻", ids: ["a", "b", "zz"], books: ["지원금"] }, { name: "나", ids: ["zz"] }], areas: { "기타": "주로" }, steps: [{ id: "b", text: "바꿈" }, { id: "zz", text: "없음" }], open: [{ id: "a", what: "남은 일", left: "제출" }] };
const r = { id: "r", kind: "year", start: "2031-01-01", end: "2031-12-31", version: 1, items: [], edits: {}, generatedAt: "2032-01-01T00:00:00Z" } as Report;

describe("초안 모양", () => {
  it("정해진 칸만 꺼내고 모르는 칸은 버린다", () => {
    expect(readDigest({ ...D, 몰래: 1, topics: [{ ...D.topics[0], 금액: 5 }] })).toEqual({ ...D, topics: [D.topics[0]] });
  });
  it("보고 종류·첫날·쓴 때가 어긋나면 없는 것으로 본다", () => {
    expect(readDigest({ ...D, kind: "week" })).toBeNull();
    expect(readDigest({ ...D, start: "2031-02-01" })).toBeNull();
    expect(readDigest({ ...D, at: "어제" })).toBeNull();
    expect(readDigest(null)).toBeNull();
  });
  it("한 일지는 한 주제에만 든다(앞 주제)", () => {
    expect(readDigest({ ...D, topics: [{ name: "가", ids: ["a", "a"] }, { name: "나", ids: ["a", "b"] }] })!.topics.map((t) => t.ids)).toEqual([["a"], ["b"]]);
  });
  it("저장하면 안 되는 글(금액·주소)이나 너무 긴 글이 어디인지 알린다", () => {
    expect(digestFaults(D)).toEqual([]);
    expect(digestFaults({ ...D, sum: ["3,000,000원 받음"] }).join()).toContain("요약");
    expect(digestFaults({ ...D, topics: [{ name: "가", what: "a@b.com 에 보냄", ids: ["a"] }] }).join()).toContain("주제 1");
    expect(digestFaults({ ...D, topics: [{ name: "가", what: "가".repeat(400), ids: ["a"] }] }).join()).toContain("주제 1");
  });
});

describe("지금 일지에 맞추기", () => {
  it("없는 일지 번호는 빼고, 남은 일지가 없는 주제·연표·남은 일은 버린다", () => {
    const x = liveDigest(D, [e("a", "2031-02-01"), e("b", "2031-01-01")]);
    expect(x.topics.map((t) => [t.name, t.entries.map((y) => y.id)])).toEqual([["가", ["b", "a"]]]);
    expect(x.steps.map((s) => s.text)).toEqual(["바꿈"]);
    expect(x.open).toHaveLength(1);
  });
});

describe("보고서에 붙이기", () => {
  it("보고서에 아직 없으면 받은 초안 가운데 가장 새것을 확인 전으로 보인다", () => {
    const x = digestFor(r, [{ ...D, sum: ["옛것"], at: "2032-01-01T00:00:00.000Z" }, D, { ...D, start: "2030-01-01" }]);
    expect(x.digest!.sum).toEqual(["한 해 문장"]);
    expect(x.digest!.ok).toBeUndefined();
    expect(x.newer).toBeNull();
  });
  it("보고서에 둔 글이 이기고, 더 새 초안이 오면 알리기만 한다", () => {
    const mine = takeDigest(r, { ...D, sum: ["고친 글"] }, "2032-01-03T00:00:00Z", true);
    expect(mine.digest!.ok).toBe("2032-01-03T00:00:00Z");
    const x = digestFor(mine, [{ ...D, at: "2032-01-05T00:00:00.000Z" }]);
    expect(x.digest!.sum).toEqual(["고친 글"]);
    expect(x.newer!.at).toBe("2032-01-05T00:00:00.000Z");
  });
  it("확정본에는 붙이지 않고, 확정본의 글은 바꿀 수 없다", () => {
    const c = { ...r, confirmed: { at: "", items: [], html: "" } };
    expect(digestFor(c, [D]).digest).toBeNull();
    expect(() => takeDigest(c, D, "2032-01-03T00:00:00Z", true)).toThrow();
  });
  it("빈 업무일지에서도 깨지지 않는다", () => expect(liveDigest(D, emptyWorklog().entries).topics).toEqual([]));
});

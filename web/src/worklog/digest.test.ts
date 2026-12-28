// Claude 초안(주요 과제 묶기와 글): 모양 검사, 지운 일지 거르기, 확인 전에는 확정본에 안 들어가기.
import { describe, expect, it } from "vitest";
import { digestFaults, digestFor, liveDigest, readDigest, takeDigest, type Digest } from "./digest";
import { emptyWorklog, type Entry, type Report } from "./model";

const e = (id: string, date: string): Entry => ({ id, date, area: "기타", text: id, createdAt: "", updatedAt: "" } as Entry);
const D: Digest = { kind: "year", start: "2031-01-01", at: "2032-01-02T00:00:00.000Z", sum: ["한 해 문장입니다."], topics: [{ name: "가", title: "가를 마침", what: "했습니다.", mean: "뜻입니다.", ids: ["a", "b", "zz"], books: ["지원금"] }, { name: "나", ids: ["zz"] }], areas: { "기타": "주로" }, steps: [{ id: "b", text: "바꿈" }, { id: "zz", text: "없음" }], open: [{ id: "a", what: "남은 일", left: "제출" }] };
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
    expect(digestFaults({ ...D, topics: [{ name: "가", what: "a@b.com 에 보냄", ids: ["a"] }] }).join()).toContain("과제 1");
    expect(digestFaults({ ...D, topics: [{ name: "가", what: "가".repeat(400), ids: ["a"] }] }).join()).toContain("과제 1");
  });
  it("글자 수에 맞춰 자른 글도 다시 읽으면 그대로다", () => {
    const x = readDigest({ ...D, sum: [`${"가".repeat(89)} 나다`], topics: [{ name: `${"가".repeat(23)} 나`, ids: ["a"] }] })!;
    expect(x.sum[0]).toBe("가".repeat(89)); expect(readDigest(x)).toEqual(x);
  });
  it("보고서에 쓰지 않는 말투(사용자 2026-12-28 「큰일이었다, 큰일 이런게 업무적 용어는 아니고」)는 어느 칸에 있든 거절하고 무슨 말인지 알린다", () => {
    for (const s of ["퇴직연금 납입이 가장 큰 일이었다.", "이어진 큰일은 두 가지다.", "나갈 돈을 확인", "되풀이한 일"]) {
      expect(digestFaults({ ...D, sum: [s] }).join(), s).toMatch(/요약\(보고서 용어 아님: .+\)/);
      expect(digestFaults({ ...D, topics: [{ name: "가", mean: s, ids: ["a"] }] }).join(), s).toContain("과제 1(보고서 용어 아님");
    }
    for (const s of ["주요 과제는 퇴직연금 도입입니다.", "규모가 큰 일정을 조정했습니다.", "큰 일본 거래처에 송금했습니다.", "돈의문 행사를 정산했습니다."]) expect(digestFaults({ ...D, sum: [s] }), s).toEqual([]);
  });
  it("요약·한 일·의미의 문장은 대표에게 보고하는 말투(…니다.)로 끝나야 한다(사용자 2026-12-28 「실장이 대표에게 보고하는 말투로 바꿔」)", () => {
    for (const s of ["서류를 제출했다.", "서류 제출", "서류를 제출했습니다. 은행도 방문했다."]) {
      expect(digestFaults({ ...D, sum: [s] }), s).toEqual(["요약(보고 말투 아님: 문장 끝은 「…니다.」)"]);
      for (const k of ["what", "mean"]) expect(digestFaults({ ...D, topics: [{ ...D.topics[0], [k]: s }] }), `${k} ${s}`).toEqual(["과제 1(보고 말투 아님: 문장 끝은 「…니다.」)"]);
    }
    expect(digestFaults({ ...D, sum: ["보증(4.17 만기)을 연장했습니다. 대출도 연장했습니다."] })).toEqual([]);
    for (const s of ["12. 9. 보증을 연장했습니다.", "보증(12. 9. 만기)을 연장했습니다.", "2031. 3. 4. 신청했습니다.", "No. 3 프로젝트를 정산했습니다."]) expect(digestFaults({ ...D, sum: [s] }), s).toEqual([]);   // 날짜와 번호의 점은 문장 끝이 아니다
    for (const s of ["제출했다.연장했습니다.", "제출했다! 연장했습니다.", "담당은 아니다.", "안쪽 주머니다.", "제출했습니다(12월 완료)."]) expect(digestFaults({ ...D, sum: [s] })[0], s).toContain("보고 말투");
  });
  it("「원」 없이 적은 금액은 뒤에 무슨 말이 와도 거절하고, 만기일과 개수는 받는다", () => {
    const f = (s: string) => digestFaults({ ...D, areas: { 기타: s } });
    for (const s of ["3억 만기", "3억만기", "3억기한", "3억기업은행", "3억 건물", "3억 회수", "5000만 기준", "5000만기준", "5천만기금", "5000만 개선", "3만 부담"]) expect(f(s), s).toEqual(["분야 기타"]);
    for (const s of ["4.17 만기", "4/17 만기를 연장", "4/17만기연장", "1만 명", "2만 건을 발행", "3만 장씩"]) expect(f(s), s).toEqual([]);
  });
  it("쓰지 않는 말은 조사가 무엇이든 거절하고, 다른 낱말은 막지 않는다", () => {
    const f = (s: string) => digestFaults({ ...D, areas: { 기타: s } }).join();
    for (const s of ["큰일의 정리", "큰일부터 처리", "큰일들", "큰일(보증)", "큰 일이었습니다", "큰 일을 처리", "돈의 흐름", "돈에 관한 일", "돈만 확인", "되풀이"]) expect(f(s), s).toContain("보고서 용어 아님");
    for (const s of ["큰 일은행 거래", "큰 일이월 처리", "돈까스 도시락"]) expect(f(s), s).toBe("");
  });
  it("번호나 글이 빠진 줄은 말없이 빼지 않고 어느 줄인지 알린다", () => {
    expect(digestFaults({ ...D, steps: [{ text: "번호 없음" }], open: [{ id: "a", left: "글 없음" }], topics: [{ ...D.topics[0], ids: [5, "a"] }] })).toEqual(["과제 1 일지 번호", "절차 1 일지 번호나 글", "미완료 업무 1 일지 번호나 글"]);
  });
  it("1쪽에 싣는 과제는 한 일과 의미가 모두 있어야 한다(사용자 2026-12-28 「의미는 넣어야지!」)", () => {
    const { mean, what, ...t } = D.topics[0]!;
    expect(digestFaults({ ...D, topics: [{ ...t, what }] })).toEqual(["과제 1 의미"]);
    expect(digestFaults({ ...D, topics: [{ ...t, mean }] })).toEqual(["과제 1 한 일"]);
    expect(digestFaults({ ...D, topics: [{ name: "나", ids: ["a"] }] })).toEqual([]);
  });
  it("이름 없는 주제와 원 없이 적은 금액도 알린다", () => {
    expect(digestFaults({ ...D, topics: [{ title: "제목만", ids: ["a"] }] }).join()).toContain("과제 1 이름");
    for (const s of ["3억 받음", "1.2억 규모", "5000만 줄임", "3천만 절감", "12000000 입금"]) expect(digestFaults({ ...D, sum: [s] }), s).toContain("요약");
    for (const s of ["2031년 12건을 처리했습니다.", "참석 1만 명 행사였습니다.", "발주 4500012345를 정리했습니다."]) expect(digestFaults({ ...D, sum: [s] }), s).toEqual([]);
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
    expect(x.digest!.sum).toEqual(["한 해 문장입니다."]);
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

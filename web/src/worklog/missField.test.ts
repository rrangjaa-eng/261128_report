import { describe, it, expect } from "vitest";
import { missField } from "./uiParts";
import { entryProblems } from "./model";

// 적기 창 3탭: 저장이 막히면 막힌 칸이 든 탭을 연다. 오류 글마다 칸 이름이 있어야 한다.
describe("missField", () => {
  it("저장 화면이 내는 오류마다 칸 이름을 돌려준다", () => {
    const cases: [string, string][] = [
      ["남은 일을 「다음 할 일」에 입력하세요.", "nextWhat"],
      ["할 일을 끝내려면 결과(무엇이 됐는지)를 입력하세요.", "result"],
      ["일지를 완료하려면 결과(무엇이 됐는지)를 입력하세요.", "result"],
      ["결과를 누가 확인했는지 「확인해 준 사람」에 입력하세요(본인이 확인했으면 「본인」).", "resultBy"],
      ["받은 결정은 무엇을 결정했는지도 입력하세요.", "decWhat"],
      ["대표께 알렸거나 대표가 지시한 일입니다. 결과를 누구에게 확인받았는지 「확인해 준 사람」에 입력하세요.", "resultBy"],
      ["확정 금액은 근거 번호(입금 전표·세금 신고 등)를 함께 넣으세요.", "eu"],
    ];
    for (const [msg, name] of cases) expect(missField(msg)).toBe(name);
  });
  it("entryProblems 가 낼 수 있는 오류는 모두 칸을 가린다(새 오류를 더하면 여기도)", () => {
    const bad = entryProblems({
      date: "x", area: "없음" as never, text: " ", qty: [{ item: "", unit: "", amount: -1 }],
      detail: {
        resultDate: "2099-01-01", next: { what: "", due: "x" }, nextMore: [{ what: "", due: "2026-01-01" }],
        evidence: [{ mail: { date: "x", who: "", subject: "", gist: "" } } as never],
        decision: { by: "", date: "x" } as never, impact: { type: "기타", other: "", amount: -1, status: "확정" } as never,
        toldOn: "x", askedOn: "x", trigger: "없음" as never,
      } as never,
    }, "2026-12-17");
    expect(bad.length).toBeGreaterThan(10);
    for (const m of bad) expect(missField(m), m).not.toBe("");
  });
  it("모르는 오류는 빈 값(지금 탭 그대로)", () => {
    expect(missField("알 수 없는 오류")).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { qField, qForm } from "./field";

describe("결산 입력 칸 그리기는 qField 하나", () => {
  it("고르기: 빈 칸 「미확인」, 저장 값은 키 그대로·보이는 글자는 업무 용어", () => {
    const h = qField({ key: "badDebtBook", label: "결산 때 쌓나요?", options: ["안 쌓음", "쌓음"] });
    expect(h).toBe(`<label class="q"><span class="q-label">결산 때 쌓나요?</span><select data-q="badDebtBook"><option value="">미확인</option><option value="안 쌓음">미설정</option><option value="쌓음">설정</option></select></label>`);
  });
  it("숫자 칸: number 는 소수 키패드, int 는 숫자 키패드, date 는 날짜", () => {
    expect(qField({ key: "a", label: "율(%)", kind: "number" })).toContain(`<input data-q="a" type="number" step="any" inputmode="decimal">`);   // step 이 없으면 브라우저가 소수를 막아 저장이 안 된다
    expect(qField({ key: "b", label: "금액(원)", kind: "int" })).toContain(`<input data-q="b" type="number" inputmode="numeric">`);
    expect(qField({ key: "c", label: "날", kind: "date" })).toContain(`<input data-q="c" type="date">`);
    expect(qField({ key: "d", label: "이름" })).toContain(`<input data-q="d" type="text">`);
  });
  it("값·고른 것·도움말·다른 속성·빈 칸 없음", () => {
    expect(qField({ key: "n", label: "이름", value: `가"나` })).toContain(`value="가&quot;나"`);
    const s = qField({ key: "w", label: "급여", options: [["", "x"], ["E1", "[E1] 홍"]], empty: null, value: "E1", hint: "도움" });
    expect(s).toContain(`<option value="E1" selected>[E1] 홍</option>`);
    expect(s).toContain(`<span class="meta">도움</span>`);
    expect(s).not.toContain("미확인");
    expect(qField({ key: "by", label: "누구", attr: "data-law-by", options: [["세무사", "세무사"]], empty: null })).toContain(`<select data-law-by>`);
    expect(qField({ key: "src", label: "확인처", attr: "data-law-src", placeholder: "예: 고시" })).toContain(`<input data-law-src type="text" placeholder="예: 고시">`);
  });
  it("저장 칸 묶음", () => {
    expect(qForm("제목", "<i></i>", "설명")).toBe(`<form class="closing-form"><h4>제목</h4><p class="meta">설명</p><i></i><button type="submit" class="tool-btn">저장하고 재계산</button></form>`);
  });
});

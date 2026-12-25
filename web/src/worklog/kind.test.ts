import { describe, expect, it } from "vitest";
import { autoKind, guessKind, learnKind, setKind } from "./kind";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { mergeWorklog } from "./store";

const NOW = "2099-01-05T01:00:00Z";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", text, qty: [], caseId: null, createdAt: NOW, updatedAt: NOW, ...x });
const wlOf = (...entries: Entry[]): Worklog => ({ ...emptyWorklog(), entries });
const k = (text: string, wl = wlOf(), x: Partial<Entry> = {}) => guessKind({ text, ...x }, wl).kind;

describe("업무 구분을 시스템이 정함(사용자 2026-12-25)", () => {
  it("잘못된 것을 찾거나 바로잡은 일은 이슈", () => {
    for (const t of ["가상상사 계산서 중복 발행 확인", "지급요청 금액 오류로 반려", "수정세금계산서 발급 요청", "가상물산 오입금 반환", "법인카드 결제 실패 원인 확인", "계좌 변경 증빙 요청 뒤 지급", "입금자 모름 확인", "카드 거래거절 문의"]) expect([t, k(t)]).toEqual([t, "이슈"]);
  });
  it("일하는 방법을 새로 정하거나 바꾼 일은 개선", () => {
    for (const t of ["지급요청 양식 변경 전사 공지", "프로젝트번호 필수 기재 전사 공지", "법인카드 증빙 제출 의무화", "전표 입력 자동화", "업무 매뉴얼 작성", "정산 절차 신설", "번호 필수 기재를 전사에 공지했다"]) expect([t, k(t)]).toEqual([t, "개선"]);
  });
  it("평소 하는 일은 정기", () => {
    for (const t of ["12월 급여 이체", "대량이체 파일 작성", "법인카드 전표 입력", "계정정보 전달", "거래처명 기재로 발행", "거래처에 결제 방법 안내", "지급 절차 안내"]) expect([t, k(t)]).toEqual([t, "정기"]);
  });
  it("미수금 같은 약한 말은 여러 날 되풀이하면 정기, 처음이면 이슈", () => {
    expect(k("미수금_가상상사 입금 요청")).toBe("이슈");
    const wl = wlOf(en("a", "2099-01-02", "미수금_나상사"), en("b", "2099-01-03", "미수금_다상사"), en("c", "2099-01-04", "미수금_라상사"));
    expect(guessKind({ text: "미수금_가상상사 입금 요청" }, wl)).toEqual({ kind: "정기", why: "같은 일을 3일 적음" });
  });
  it("되풀이하는 일이라도 오류를 바로잡은 날은 이슈", () => {
    const wl = wlOf(en("a", "2099-01-02", "대량이체"), en("b", "2099-01-03", "대량이체"), en("c", "2099-01-04", "대량이체"));
    expect(k("대량이체 계좌 오류 수정", wl)).toBe("이슈");
  });
  it("전표·승인 초안과 반복 업무는 글에 무슨 말이 있어도 정기", () => {
    expect(k("지급요청 오류", wlOf(), { drafts: [{ id: "초안|전표|2099-01-05", n: 1 }] })).toBe("정기");
    const wl: Worklog = { ...wlOf(), routines: [{ id: "r", title: "미지급금 점검", area: "기타", every: "month", day: 5, createdAt: NOW, updatedAt: NOW }] };
    expect(guessKind({ text: "미지급금 점검" }, wl).why).toBe("반복 업무");
  });
  it("발견한 문제나 효과를 적었으면 정기가 아님", () => {
    expect(k("거래처 확인", wlOf(), { detail: { problem: "금액이 다름" } })).toBe("이슈");
    expect(k("거래처 확인", wlOf(), { detail: { impact: { type: "돈을 받아 옴" } } })).toBe("이슈");
    expect(k("거래처 확인", wlOf(), { detail: { impact: { type: "시간·다시 작업을 줄임" } } })).toBe("개선");
    expect(k("거래처 확인", wlOf(), { detail: { result: "확인함", resultDate: "2099-01-05" } })).toBe("정기");   // 결과만으로는 바꾸지 않음
  });
  it("이어진 사안이 있으면 그 사안의 구분", () => {
    const wl: Worklog = { ...wlOf(), cases: [{ id: "c", title: "가상 건", area: "기타", kind: "개선", createdAt: NOW, updatedAt: NOW }] };
    expect(k("전달", wl, { caseId: "c" })).toBe("개선");
  });
  it("고치면 그 일지가 바뀌고 같은 표현에 기억한다", () => {
    const wl = setKind(wlOf(en("a", "2099-01-05", "가상상사 3건 확인", { kind: "정기", kindWhy: "평소 하는 일" })), "a", "이슈", NOW);
    expect(wl.entries[0]).toMatchObject({ kind: "이슈" });
    expect(wl.entries[0].kindWhy).toBeUndefined();
    expect(guessKind({ text: "가상상사 5건 확인" }, wl)).toEqual({ kind: "이슈", why: "전에 고친 같은 표현" });
  });
  it("자동으로 정한 일지에는 까닭이 남는다", () => {
    expect(autoKind(wlOf(en("a", "2099-01-05", "이중 지급 확인")), "a").entries[0]).toMatchObject({ kind: "이슈", kindWhy: "「이중」" });
  });
  it("두 기기에서 고친 표현을 합치고 나중 것이 이긴다", () => {
    const a = learnKind(wlOf(), "가 확인", "이슈", "2099-01-01T00:00:00Z"), b = learnKind(learnKind(wlOf(), "가 확인", "정기", "2099-01-02T00:00:00Z"), "나 확인", "개선", NOW);
    expect(mergeWorklog(b, a).kindLearn).toMatchObject({ "가 확인": { kind: "정기" }, "나 확인": { kind: "개선" } });
  });
});

import { describe, expect, it } from "vitest";
import { DUTIES, DUTY_OF, dutyOf, dutySummary, guessRole, guessTrigger, setRole, setTrigger } from "./duty";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { mergeWorklog } from "./store";
import { WORK_TYPES } from "./worktype";

const NOW = "2099-01-05T01:00:00Z", LATER = "2099-01-06T01:00:00Z";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", text, qty: [], caseId: null, createdAt: NOW, updatedAt: NOW, ...x });
const wlOf = (...entries: Entry[]): Worklog => ({ ...emptyWorklog(), entries });
const role = (text: string, x: Partial<Entry> = {}, wl = wlOf()) => guessRole({ text, ...x }, wl).role;
const why = (text: string, x: Partial<Entry> = {}, wl = wlOf()) => guessTrigger({ text, ...x }, wl).trigger;

describe("역할 다섯(사용자 2026-12-25 「직원의 역할이 잘 보일 수 있도록」)", () => {
  it("모든 업무 종류가 다섯 역할 가운데 하나에 든다", () => {
    for (const t of WORK_TYPES) expect(DUTIES).toContain(DUTY_OF[t]);
    expect(new Set(Object.values(DUTY_OF)).size).toBe(5);
  });
  it("일지 글로 역할을 정한다", () => {
    const d = (t: string) => dutyOf({ text: t }, wlOf());
    expect([d("매출세금계산서 발행"), d("이번 주 대량이체"), d("2월 급여대장 작성"), d("법인카드 영수증 정리"), d("의무교육 확인서 작성")]).toEqual(["회계·세무", "자금", "인사·급여", "구매·카드", "총무"]);
  });
});

describe("무엇을 했나·왜 시작했나 이름표", () => {
  it("적어 둔 값이 먼저다", () => {
    expect(role("급여대장 작성", { detail: { role: "검토" } })).toBe("검토");
    expect(why("팀 요청으로 처리", { detail: { trigger: "스스로" } })).toBe("스스로");
  });
  it("글의 마지막 동작으로 정하고, 요청받은 말은 조율로 보지 않는다", () => {
    expect(role("페이먼트 2건을 반려하고 재등록을 안내했다")).toBe("조율");
    expect(role("행사 증빙 수령 확인")).toBe("검토");
    expect(role("매출 세금계산서 발행")).toBe("직접 처리");
    expect(role("팀카드로 결제하도록 승인했다")).toBe("최종 승인");
    expect(role("당일출금_기획2팀요청건 이체")).toBe("직접 처리");
    expect(role("자금보고서 작성·대표 결재 요청")).toBe("직접 처리");
  });
  it("모르면 비워 둔다", () => {
    expect(role("팀장 면담")).toBeNull();
    expect(why("급여대장 작성")).toBeNull();
  });
  it("승인 초안은 승인, 전표 초안은 처리", () => {
    expect(role("지급요청 대표 승인 2건", { drafts: [{ id: "초안|대표 승인|2099-01-05", n: 2, made: "x" }] })).toBe("최종 승인");
    expect(role("장부 전표 4건", { drafts: [{ id: "초안|전표|2099-01-05", n: 4, made: "x" }] })).toBe("직접 처리");
  });
  it("왜 시작했나: 지시·요청·발견을 읽고, 내가 부탁한 것은 요청받은 일로 보지 않는다", () => {
    expect(why("대표 지시로 임차 계약 검토")).toBe("대표 지시");
    expect(why("기획2팀 요청으로 당일 출금")).toBe("다른 부서 요청");
    expect(why("중복 지급요청 2건을 발견해 보류")).toBe("스스로");
    expect(why("기획1팀에 증빙을 요청했다")).toBeNull();
  });
  it("고치면 그 일지에 남고 같은 표현도 기억한다. 비울 수도 있다", () => {
    let wl = wlOf(en("a", "2099-01-05", "3월 면담 기록"), en("b", "2099-01-06", "4월 면담 기록"));
    wl = setTrigger(setRole(wl, "a", "조율", LATER), "a", "대표 지시", LATER);
    expect(wl.entries[0]!.detail).toEqual({ role: "조율", trigger: "대표 지시" });
    expect(guessRole(wl.entries[1]!, wl).role).toBe("조율");
    expect([role("중복 지급 요청 발견"), role("팀에 지급 요청 서류 요청")]).toEqual([null, "조율"]);   // 지급 요청은 서류 이름
    expect(guessTrigger(wl.entries[1]!, wl).trigger).toBe("대표 지시");
    wl = setRole(wl, "a", null, "2099-01-07T01:00:00Z");
    expect(wl.entries[0]!.detail).toEqual({ trigger: "대표 지시" });
    expect(guessRole(wl.entries[1]!, wl).role).toBeNull();
  });
  it("다른 기기 것과 합쳐도 고친 표현이 남는다", () => {
    const a = setRole(wlOf(en("a", "2099-01-05", "면담 기록")), "a", "조율", LATER), b = wlOf(en("a", "2099-01-05", "면담 기록"));
    expect(mergeWorklog(b, a).roleLearn).toEqual(a.roleLearn);
    const c = setTrigger(b, "a", "스스로", LATER);
    expect(mergeWorklog(c, b).triggerLearn).toEqual(c.triggerLearn);
  });
});

describe("역할별 요약(화면과 인쇄본이 함께 씀)", () => {
  const S = "2099-01-01", E = "2099-01-31";
  const wl = wlOf(
    en("a", "2099-01-05", "매출 세금계산서 발행"), en("b", "2099-01-06", "매입 계산서 중복 발견", { detail: { trigger: "스스로", action: "정리를 요청", result: "취소됨" } }),
    en("c", "2099-01-07", "당일 이체", { detail: { trigger: "다른 부서 요청" } }), en("d", "2099-02-01", "이체"), en("x", "2099-01-08", "이체", { deleted: true }));
  it("다섯 역할이 늘 순서대로 나오고 건수의 합이 일지 건수와 같다", () => {
    const xs = dutySummary(wl, S, E);
    expect(xs.map((x) => x.duty)).toEqual([...DUTIES]);
    expect(xs.map((x) => x.count)).toEqual([2, 1, 0, 0, 0]);
  });
  it("눈여겨볼 일은 스스로 → 대표 지시 → 다른 부서 → 늘 하는 일 순서로 고르고, 적힌 칸만 쓴다", () => {
    const n = dutySummary(wl, S, E)[0]!.notes[0]!;
    expect(n.entry.id).toBe("b"); expect(n.tag).toBe("자체 수행");
    expect(n.text).toBe("매입 계산서 중복 발견. 조치: 정리를 요청. 결과: 취소됨");
  });
  it("한 일과 똑같이 적은 칸은 되풀이하지 않는다", () => {
    const wl = wlOf(en("a", "2099-01-05", "1월 급여대장 작성", { detail: { action: " 1월 급여대장  작성. ", result: "작성 완료" } }));
    const n = dutySummary(wl, "2099-01-01", "2099-01-31").flatMap((x) => x.notes)[0]!;
    expect(n.text).toBe("1월 급여대장 작성. 결과: 작성 완료");
  });
  it("전표·승인 초안을 그대로 넣은 일지는 건수로만 세고 눈여겨볼 일로 고르지 않는다(전표 건수 문장이 따로 있음). 직접 고르면 싣는다", () => {
    const d = en("d1", "2099-01-05", "장부 전표 3건 입력(카드 3)", { drafts: [{ id: "초안|전표|2099-01-05", n: 3, made: "장부 전표 3건 입력(카드 3)" }] });
    expect(dutySummary(wlOf(d), S, E)[0]).toMatchObject({ count: 1, notes: [] });
    expect(dutySummary(wlOf(d), S, E, { "회계·세무": ["d1"] })[0]!.notes).toHaveLength(1);
  });
  it("직접 고른 일이 먼저다. 지운 일지를 고른 것은 무시한다", () => {
    expect(dutySummary(wl, S, E, { "회계·세무": ["a"] })[0]!.notes.map((n) => n.entry.id)).toEqual(["a"]);
    expect(dutySummary(wl, S, E, { 자금: ["x"] })[1]!.notes.map((n) => n.entry.id)).toEqual(["c"]);
  });
  it("일지로 옮기지 않은 이체 기록은 자금에 세고, 자료 수집은 세지 않는다", () => {
    const ev = (id: string, type: "이체 파일" | "자료 수집") => ({ id, type, at: NOW, date: "2099-01-05", label: "x" });
    const w: Worklog = { ...wl, events: [ev("이체 파일|1", "이체 파일"), ev("자료 수집|1", "자료 수집")] };
    expect(dutySummary(w, S, E).map((x) => x.count)).toEqual([2, 2, 0, 0, 0]);
  });
});

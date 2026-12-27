import { describe, expect, it } from "vitest";
import { emptyWorklog, KIND_LABEL, type Entry, type ReportKind, type Worklog } from "./model";
import { periodLabel, periodOf, prevPeriod } from "./aggregate";
import { periodWord } from "../calc/viewyear";
import { editLine, newReport } from "./draft";
import { DUTIES, DUTY_SCOPE } from "./duty";
import { detailHtml, reportHtml } from "./paper";
import { flowHtml } from "./flow";
import { mergeWorklog } from "./store";
import { setLedger } from "./ledger";
import { whoHtml, whoOf } from "./uiParts";

const D = "2099-01-05", t = `${D}T01:00:00Z`; // 테스트용 가상 자료(서울 10:00)
const en = (id: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date: D, area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: [en("a", "매출 세금계산서 발행"), en("b", "2월 급여대장 작성", { createdAt: `${D}T02:20:00Z`, minutes: 77 }),
  en("c", "복합기 교체 견적 비교", { kind: "이슈", caseId: "c", detail: { decisionNeeded: "업체 선정" } })], cases: [{ id: "c", title: "복합기 교체", area: "총무", createdAt: t, updatedAt: t } as never] };
const KINDS: ReportKind[] = ["day", "week", "month", "year"];
const doc = (k: ReportKind, w = wl, f = (r: ReturnType<typeof newReport>) => r) => reportHtml(f(newReport(w, k, D, "r", t)), w, "2099-01-09");
const BRIEF = new Set<ReportKind>(["month", "year"]);   // 두 쪽: 주요 업무 → 처리 현황·진행 중(사용자 2026-12-27)
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

describe("업무 보고 양식(사용자 2026-12-25 「1안 총괄·처리 내역·진행 중」)", () => {
  for (const k of KINDS) it(`${KIND_LABEL[k]}: ${BRIEF.has(k) ? "주요 업무 → 처리 현황" : "총괄 → 처리 내역"} → 진행 중, 결재란과 결정 요청 없음`, () => {
    const h = doc(k), s = text(h);
    expect(s).toContain(`|${KIND_LABEL[k]} 업무 보고|`);
    const at = [BRIEF.has(k) ? "1. 주요 업무" : "1. 업무 총괄", BRIEF.has(k) ? "2. 업무 처리 현황" : "업무 처리 내역|", "3. 진행 중인 업무"].map((x) => s.indexOf(x)); expect(at.every((x, i) => x > (at[i - 1] ?? 0))).toBe(true);
    for (const d of DUTIES) expect(s.split(BRIEF.has(k) ? `|${d}|` : DUTY_SCOPE[d]).length).toBeGreaterThan(1);
    expect(s).toMatch(BRIEF.has(k) ? /\|계 \|\(완료 업무 2건, 진행 업무 1건\)\|.*\|3\|/ : /\|계\|.*3건\|.*2건\|.*1건\|/);
    expect(h).not.toMatch(/결재|정하실|class="approve|성과|업체 선정|자료 수집/);
  });
  it("붙임과 본인 화면의 날짜별 내역은 업무 내역부터 시작한다", () => {
    expect(text(doc("week"))).toMatch(/업무 처리 내역\(날짜별\) 1부\|\s*\|붙임\|\s*\|1\. 주간 업무 내역/);
    expect(text(detailHtml(newReport(wl, "month", D, "r", t), wl, "2099-01-09"))).toMatch(/^[|\s]*1\. 월간 업무 내역/);
  });
  it("처리 시각은 일일에만, 걸린 시간은 어디에도 싣지 않는다(사용자 2026-12-25)", () => {
    expect(text(doc("day"))).toMatch(/\|11:20\|/); expect(text(doc("day"))).not.toContain("~ 11:20");
    for (const k of ["week", "month", "year"] as const) expect(text(doc(k))).not.toMatch(/11:20|처리 시각/);
    for (const k of ["day", "week", "month", "year"] as const) expect(text(doc(k))).not.toMatch(/1시간 17분|걸린 시간/);
  });
  it("적은 부서·이름·직함이 작성과 수신에, 안 적으면 기본값", () => {
    expect(text(doc("week"))).toContain("|재무 담당 / 대표이사|");
    const w: Worklog = { ...wl, paper: { from: { dept: "관리팀", name: "가나다", title: "과장", at: t }, to: { dept: "", name: "라마바", title: "대표이사", at: t } } };
    for (const k of KINDS) expect(text(doc(k, w))).toContain("|관리팀 가나다 과장 / 라마바 대표이사|");
    const f = flowHtml(w, null, D, D); expect(text(f)).toContain("|관리팀 가나다 과장 / 라마바 대표이사|"); expect(f).not.toMatch(/결재|approve/);
  });
  it("행 수정에서 뺀 줄은 첫 장에도 없고 고친 제목은 첫 장에도 나온다", () => {
    const h = doc("week", wl, (r) => { const k = (id: string) => r.items.find((x) => x.key.startsWith("w:") && x.refs.includes(id))!; const b = k("b");
      return editLine(editLine(r, k("a").key, k("a").text, t, true), b.key, b.text.replace("2월 급여대장 작성", "급여 자료 확정"), t); });
    expect(text(h)).not.toContain("매출 세금계산서 발행"); expect(text(h)).toContain("급여 자료 확정"); expect(text(h)).not.toContain("2월 급여대장 작성");
  });
  it("붙임이 있으면 첫 장 아래에 적고, 일일·월간·연간은 붙임이 없다", () => {
    expect(text(doc("week"))).toContain("업무 처리 내역(날짜별) 1부"); for (const k of ["day", "month", "year"] as const) expect(doc(k)).not.toContain("붙임");
  });
  it("장부 전표만 있는 날도 처리 내역이나 처리 현황에 나온다", () => {
    setLedger({ vouchers: [{ inserted: D, time: "09:00", type: "일반전표", src: "카드", key: "20990105-1" }], noInsert: 0, excluded: 0, asOf: "2099-01-06" });
    try { for (const k of KINDS) { const s = text(doc(k, emptyWorklog())); expect(s).toContain("전표 1건 입력"); expect(s).not.toContain("기록 없음"); } } finally { setLedger(null); }
    expect(text(doc("week", emptyWorklog()))).toContain("이 기간 기록 없음");
  });
});
describe("일일 기간", () => {
  it("하루가 한 기간", () => {
    expect(periodOf("day", D)).toEqual({ start: D, end: D }); expect(prevPeriod("day", D)).toEqual({ start: "2099-01-04", end: "2099-01-04" });
    expect(periodLabel("day", D, D)).toBe("2099. 1. 5.(월)");
    expect(periodWord("day", D, D, D)).toBe("오늘"); expect(periodWord("day", D, D, "2099-01-09")).toBe("1/5");
  });
});
it("두 기기에서 적은 작성·수신 정보는 나중에 적은 것이 남는다", () => {
  const p = (name: string, at: string) => ({ dept: "", name, title: "", at });
  const m = mergeWorklog({ ...emptyWorklog(), paper: { from: p("가", "2099-01-02"), to: p("나", "2099-01-01") } }, { ...emptyWorklog(), paper: { from: p("다", "2099-01-01") } });
  expect(m.paper).toEqual({ from: p("가", "2099-01-02"), to: p("나", "2099-01-01") });
});

it("작성·수신 정보 창: 적은 값이 다시 열 때 그대로 채워지고, 비우면 기본 이름으로 돌아간다", () => {
  const fd = new FormData(); fd.set("from-dept", " 가상팀 "); fd.set("from-name", "가나다"); fd.set("from-title", ""); fd.set("to-title", "사장");
  const w = { ...wl, paper: whoOf(fd, t, undefined) };
  expect(w.paper.from).toEqual({ dept: "가상팀", name: "가나다", title: "", at: t });
  expect(whoHtml(w)).toMatch(/name="from-dept" value="가상팀"/); expect(whoHtml(w)).toMatch(/name="from-title" value=""/);
  expect(whoHtml(wl)).toMatch(/name="to-title" value="대표이사"/);
  expect(text(doc("day", w))).toContain("가상팀 가나다 / 사장");
  expect(text(doc("day", { ...wl, paper: whoOf(new FormData(), t, undefined) }))).toContain("재무 담당 / 대표이사");
});

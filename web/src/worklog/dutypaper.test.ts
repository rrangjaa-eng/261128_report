import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { newReport } from "./draft";
import { reportHtml } from "./paper";
import { getLedger, ledgerCutNote, setLedger } from "./ledger";
import { setPayReviews } from "./payreview";

const t = "2099-01-05T01:00:00Z"; // 테스트용 가상 자료
const en = (id: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: [en("a", "매출 세금계산서 발행"), en("b", "중복 계산서 발견", { detail: { trigger: "스스로", action: "발행처에 정리 요청" } }), en("c", "2월 급여대장 작성", { minutes: 77 })],
  events: [{ id: "이체 파일|1", type: "이체 파일", at: t, date: "2099-01-05", label: "이체" }, { id: "자료 수집|1", type: "자료 수집", at: t, date: "2099-01-05", label: "수집" }] };
const first = (h: string) => h.slice(h.indexOf("wl-sheet"), h.indexOf("wl-enc")).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

describe("대표용 첫 장과 붙임(사용자 2026-12-25)", () => {
  it("적힌 칸만 싣는다. 업무 시간·성과·자료 수집은 싣지 않는다", () => {
    const h = reportHtml(newReport(wl, "week", "2099-01-05", "r", t), wl, "2099-01-09");
    expect(first(h)).toMatch(/\|중복 계산서 발견\|발행처에 정리 요청\|1\. 5\.\|/);
    expect(h).not.toMatch(/업무 시간|성과|자료 수집|1시간 17분/);
  });
  it("직접 고른 일은 따로 한 줄로 싣는다", () => {
    const at = (picks?: Record<string, string[]>) => first(reportHtml({ ...newReport(wl, "week", "2099-01-05", "r", t), ...(picks ? { dutyPicks: picks } : {}) }, wl, "2099-01-09"));
    expect(at({ "회계·세무": ["a"] })).toContain("|매출 세금계산서 발행|");
  });
  it("자료 수집 과정은 인쇄본에 없다. 건수가 있는 역할에 「기록 없음」이라고 적지 않는다", () => {
    setLedger({ vouchers: [{ inserted: "2099-01-05", time: "09:00", type: "일반전표", src: "카드", key: "20990105-1" }], noInsert: 0, excluded: 0, asOf: "2099-01-06" });
    setPayReviews({ regs: { q1: "2099-01-05" }, asOf: "2099-01-06" } as never);
    try {
      for (const k of ["week", "month", "year"] as const) expect(reportHtml(newReport(wl, k, "2099-01-05", "r", t), wl, "2099-01-09").replace(/<[^>]+>/g, "")).not.toMatch(/수집|받은 날까지/);
      expect(ledgerCutNote(getLedger(), "2099-01-10", "2099-01-09")).toContain("1. 6.");
      expect(ledgerCutNote(getLedger(), "2099-01-06", "2099-01-09")).toBe("");
    } finally { setLedger(null); setPayReviews(null); }
    const only: Worklog = { ...wl, entries: [] };
    expect(first(reportHtml(newReport(only, "week", "2099-01-05", "r", t), only, "2099-01-09"))).toMatch(/\|자금\|[^|]+\|1건\|1건\|0건\|/);
  });
  it("업무 내역의 누가·왜·어느 건은 화면 이름표와 같은 값이다(적은 칸이 없어도 시스템이 붙인 것, 모르면 비움)", () => {
    const w: Worklog = { ...emptyWorklog(), entries: [en("p", "대표 지시로 통장 잔액 확인", { area: "자금·지급" }), en("q", "복합기 임대 계약서 보관", { createdAt: "2099-01-05T02:00:00Z" })] };
    const row = (id: string) => { const h = reportHtml(newReport(w, "week", "2099-01-05", "r", t), w, "2099-01-09"), e = w.entries.find((x) => x.id === id)!; return [...h.matchAll(/<tr><td.*?<\/tr>/gs)].map((m) => m[0].replace(/<[^>]+>/g, "|")).find((x) => x.includes(e.text) && x.includes("1. 5."))!; };
    expect(row("p")).toMatch(/\|확인\|.*\|자금\|.*\|대표 지시\|/);
    expect(row("q")).toMatch(/\|총무\|/); expect(row("q")).not.toContain("기타");
  });
  it("지난주에 시작한 건은 시작할 때 적은 까닭을 「왜」에 잇는다", () => {
    const w: Worklog = { ...emptyWorklog(), cases: [{ id: "c", title: "증빙 누락 정리", area: "기타", createdAt: t, updatedAt: t }],
      entries: [en("p", "누락 목록 정리", { date: "2098-12-30", caseId: "c", detail: { trigger: "다른 부서 요청" } }), en("q", "4건 첨부", { caseId: "c" })] };
    expect(newReport(w, "week", "2099-01-05", "r", t).items.find((x) => x.key === "w:c:c")!.text).toContain("계기: 다른 부서 요청");
  });
});

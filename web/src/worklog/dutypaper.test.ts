import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { newReport } from "./draft";
import { reportHtml } from "./paper";
import { getLedger, ledgerCutNote, setLedger } from "./ledger";
import { setPayReviews } from "./payreview";
import { DUTIES, DUTY_WHY, dutySummary } from "./duty";

const t = "2099-01-05T01:00:00Z"; // 테스트용 가상 자료
const en = (id: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: [en("a", "매출 세금계산서 발행"), en("b", "중복 계산서 발견", { detail: { trigger: "스스로", action: "발행처에 정리 요청" } }), en("c", "2월 급여대장 작성", { minutes: 77 })],
  events: [{ id: "이체 파일|1", type: "이체 파일", at: t, date: "2099-01-05", label: "이체" }, { id: "자료 수집|1", type: "자료 수집", at: t, date: "2099-01-05", label: "수집" }] };
const gist = (h: string) => h.slice(h.indexOf("보고 요약"), h.indexOf("</section>", h.indexOf("보고 요약")));

describe("대표용 첫 장: 맡은 역할 다섯(사용자 2026-12-25)", () => {
  for (const k of ["week", "month", "year"] as const) it(`${k}: 역할 다섯과 하는 까닭이 한 번씩, 건수는 화면과 같은 함수의 값`, () => {
    const r = newReport(wl, k, "2099-01-05", "r", t), g = gist(reportHtml(r, wl, "2099-01-09"));
    for (const d of DUTIES) expect(g.split(DUTY_WHY[d])).toHaveLength(2);
    const ns = [...g.matchAll(/data-duty="[^"]*">.*?<td class="n[^>]*>([\d,]+)건/gs)].map((m) => +m[1]!);
    expect(ns).toEqual(dutySummary(wl, r.start, r.end).map((x) => x.count));
    expect(g.replace(/ data-l="[^"]*"| key(?=")/g, "")).toContain(`처리한 업무</td><td class="a">역할 3가지</td><td class="n">${ns.reduce((a, b) => a + b, 0)}건`);
  });
  it("눈여겨볼 일은 이름표와 적힌 칸만. 업무 시간·성과·자료 수집은 싣지 않는다", () => {
    const h = reportHtml(newReport(wl, "week", "2099-01-05", "r", t), wl, "2099-01-09"), g = gist(h);
    expect(g).toContain("자체 수행"); expect(g).toContain("중복 계산서 발견. 조치: 발행처에 정리 요청");
    expect(g).toContain("이 기간 기록 없음");
    expect(h).not.toMatch(/업무 시간|성과|자료 수집|1시간 17분/);
  });
  it("직접 고른 일을 싣는다", () => {
    const r = { ...newReport(wl, "week", "2099-01-05", "r", t), dutyPicks: { "회계·세무": ["a"] } };
    const g = gist(reportHtml(r, wl, "2099-01-09"));
    expect(g).toContain("매출 세금계산서 발행"); expect(g).not.toContain("중복 계산서 발견");
  });
  it("자료 수집 과정은 인쇄본에 없다. 건수가 있는 역할에 「기록 없음」이라고 적지 않는다", () => {
    setLedger({ vouchers: [{ inserted: "2099-01-05", time: "09:00", type: "일반전표", src: "카드", key: "20990105-1" }], noInsert: 0, excluded: 0, asOf: "2099-01-06" });
    setPayReviews({ regs: { q1: "2099-01-05" }, asOf: "2099-01-06" } as never);
    try {
      for (const k of ["week", "month", "year"] as const) expect(reportHtml(newReport(wl, k, "2099-01-05", "r", t), wl, "2099-01-09").replace(/<[^>]+>/g, "")).not.toMatch(/수집|받은 날까지/);
      expect(ledgerCutNote(getLedger(), "2099-01-10", "2099-01-09")).toContain("1. 6.");
      expect(ledgerCutNote(getLedger(), "2099-01-06", "2099-01-09")).toBe("");
    } finally { setLedger(null); setPayReviews(null); }
    const only: Worklog = { ...wl, entries: [] }, g = gist(reportHtml(newReport(only, "week", "2099-01-05", "r", t), only, "2099-01-09"));
    expect(g).toMatch(/data-duty="자금">.*?처리 기록 있음.*?1건/);
  });
  it("맨 아래는 대표님이 정하실 것", () => {
    const g = gist(reportHtml(newReport(wl, "week", "2099-01-05", "r", t), wl, "2099-01-09"));
    expect(g.lastIndexOf("<tr")).toBe(g.lastIndexOf("<tr", g.indexOf("대표님이 정하실 것")));
    expect(g.indexOf("진행 중인 일")).toBeLessThan(g.indexOf("대표님이 정하실 것"));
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

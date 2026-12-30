// 표 × 규칙 전수 점검(selfaudit.ts)이 손자료에서 돌아가고, 계산 표 규칙이 모두 통과하는지.
// 실제 자료로는 같은 함수를 스크래치에서 돌린다(회사 자료는 저장소에 두지 않음).
import { describe, it, expect } from "vitest";
import { auditAll, evidenceOffScreen } from "./selfaudit";
import { buildOwn } from "./fromCalc";
import { linkToOwn, renderCeoMonth } from "./docs";
import { esc, ref, refsIn } from "./format";
import type { Captures } from "../localstore";

const at = "2026-11-30T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "", nm_dept: "[0001]1팀" });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[P1] 행사"),
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
    { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: 500, rrp: 0 },
    { cd_acctit: "40100", nm_acctit: "용역매출", llp: 0, rrp: 500 }, { cd_acctit: "45500", nm_acctit: "외주용역비", llp: 200, rrp: 0 }, { cd_acctit: "33100", nm_acctit: "자본금", llp: 0, rrp: 1000 },
  ], info: { 기준일: "2026-11-30" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 1000 }] } } },
  wehago_plan: { label: "자금계획 요약", parts: { "gisu=2&date=202612": { at, rows: [{ cd_fitem: "1" }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "gisu=2&date=202612&cd_fitem=1": { at, rows: [
    { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
    { date: "20261210", yn_inout: "입금", nm_fitem: "매출", cd_trade: "1", nm_trade: "A", mn_fplan: "500" },
  ] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 번호: "1", 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300" }] } } },
} as unknown as Captures;

describe("표 × 규칙 전수 점검", () => {
  it("모든 화면을 만들고, 계산 표 규칙에 실패가 없다", () => {
    const r = auditAll(caps, "20261130")!;
    expect(r.length).toBeGreaterThan(60);
    const fails = r.filter((x) => x.status === "실패" && !/점검 \//.test(x.table));
    expect(fails).toEqual([]);
  });
  it.each([2027, 2029])("%i년 1월에 작년 분개장이 없어도 멈추지 않고, 월간 점검은 '확인 못 함' 한 줄", (y) => {
    const moved = JSON.parse(JSON.stringify(caps).replace(/2026-11/g, `${y}-01`).replace(/202611/g, `${y}01`).replace(/2026-12/g, `${y}-02`).replace(/202612/g, `${y}02`)) as Captures;
    const r = auditAll(moved, `${y}0130`)!;
    expect(r).not.toBeNull();
    expect(r.find((x) => x.table === "대표 월간" && x.rule.includes("작년 분개장"))).toMatchObject({ status: "확인 못 함" });
    expect(r.filter((x) => /^대표 월간 \/ (전월|이익)/.test(x.table))).toEqual([]);
  });
  it.each([2026, 2028])("%i년 12월 장부만 있는 새해 첫 주에도 달을 장부의 해로 찾는다(맞는 숫자를 틀렸다고 하지 않게)", (y) => {
    const dec = JSON.parse(JSON.stringify(caps).replace(/2026/g, String(y))) as Captures;
    const bad = (T: string) => auditAll(dec, T)!.filter((x) => x.status === "실패").map((x) => `${x.table} | ${x.rule}`).filter((x) => /손익|월별|매월 자금|내년 상반기|기간 경계: 모두/.test(x));
    expect(bad(`${y + 1}0104`)).toEqual(bad(`${y}1231`));
  });
  it("장부 기준일이 오늘보다 앞이면 「계획에 없는 지급 요청」의 2주도 장부 기준일부터 센다", () => {
    const c = JSON.parse(JSON.stringify(caps)) as Captures;
    c.intranet_payments = { label: "지급 요청", parts: { p: { at, rows: [{ 번호: "7", quo_num: "7", 파트너: "C", 행사명: "[P1] 행사", 금액: "90", 지급요청일: "", 등록일: "2026-11-18", 관리팀승인: "미승인", 사장님승인: "미승인" }] } } } as never;
    const r = auditAll(c, "20261204")!.find((x) => x.table === "본인·자금 / 자금계획에 없는 지급 요청" && x.rule.startsWith("기간 경계"))!;
    expect(r.detail).toMatch(/^1건/);
    expect(r.status).toBe("통과");
  });
  it("골라 넣는 항목도 모두 넣어 그리고, 경영관리 보고 대조에 함께 넣는다(고르지 않은 항목은 대조가 빠지던 원인)", () => {
    const pagesOut: Record<string, string> = {}, r = auditAll(caps, "20261130", { pagesOut })!;
    expect(pagesOut["대표 월간"]).toContain("실제로 쓸 수 있는 자금");
    const row = r.find((x) => x.table === "경영관리 보고 / 월간")!, figs = new Set([...pagesOut["대표 월간"]!.matchAll(/data-basis="([^"]+)"/g)].map((x) => x[1]));
    expect(figs.has("x-usable")).toBe(true); expect(row.status, row.detail).toBe("통과");
  });
  it("자료가 없으면 null", () => {
    expect(auditAll({} as Captures, "20261130")).toBeNull();
  });
  it("월간 보고의 달이 본인 확인표와 다르면 그 달 숫자 링크를 뗀다(다른 거래처로 가지 않게)", () => {
    const own = buildOwn(caps, "20261130", { minCash: null })!.model;
    const mm = buildOwn(caps, "20261130", { minCash: null, focus: "month" })!.model;
    expect(mm.lastMonth.month).not.toBe(own.lastMonth.month);
    const raw = renderCeoMonth(mm, { added: new Set() } as never), all = () => true;
    expect(raw).toMatch(/href="#own\/(in|out)-/);
    const h = linkToOwn(raw, mm, own, all);
    expect(h).not.toMatch(/href="#own\/(in-|out-|inout")/);
    expect(h).toMatch(/href="#own\/sales"/); // 11/30 은 두 모델 모두 11월 매출이라 그대로 둔다
    expect(linkToOwn(raw, mm, mm, all)).toBe(raw);
  });
  it("근거 화면에 줄이 없어 뗀 링크는 점검에 알리고, 달이 달라 일부러 뗀 것은 알리지 않는다", () => {
    const own = buildOwn(caps, "20261130", { minCash: null })!.model, mm = buildOwn(caps, "20261130", { minCash: null, focus: "month" })!.model;
    const lost = new Set<string>();
    linkToOwn(renderCeoMonth(mm, { added: new Set() } as never), mm, own, () => false, (r) => lost.add(r));
    expect(lost.has("sales")).toBe(true);
    expect([...lost].filter((r) => /^(in-|out-|inout$)/.test(r))).toEqual([]);
  });
  it("코드에 & 나 따옴표가 있어도 근거 화면의 줄로 이어진다", () => {
    const m = buildOwn(caps, "20261130", { minCash: null })!.model, id = `proj-A&B"'<1>`;
    const ids = refsIn(`<tr id="r-${esc(id)}"><td></td></tr>`), a = ref(id, "1");
    expect([...ids]).toEqual([id]);
    expect(linkToOwn(a, m, m, (r) => ids.has(r))).toBe(a);
    const prev = refsIn(`<tr id="r-${esc(id.replace("proj-", "projp-"))}">`);
    expect(linkToOwn(a, m, m, (r) => prev.has(r))).toBe(a.replace("proj-", "projp-"));
  });
  it.each([[2024, "실패"], [2025, "통과"], [2026, "통과"]])("%i년 장부만 있으면 2026년 11월의 「모두 장부의 해」는 %s", (y, want) => {
    const c = JSON.parse(JSON.stringify(caps).replace(/202611(\d\d)/g, `${y}11$1`)) as Captures;
    expect(auditAll(c, "20261130")!.find((x) => x.rule === "기간 경계: 모두 장부의 해")?.status).toBe(want);
  });
  it("두 해 장부가 섞이면 「모두 장부의 해」는 실패", () => {
    const c = JSON.parse(JSON.stringify(caps)) as Captures;
    c.wehago_journal!.parts.a!.rows.push(j("20251110", "9", "9", "81100", "복리후생비", 1, 0));
    expect(auditAll(c, "20261130")!.find((x) => x.rule === "기간 경계: 모두 장부의 해")?.status).toBe("실패");
  });
  it.each([2026, 2028])("%i년 12월 보고를 새해 1월에 봐도 숫자 링크는 근거 화면에 있는 줄로만 간다(작년 프로젝트는 작년 표로)", (y) => {
    const dec = JSON.parse(JSON.stringify(caps).replace(/"nm_project":"\[P1\]/g, `"nm_project":"[W1][P1]`).replace(/2026-12/g, `${y + 1}-01`).replace(/202612/g, `${y + 1}01`).replace(/2026-11/g, `${y}-12`).replace(/202611/g, `${y}12`)) as Record<string, { parts: Record<string, { at: string; rows: unknown[] }> }>;
    // P2: 인트라넷 목록에 없이 작년 장부에만 있는 프로젝트
    dec.wehago_journal!.parts.a!.rows.push(j(`${y}1212`, "3", "5", "10800", "외상매출금", 70, 0, "1", "A", "[W1][P2] 장부만"), j(`${y}1212`, "3", "6", "40100", "용역매출", 0, 70, "1", "A", "[W1][P2] 장부만"));
    const jan = { ...dec, wehago_journal_prev: dec.wehago_journal, wehago_journal: { label: "분개장", parts: { a: { at: `${y + 1}-01-06T00:00:00Z`, rows: [j(`${y + 1}0105`, "1", "9", "81100", "복리후생비", 10, 0), j(`${y + 1}0105`, "1", "10", "10300", "보통예금", 0, 10)] } } } } as unknown as Captures;
    const pages: Record<string, string> = {}, r = auditAll(jan, `${y + 1}0106`, { pagesOut: pages })!;
    const links = r.filter((x) => x.rule.startsWith("숫자 링크"));
    expect(links.some((x) => x.table.includes("팀-"))).toBe(true);
    expect(links.filter((x) => x.status !== "통과")).toEqual([]);
    const team = Object.entries(pages).filter(([k]) => k.startsWith("팀-")).map(([, h]) => h).join("");
    expect(team).toContain('href="#own/projp-P2"');
    expect(team).not.toContain('href="#own/proj-P2"');
  });
  it("결산 화면은 저장된 결산 답을 넣어 만든다(2026-12-07 제안서 22번)", () => {
    const a: Record<string, string> = {}, b: Record<string, string> = {};
    auditAll(caps, "20261130", { pagesOut: a });
    auditAll(caps, "20261130", { pagesOut: b, closingAnswers: { byYear: { "2026": { cashDividend: 77 } } } });
    expect(Object.keys(b).filter((k) => a[k] !== b[k]).every((k) => k.startsWith("결산-"))).toBe(true);
    expect(Object.keys(b).some((k) => a[k] !== b[k])).toBe(true);
  });
  it("근거 전표 열쇠: 작년 프로젝트(projp-)도 화면에 있는 것으로 본다", () => {
    const m = { evidence: { "proj-A": [], "projp-B": [], "projp-Z": [], "ar-1": [], "in-x": [] }, projects: [{ id: "A" }], overdue: [{ id: "1" }], projectsPrev: { year: "2025", rows: [{ id: "B" }] } };
    expect(evidenceOffScreen(m as never)).toEqual(["projp-Z"]);
  });
});

// 경영관리 보고: 대표 보고의 누르는 숫자를 모두 근거 합계와 원 단위로 대조한다.
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import { renderCeoWeek, renderCeoMonth, renderCeoYear, renderTeam } from "./docs";
import { renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam, reconcile } from "./mgmtDocs";
import { collectFigures } from "./format";
import { withHistory } from "./reportPage";
import { applyEdits, editStatus, rowOf, setRow, type Edits } from "./edits";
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


const st = { added: new Set<string>() };
const hist = { weeks: {}, months: {} };

it("대표 월간의 최저 잔액(총괄·막대)과 경영관리 근거는 날짜별 최저일, 추정 출금이나 기간 밖 잔액에 흔들리지 않는다", () => {
  const m = buildOwn(caps, "20261130", { minCash: null, focus: "month" })!.model;
  const unit = 100_000_000;
  const sixMonths = [3, 1, 1, 0].map((value, i) => ({
    ...m.sixMonths[0], month: ["2026-12", "2027-01", "2027-02", "2027-03"][i],
    end: value * unit, expOut: i === 0 ? 4 * unit : 0, expIn: i === 1 ? 4 * unit : 0,
  }));
  // 1/14 가 가장 적고(월말은 모두 더 많음), 추정까지는 12/31 이 더 적고, 기간 밖 3월은 0원
  const cashDays = m.cashDays.map((d) => {
    const bal = d.date === "2027-01-14" ? unit / 2 : d.date > "2027-02-28" ? 0 : 2 * unit;
    return { ...d, bal, balExp: d.date === "2026-12-31" ? -unit : bal };
  });
  const mm = { ...m, sixMonths, cashDays }, html = renderCeoMonth(mm, st);
  expect(html.replace(/<[^>]+>/g, " ")).toMatch(/3개월 최저 잔액\s+5,000만\s+—\s+1\/14,/);
  expect(html).toContain(">최저 1/14<");
  // 경영관리 근거는 건별 줄로 다시 낸다: 같으면 그대로, 대표 보고 값이 다르면 다르다고 적는다.
  const mg = (x: typeof m) => renderMgmtMonth(withHistory(x, hist), { ceo: [], edits: [], missing: [] } as never).html;
  expect(mg(m)).toContain("잔액이 가장 적은 날: 2026. 12. 4. 500원(대표 보고의 「3개월 최저 잔액」).</p>");
  expect(mg(mm)).toContain("대표 보고는 2027. 1. 14. 50,000,000원으로 다름.");
});

function both(edits: Edits) {
  const data = buildOwn(caps, "20261130", { minCash: null })!;
  const mdata = buildOwn(caps, "20261130", { minCash: null, focus: "month" })!;
  const out: Record<string, ReturnType<typeof renderMgmtWeek>> = {};
  for (const [k, raw] of [["week", data.model], ["month", mdata.model], ["year", data.model], ["team", data.model]] as const) {
    const m = applyEdits(raw, edits), mh = withHistory(m, hist);
    const team = mh.teams[0]?.id ?? "";
    const ceo = collectFigures(() => k === "week" ? renderCeoWeek(mh, st) : k === "month" ? renderCeoMonth(mh, st) : k === "year" ? renderCeoYear(mh, st) : renderTeam(mh, team)).figs;
    const ctx = { ceo, edits: editStatus(raw, edits), missing: data.missing };
    out[k] = k === "week" ? renderMgmtWeek(mh, st, ctx) : k === "month" ? renderMgmtMonth(mh, ctx) : k === "year" ? renderMgmtYear(mh, ctx) : renderMgmtTeam(mh, team, ctx);
  }
  return { data, out };
}

describe("경영관리 보고", () => {
  it("reconcile: 같은 항목·같은 값이면 일치, 값이 다르거나 근거가 없으면 어긋남", () => {
    const r = reconcile([{ ref: "pay", value: 100 }, { ref: "ar", value: 5 }, { ref: "sales", value: 7 }], [{ ref: "pay", value: 100.2 }, { ref: "ar", value: 6 }]);
    expect(r.map((x) => [x.ref, x.ok, x.mgmt])).toEqual([["pay", true, 100.2], ["ar", false, 6], ["sales", false, null]]);
  });
  it("reconcile: 대표 보고에 값이 하나뿐인 항목을 경영관리 보고가 다른 값으로도 보이면 어긋남", () => {
    const r = reconcile([{ ref: "profit-ytd", value: 100 }], [{ ref: "profit-ytd", value: 100 }, { ref: "profit-ytd", value: 90 }]);
    expect(r.map((x) => [x.ref, x.ok])).toEqual([["profit-ytd", false]]);
  });
  it("연간: 감가상각비가 있어도 월별 손익의 이익을 두 번 빼지 않는다(달별 비용에 감가상각이 들어 있음)", () => {
    const rows = (caps as any).wehago_journal.parts.a.rows;
    const dep = { ...caps, wehago_journal: { label: "분개장", parts: { a: { at, rows: [...rows,
      j("20261125", "3", "5", "81800", "감가상각비", 50, 0), j("20261125", "3", "6", "20900", "감가상각누계액", 0, 50)] } } } } as unknown as Captures;
    const m = withHistory(buildOwn(dep, "20261130", { minCash: null })!.model, hist);
    const ceo = collectFigures(() => renderCeoYear(m, st)).figs;
    const d = renderMgmtYear(m, { ceo, edits: [], missing: [] });
    expect(d.rec.filter((x) => !x.ok)).toEqual([]);
  });
  it("네 보고 모두 대표 보고 숫자가 근거 합계와 어긋나지 않는다", () => {
    const { out } = both({});
    for (const [k, d] of Object.entries(out)) {
      expect(d.rec.length, k).toBeGreaterThan(0);
      expect(d.rec.filter((x) => !x.ok), k).toEqual([]);
      expect(d.html).toContain("모두 일치");
      expect(d.html).toContain(`붙임 1의 대표 보고 숫자 ${d.rec.length}개`);
    }
  });
  it("붙임 1의 항목은 사람이 읽는 이름만: 안쪽 부호(fw-w0·in-in0·proj-…)가 보이지 않는다", () => {
    const { out, data } = both({});
    for (const [k, d] of Object.entries(out)) for (const r of d.rec) {
      expect(r.label, `${k} ${r.ref}`).not.toMatch(/[a-z]+-|\b(in|out)\d|\brest\b/);
      expect(r.label, `${k} ${r.ref}`).not.toMatch(/_\d|\||plan:/);
      expect(d.html).not.toContain(`<span class="sub">${r.ref}</span>`);
    }
    expect(out.week!.rec.find((r) => r.ref === "fw-w0")!.label).toMatch(/^\d+월 \d주차 끝 잔액$/);
    expect(out.month!.rec.filter((r) => r.ref === "inout").map((r) => r.label)).toEqual(["지난달 입금 합계", "지난달 출금 합계"]);
    const p = data.model.projects[0]!;
    expect(reconcile([{ ref: `proj-${p.id}`, value: 1 }], [], data.model)[0]!.label).toBe(`프로젝트 ${p.name}`);
    // 거래처 줄의 부호(ar_9003_0 꼴)는 거래처 이름으로, 자료에 없으면 「그 밖」
    const m = { ...data.model, overdue: [{ id: "ar_9003_0", client: "가나기획", amount: 1, dueDate: "2026-11-01", daysLate: 1 }] }, name = (ref: string) => reconcile([{ ref, value: 1 }], [], m)[0]!.label;
    expect(name("ar-ar_9003_0")).toBe("연체 외상매출금 가나기획");
    expect(["ar-x_1", "inv-x_1", "pay-x_1", "req-x_1", "payg-x_1"].map(name)).toEqual(["연체 외상매출금 그 밖", "계산서 그 밖", "출금 그 밖", "출금 그 밖", "출금 묶음(그 밖)"]);
  });
  it("붙임 2: 자료에서 빠져 쓰지 않는 고침은 줄마다 싣지 않고 건수 한 줄만", () => {
    const old = (n: number) => ({ [`pay|gone${n}|amount`]: { kind: "pay", key: `gone${n}`, field: "amount", value: 1, orig: 2, at: "2026-11-01T00:00:00Z" } });
    const { out } = both({ ...old(1), ...old(2) } as unknown as Edits);
    expect(out.week!.html).toContain("자료에서 빠져 쓰지 않는 고침 2건은 싣지 않음.");
    expect(out.week!.html).not.toContain("<td>자료에 없음</td>");
  });
  const projEdit = () => {
    const M = buildOwn(caps, "20261130", { minCash: null })!.model, key = M.projects[0]!.id;
    return { M, key, edits: setRow(M, {}, "proj", key, { ...rowOf(M, "proj", key)!.values, planRevenue: 12345 }, new Date("2026-11-30T01:00:00Z")) };
  };
  it("대표 보고에서 고친 값은 경영관리 보고에도 들어가 (고침)으로 보이고, 붙임에 남는다", () => {
    const { edits } = projEdit();
    const { out } = both(edits);
    for (const d of Object.values(out)) expect(d.rec.filter((x) => !x.ok)).toEqual([]);
    expect(out.team!.html).toContain("(고침)");
    expect(out.team!.html).toContain("12,345");
    expect(out.team!.html).not.toContain("대표 보고에서 고친 것 없음");
  });
  it("붙임 「고친 것」: 자료에서 빠진 줄은 싣지 않으므로 내부 열쇠도 보이지 않는다", () => {
    const h = both({ x: { kind: "pay", key: "plan:00777-2026113001", field: "amount", value: 5, orig: 6, at: "", label: "가상상사" } }).out.team!.html;
    expect(h).toContain("고침 1건은 싣지 않음");
    expect(h).not.toContain("plan:00777");
  });
  it("붙임 「고친 것」: 금액만 숫자 칸(오른쪽·한 줄), 이름 같은 글 값은 글 칸(길면 줄바꿈 — 인쇄에서 표가 종이 밖으로 나가지 않게)", () => {
    const M = buildOwn(caps, "20261130", { minCash: null })!.model, key = M.projects[0]!.id;
    const edits = setRow(M, {}, "proj", key, { ...rowOf(M, "proj", key)!.values, planRevenue: 12345, name: "아주 긴 이름".repeat(20) }, new Date("2026-11-30T01:00:00Z"));
    const h = both(edits).out.team!.html;
    expect(h).toMatch(/<td class="n[^"]*"[^>]*>12,345<\/td>/);
    expect(h).toMatch(/<td class="raw"( data-l="[^"]*")?>(아주 긴 이름){20}<\/td>/);
  });
  it("대표 보고 숫자가 근거와 다르면 어긋남을 잡고 요지에 밝힌다", () => {
    const M = buildOwn(caps, "20261130", { minCash: null })!.model, mh = withHistory(M, hist);
    const ceo = collectFigures(() => renderCeoWeek(mh, st)).figs.map((f) => (f.ref === "pay" ? { ...f, value: f.value + 1 } : f));
    const d = renderMgmtWeek(mh, st, { ceo, edits: [], missing: [] });
    expect(d.rec.filter((x) => !x.ok).map((x) => x.ref)).toEqual(["pay"]);
    expect(d.html).toContain("어긋남");
    expect(d.html).not.toContain("모두 일치");
  });
});

describe("주간 대표 보고 계산서 미발행 합계", () => {
  it("건별 줄 없이 합계 한 줄, 경영관리 보고 합계와 원 단위로 맞음", async () => {
    const { makeSample } = await import("../mock/sample");
    const { renderCeoWeek } = await import("./docs");
    const { collectFigures } = await import("./format");
    const m = makeSample();
    m.monthSales.invoicesDue = [
      { id: "A1", client: "가", date: "2026-11-20", amount: 1_000_000 },
      { id: "B2", client: "나", date: "2026-11-21", amount: null },
      { id: "C3", client: "다", date: "2026-11-22", amount: 2_500_000 },
    ] as typeof m.monthSales.invoicesDue;
    const { out: html, figs: ceo } = collectFigures(() => renderCeoWeek(m, { added: new Set() }));
    expect(html).toContain("계산서 미발행");
    expect(html).not.toContain('href="#own/inv-');
    expect(html).not.toContain("붙임");
    const d = renderMgmtWeek(m, { added: new Set() }, { ceo, edits: [], missing: [] });
    expect(d.rec.find((r) => r.ref === "inv")).toEqual(expect.objectContaining({ ceo: 3_500_000, ok: true }));
    expect(d.rec.every((r) => r.ok)).toBe(true);
    expect(d.html).toContain("3. 계산서 미발행");
  });
});

describe("경영관리 주간: 금요일 출금 합계에 「금액 모름 N건」(사용자 카드 Q3 2026-12-23)", () => {
  it("대표 보고에 넣은 출금 합계 줄", async () => {
    const { makeSample } = await import("../mock/sample");
    const m = { ...makeSample(), unreadRequests: [{ id: "pay_q9", date: "2026-12-03", requester: "", client: "가나상사", reason: "", project: null, item: "", detail: "", raw: "삼백" }] };
    const { figs: ceo } = collectFigures(() => renderCeoWeek(m, { added: new Set() }));
    const d = renderMgmtWeek(m, { added: new Set() }, { ceo, edits: [], missing: [] });
    expect(d.html).toMatch(/<th colspan="5">합계 [^<]*금액 모름 1건/);
  });
});

describe("보고서 프로젝트 표도 팀장 승인 전 프로젝트는 뺀다(손익·프로젝트 화면과 같은 기준, 사용자 2026-12-02)", () => {
  it("연간·팀장 경영관리 보고와 대표 팀 보고에 미승인 프로젝트 이름이 없다", () => {
    const M = buildOwn(caps, "20261130", { minCash: null })!.model;
    const p0 = M.projects[0]!;
    const m = withHistory({ ...M, projects: [...M.projects, { ...p0, id: "P9", name: "미승인행사", leadPending: true }] }, hist);
    const team = m.teams[0]?.id ?? "";
    const ctx = { ceo: [], edits: editStatus(M, {}), missing: [] };
    for (const h of [renderMgmtYear(m, ctx).html, renderMgmtTeam(m, team, ctx).html, renderTeam(m, team), renderCeoYear(m, st)]) {
      expect(h).not.toContain("미승인행사");
    }
    expect(renderMgmtYear(m, ctx).html).toContain(`프로젝트 전체 ${M.projects.length}개`);
  });
});

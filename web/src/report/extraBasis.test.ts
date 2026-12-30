// 대표 보고의 근거 빠짐을 막는 검사(사용자 카드 2026-12-30 「빠진 10가지 모두 붙이기」).
// 대조(reconcile)는 기록된 숫자만 봐서, 근거 없이 그린 항목이 있어도 「모두 일치」로 나왔다. 여기서는 그린 글에서 거꾸로 찾는다.
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import type { Remaining } from "../closing/remaining";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, type ViewState } from "./docs";
import { EXTRAS, chosenExtras, chosenIds, everyExtra, setExtra, extrasPanel, readExtras, type ExtraCtx, type ExtraScreen, type ExtraStore } from "./extras";
import { basisHref, collectFigures, figB, type Figure } from "./format";
import { renderMgmtMonth, renderMgmtWeek, renderMgmtYear, type MgmtCtx, type MgmtDoc } from "./mgmtDocs";
import type { ReportModel } from "./model";

const st: ViewState = { added: new Set() };
const R = (code: string, name: string, section: string, amount: number) => ({ code, name, section, amount });
/** 골라 넣는 항목과 연말 전망·차입금·재무 상태 자료가 모두 있는 표본. */
function full(): ReportModel {
  const m = makeSample(), y = +m.asOf.slice(0, 4), E = 1_000_000;
  m.accounts = [{ id: "10300", bank: "", name: "가은행", balance: 500 * E }, { id: "10301", bank: "", name: "나은행", balance: 360 * E }];
  m.usable = {
    balance: 860 * E, until: "2026-12-31", amount: 255 * E, fixed: 90 * E, months: 255 / 90, out: 100 * E, tax: 105 * E, taxRough: 1, taxUnknown: 1, held: 400 * E,
    outs: [
      { id: "p1", date: "2026-12-10", name: "가 외주", from: "자금계획", tax: false, amount: 70 * E, state: "확정" }, { id: "p2", date: "2026-12-11", name: "나 용역", from: "지급 요청", tax: false, amount: 30 * E, state: "확정" },
      { id: "t1", date: "2026-12-10", name: "원천세", from: "세금", tax: true, amount: 5 * E, state: "확정" }, { id: "t2", date: "2026-12-25", name: "부가세", from: "세금", tax: true, amount: 100 * E, state: "추정" }, { id: "t3", date: "2026-12-31", name: "법인세 중간", from: "세금", tax: true, amount: null, state: "미정" },
    ],
    advance: { total: 550 * E, cost: 500 * E, prepaid: 40 * E, pending: 60 * E, held: 460 * E, rows: [
      { kind: "행사", code: m.projects[0]!.id, got: 450 * E, share: 0.92, cost: 414 * E, paid: 40 * E, pending: 60 * E }, { kind: "코드 모름", code: null, got: 100 * E, share: 0.86, cost: 86 * E, paid: 0, pending: 0 }] },
  };
  m.fixedAvg = 90 * E;
  m.breakeven = { ...(m.breakeven ?? {}), amount: null, brief: "", sgaAvg: 90 * E, used: [{ month: "2026-08", sga: 80 * E }, { month: "2026-09", sga: 90 * E }, { month: "2026-10", sga: 100 * E }] } as unknown as ReportModel["breakeven"];
  m.cardTeams = { month: m.lastMonth.month, amount: 30 * E, before: 20 * E, depts: [
    { code: "1", name: "가팀", amount: 22 * E, before: 13 * E, up: { name: "여비", diff: 9 * E }, accounts: [{ code: "812", name: "여비", now: 19 * E, before: 10 * E }, { code: "813", name: "접대", now: 3 * E, before: 3 * E }] },
    { code: "", name: "부서 없음", amount: 8 * E, before: 7 * E, up: { name: "소모품", diff: E }, accounts: [{ code: "830", name: "소모품", now: 8 * E, before: 7 * E }] }] };
  const c = (code: string, now: number, before: number, before2: number) => ({ code, name: `거래처${code}`, now: now * E, before: before * E, before2: before2 * E });
  const grp = (...rows: ReturnType<typeof c>[]) => ({ n: rows.length, names: rows.map((r) => r.name), rows, ...(["now", "before", "before2"] as const).reduce((o, k) => ({ ...o, [k]: rows.reduce((s, r) => s + r[k], 0) }), {} as { now: number; before: number; before2: number }) });
  m.clientChange = { year: String(y), added: grp(c("1", 100, 0, 0)), kept: grp(c("2", 200, 150, 120), c("3", 90, 80, 0)), gone: grp(c("4", 0, 70, 10)), old: grp(c("5", 0, 0, 33)), now: 395 * E, before: 302 * E, before2: 163 * E, rest: { now: 5 * E, before: 2 * E, before2: 0, rows: [c("", 5, 2, 0)] } };
  const staff = (yy: number, wage: number, n = 12) => { const rows = Array.from({ length: n }, (_, i) => ({ month: `${yy}-${String(i + 1).padStart(2, "0")}`, heads: i === 0 ? null : 8 + (i % 2), wage: i === 0 ? null : wage })), k = rows.filter((r) => r.heads), heads = k.reduce((s, r) => s + r.heads!, 0), total = k.length * wage; return { heads: heads / k.length, total, perHead: total / heads, months: k.length, unknown: 1, rows }; };
  const now = staff(y, 30 * E, 11);
  m.staffCost = { year: String(y), now, before: staff(y - 1, 27 * E), before2: staff(y - 2, 25 * E), raise: [0.03, 0.05].map((rate) => ({ rate, amount: Math.round((now.total / now.months) * 12 * rate) })), hire: Math.round(now.perHead * 12) };
  const pr = (code: string, revenue: number, requested: number, prepaid: number) => ({ code, name: `행사 ${code}`, eventDate: `${y}1220`, quote: revenue + 10 * E, quoteFrom: "견적금액", booked: 10 * E, revenue, requested, prepaid, budgetLeft: 0, requestUnknown: 0, cost: requested + prepaid });
  const projects = [pr("P1", 300 * E, 100 * E, 20 * E), pr("P2", 100 * E, 60 * E, 0)];
  const remain = { method: "예상", noIntranet: false, basis: `${y}1130`, to: `${y}1215`, months: 1, revenue: 400 * E, cogs: 180 * E, sga: 50 * E, sgaMonth: 10, sgaMonthly: 60 * E, sgaMonths: 2, sgaFrom: `${y}10`, open: false, sgaSoFar: 70 * E, costBasis: "요청", projects, settled: [{ code: "P9", name: "끝난 행사", amount: 7 * E, why: "정산 끝" }], unknownRequests: [], noDate: 0, sgaByAccount: [{ code: "802", amount: 50 * E }], sgaYearEnd: [] } as unknown as Remaining;
  const ytd = { revenue: 1500 * E, operating: 150 * E };
  m.outlook = { year: y, basis: `${y}1215`, method: "예상", target: 2000 * E, ytd, end: { revenue: 1900 * E, operating: 320 * E }, toTarget: 100 * E, prev: { month: `${y}10`, revenue: 1850 * E, payable: null }, projects: projects.map((p) => ({ code: p.code, revenue: p.revenue, cost: p.cost })), teams: [], from: { revenue: 1500 * E, cogs: 900 * E, sga: 450 * E, remain } };
  const rows = (k: number) => [R("10300", "보통예금", "유동자산", 900 * E * k), R("20800", "차량운반구", "비유동자산", 300 * E * k), R("25300", "미지급금", "유동부채", 200 * E * k), R("26000", "단기차입금", "유동부채", 210 * E * k), R("29300", "장기차입금", "비유동부채", 300 * E * k)];
  m.statement = { asOf: m.asOf, rows: [...rows(1), R("33100", "자본금", "자본", 300 * E), R("40100", "매출", "매출", 1000 * E), R("80200", "직원급여", "판관비", 200 * E)],
    prevEnd: { assets: 960 * E, liabilities: 568 * E, rows: rows(0.8) }, prevEnd2: { assets: 600 * E, liabilities: 355 * E, rows: rows(0.5) } } as unknown as ReportModel["statement"];
  m.loans = [{ name: "가은행", balance: 200 * E, due: "2026-12-17", expired: false, kind: "일시" }, { name: "나캐피탈", balance: 300 * E, due: "2030-09-21", expired: false, kind: "분할(원리금)" }] as unknown as ReportModel["loans"];
  return m;
}
/** 보고 달에 끝난 행사와 앞으로 석 달 행사가 있게. */
function ctxOf(m: ReportModel): ExtraCtx {
  const next = (k: number) => { const d = new Date(`${m.asOf.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); }, base = m.projects[0]!, E = 1_000_000;
  const p = (id: string, event: string, x: object) => ({ ...base, id, name: `행사 ${id}`, event, eventStart: event, done: false, leadDone: false, leadPending: false, ...x });
  const projects = [
    p("E1", `${m.lastMonth.month}-05`, { done: true, actualRevenue: 200 * E, actualCost: 230 * E }), p("E2", `${m.lastMonth.month}-06`, { done: true, actualRevenue: 100 * E, actualCost: 60 * E }),
    ...[1, 2, 3].map((k) => p(`N${k}`, `${next(k)}-10`, { planRevenue: 150 * E, planCost: 100 * E, actualRevenue: 0, actualCost: 0 })), p("N9", `${next(1)}-11`, { planRevenue: 0, planCost: 0, actualRevenue: 0, actualCost: 0 }),
  ] as ReportModel["projects"];
  return { projects, filings: [{ date: `${next(1).replace("-", "")}25`, what: "부가세 확정 신고", who: "세무사" }] as unknown as ExtraCtx["filings"], dates: [{ id: "d1", date: `${next(2)}-20`, what: "임대차 계약 만료", todo: "연장 여부 결정" }], hints: [] };
}
const allOn = (): ExtraStore => everyExtra(readExtras(null));
interface Pair { html: string; figs: Figure[]; mg: MgmtDoc }
function pair(screen: ExtraScreen, m: ReportModel, x = ctxOf(m), on = allOn()): Pair {
  // 고른 항목을 그리는 일까지 모으기 안에서(reportPage ceoDoc 과 같음). 밖에서 그리면 그 숫자를 한 번도 대조하지 않는다.
  const { out: html, figs } = collectFigures(() => (screen === "week" ? renderCeoWeek : screen === "month" ? renderCeoMonth : renderCeoYear)(m, st, chosenExtras(on, screen, m, x)));
  const c: MgmtCtx = { ceo: figs, edits: [], missing: [], extras: { store: on, ctx: x } };
  return { html, figs, mg: screen === "week" ? renderMgmtWeek(m, st, c) : screen === "month" ? renderMgmtMonth(m, c) : renderMgmtYear(m, c) };
}
const SCREENS: ExtraScreen[] = ["week", "month", "year"];
/** 표본에는 앞으로의 달 건별 입출금이 없어 그 달 말 잔액은 「근거 없음」이 맞다(mgmtBasis.test.ts 와 같음). 나머지는 모두 근거가 있어야 한다. */
const noLines = (r: { ref: string; mgmt?: number | null }) => /^flow-\d{4}-\d{2}$/.test(r.ref) && r.mgmt == null;
const text = (h: string) => h.replace(/<[^>]+>/g, "").trim();
const itemsOf = (html: string) => [...html.matchAll(/<section class="item"><h2>([\s\S]*?)<\/h2>([\s\S]*?)<\/section>/g)].map((x) => ({ title: text(x[1]!), body: x[2]! }));

describe("대표 보고의 모든 항목에 근거가 있다", () => {
  for (const s of SCREENS) {
    const p = pair(s, full());
    it(`${s}: 본문 항목마다 누르면 근거로 가는 숫자가 있다`, () => {
      expect(itemsOf(p.html).length).toBeGreaterThan(2);
      expect(itemsOf(p.html).filter((x) => /\d/.test(text(x.body)) && !x.body.includes('<a class="ref"')).map((x) => x.title)).toEqual([]);
    });
    it(`${s}: 대조한 숫자가 모두 근거와 같고, 모두 어느 근거 묶음 안에 있다`, () => {
      expect(p.mg.rec.filter((r) => !r.ok && !noLines(r)).map((r) => `${r.ref} ${r.ceo} ${r.mgmt}`)).toEqual([]);
      const refs = new Set(p.mg.bases.flatMap((b) => b.refs));
      expect(p.figs.filter((f) => !refs.has(f.ref) && !noLines(f)).map((f) => f.ref)).toEqual([]);
      expect(p.mg.rec.filter((r) => r.label === "그 밖" || r.label.endsWith("그 밖")).map((r) => r.ref)).toEqual([]);
    });
    it(`${s}: 누르는 근거 묶음은 모두 경영관리 보고에 있고, 줄을 골라 인쇄할 수 있다`, () => {
      for (const id of new Set([...p.html.matchAll(/data-basis="([^"]+)"/g)].map((x) => x[1]!))) {
        const b = p.mg.bases.find((x) => x.id === id);
        expect(b, id).toBeTruthy(); expect(b!.rows.length, id).toBeGreaterThan(0); expect(b!.say.trim(), id).not.toBe(""); expect(b!.sum.trim(), id).not.toBe("");
      }
    });
  }
  it("골라 넣는 항목·연말 전망·재무 상태·차입금 표의 금액 칸은 하나도 빠짐없이 근거로 이어진다", () => {
    const bare: string[] = [];
    let seen = 0;
    for (const s of SCREENS) {
      const m = full(), names = new Set(chosenExtras(allOn(), s, m, ctxOf(m)).map(([t]) => t));
      for (const it of itemsOf(pair(s, m).html)) {
        const t = it.title.replace(/^\d+\. /, "");
        if (!names.has(t) && !/^(연말 전망|재무 상태|외상매출금 및 차입금)/.test(t)) continue;
        const body = t.startsWith("외상매출금 및") ? it.body.slice(it.body.indexOf("차입금</p>")) : it.body;
        seen++;
        for (const c of body.matchAll(/<td class="n(?: [^"]*)?">([\s\S]*?)<\/td>/g)) if (/[1-9]/.test(text(c[1]!)) && !/^[+−]?[\d,.]+(%|건|곳|개월|명|%p)$/.test(text(c[1]!)) && !c[1]!.includes("data-basis=")) bare.push(`${t}: ${text(c[1]!)}`);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(EXTRAS.length + 4);
    expect(bare).toEqual([]);
  });
  it("근거에 없는 숫자는 「근거 없음」으로 잡힌다(대표 보고 숫자를 근거로 세지 않는다)", () => {
    const m = full();
    m.cardTeams!.depts[0]!.up = { name: "없는 계정", diff: 5_000_000 };
    expect(pair("month", m).mg.rec.find((r) => r.ref === "x-card.1.up")).toMatchObject({ ok: false, mgmt: null });
  });
  it("고른 항목의 숫자가 대조표에 실제로 들어 있다", () => {
    for (const [s, ids] of [["month", ["x-usable", "x-workload", "x-deadlines", "x-ended", "x-card"]], ["year", ["x-clients", "x-staff"]]] as const) {
      const got = new Set(pair(s, full()).figs.map((f) => f.ref.split(".")[0]));
      for (const id of ids) expect(got.has(id), id).toBe(true);
    }
  });
  it("0곳·0건이어도 대표 보고에 적은 숫자는 모두 근거에 있다", () => {
    const E = 1_000_000, none = { n: 0, names: [], rows: [], now: 0, before: 0, before2: 0 };
    const cases: [string, (m: ReportModel) => void, object?][] = [
      ["신규·거래 없음 0곳", (m) => { Object.assign(m.clientChange!, { added: none, gone: none, now: 295 * E, before: 232 * E, before2: 153 * E }); }],
      ["계속 0곳", (m) => { Object.assign(m.clientChange!, { kept: none, now: 105 * E, before: 72 * E, before2: 43 * E }); }],
      ["재작년 장부 없음", (m) => { m.clientChange!.old = undefined as never; m.staffCost!.before2 = null as never; }],
      ["예정 출금·선수금 없음", (m) => { Object.assign(m.usable!, { outs: [], out: 0, tax: 0, taxRough: 0, taxUnknown: 0, held: 0, amount: 860 * E, months: 860 / 90, advance: { total: 0, cost: 0, prepaid: 0, pending: 0, held: 0, rows: [] } }); }],
      ["늘어난 항목 없음", (m) => { m.cardTeams!.depts[1]!.up = null; }],
      ["기한·끝난 행사·일감 없음", () => {}, { filings: [], dates: [], projects: [] }],
    ];
    for (const [name, cut, x] of cases) for (const s of ["month", "year"] as const) {
      const m = full(); cut(m);
      expect(pair(s, m, { ...ctxOf(m), ...x }).mg.rec.filter((r) => !r.ok && !noLines(r)).map((r) => `${name} ${r.ref} ${r.ceo} ${r.mgmt}`)).toEqual([]);
    }
  });
  it("넣지 않은 항목은 경영관리 보고에도 나오지 않는다", () => {
    const m = full(), ids = pair("month", m, ctxOf(m), setExtra(readExtras(null), "card", "month", true)).mg.bases.map((b) => b.id);
    expect(ids).toContain("x-card"); expect(ids).not.toContain("x-usable");
  });
  it("옆 칸의 표도 근거로 이어지고, 접힌 줄의 지금 값에는 링크를 두지 않는다", () => {
    const m = full(), html = extrasPanel(readExtras(null), "month", m, ctxOf(m), { open: new Set(), readonly: false });
    expect(html).toContain('data-basis="x-usable"');
    for (const x of html.matchAll(/<summary>([\s\S]*?)<\/summary>/g)) expect(x[1]).not.toContain("<a");
  });
  it("자료가 없는 항목은 대표 보고와 똑같이 근거에서도 빠진다", () => {
    const m = { ...full(), usable: null, outlook: null, statement: null, loans: [], cardTeams: null, clientChange: null, staffCost: null } as unknown as ReportModel;
    for (const s of SCREENS) { const p = pair(s, m, { ...ctxOf(m), filings: null, projects: [] }); expect(p.mg.rec.filter((r) => !r.ok && !noLines(r)).map((r) => r.ref), s).toEqual([]); }
  });
});

describe("근거 묶음은 건별 줄을 더해 다시 낸 값이다", () => {
  const m = full(), mon = pair("month", m), yr = pair("year", m), of = (p: Pair, id: string) => p.mg.bases.find((b) => b.id === id)!;
  it("쓸 수 있는 자금: 예정 출금 건별·세금 건별·행사별 선수금이 모두 보인다", () => {
    const t = text(of(mon, "x-usable").html);
    for (const s of ["가 외주", "나 용역", "원천세", "부가세", "추정", "법인세 중간", "미정", "코드 모름", "255,000,000"]) expect(t).toContain(s);
  });
  it("한 건이라도 빠지면 어긋남으로 잡힌다", () => {
    const cut = full(), had = collectFigures(() => renderCeoMonth(cut, st, chosenExtras(allOn(), "month", cut, ctxOf(cut)))).figs;
    cut.usable!.outs.pop(); cut.usable!.outs.shift(); cut.cardTeams!.depts[0]!.accounts.pop();
    const rec = renderMgmtMonth(cut, { ceo: had, edits: [], missing: [], extras: { store: allOn(), ctx: ctxOf(cut) } }).rec.filter((r) => !r.ok).map((r) => r.ref);
    expect(rec).toContain("x-usable.out"); expect(rec).toContain("x-usable.total"); expect(rec).toContain("x-card.1");
  });
  it("재무 상태는 계정별, 차입금은 차입처별·장부 계정별 줄이 있다", () => {
    expect(text(of(yr, "x-bs").html)).toContain("차량운반구"); expect(text(of(yr, "x-loans").html)).toContain("나캐피탈"); expect(text(of(yr, "x-loans").html)).toContain("단기차입금");
  });
  it("인원과 급여는 달별 회사 합계만 있다", () => {
    expect(of(yr, "x-staff").rows.length).toBe(11 + 12 + 12);
  });
});

describe("근거로 가는 주소", () => {
  it("지금 보는 보고의 종류·기간으로 이어지고, 다른 링크는 그대로 둔다", () => {
    const h = figB("x-usable.total", 1e8) + '<a href="#own/ar">1</a><a class="btn" href="#mgmt">보고</a>';
    expect(basisHref(h, "month", "")).toContain('href="#mgmt/month" data-basis="x-usable"');
    expect(basisHref(h, "week", "2026-12-11")).toContain('href="#mgmt/week/2026-12-11" data-basis="x-usable"');
    expect(basisHref(h, "year", "")).toContain('<a href="#own/ar">1</a><a class="btn" href="#mgmt">보고</a>');
  });
  it("모두 고른 상태는 항목마다 넣을 수 있는 보고 전부다", () => {
    const s = everyExtra(readExtras(null));
    expect(chosenIds(s, "month")).toEqual(["usable", "workload", "deadlines", "ended", "card"]); expect(chosenIds(s, "year")).toEqual(["clients", "staff"]); expect(chosenIds(s, "week")).toEqual([]);
  });
});

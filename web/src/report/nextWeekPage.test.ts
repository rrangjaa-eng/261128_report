// 주간 대표 보고 「보고 기간」에서 다음 지급 주를 고르면(사용자 지시 2026-12-30): 예상임이 화면·문서에 보이고, 제출 확정은 되지 않는다.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { memoryBackend } from "../localstore";
import { makeSample } from "../mock/sample";
import { isoAddDays } from "../calc/util";
import type { OwnData } from "./fromCalc";
import type { ReportModel } from "./model";
import { periodOptions, withHistory, weekSnap } from "./reportPage";

vi.mock("./fromCalc", async (orig) => ({ ...(await orig<object>()), buildOwnParts: function* () { yield; return null; } }));
vi.mock("./gate", async (orig) => ({ ...(await orig<object>()), reportBlocks: () => [] }));
beforeEach(() => { vi.stubGlobal("addEventListener", () => {}); vi.stubGlobal("window", { addEventListener() {} }); });
afterEach(() => { vi.unstubAllGlobals(); });

function model(): ReportModel {
  const m = makeSample(), fw = m.fourWeeks, cut = fw.weeks.find((w) => fw.payDate <= w.to)!.to, from = isoAddDays(cut, 1);
  const weeks = [0, 7, 14, 21].map((k) => ({ from: isoAddDays(from, k), to: isoAddDays(from, k + 6) }));
  m.nextPay = { payDate: isoAddDays(from, 4), weeks, flows: [], expected: [], plan: [], payouts: [{ ...m.payouts[0]!, id: "n1", client: "다음주거래처", amount: 7_000_000, key: "plan:다음", pick: "n1", checked: true }], unplannedRequests: [], unreadRequests: [] };
  return m;
}
async function open(tab: "report" | "mgmt", hash: (next: string) => string, before?: (db: ReturnType<typeof memoryBackend>, m: ReportModel) => Promise<void>) {
  const { mountReport } = await import("./reportPage");
  const mk = () => ({ innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }) as unknown as HTMLElement;
  const el = mk(), mg = mk(), m = model(), db = memoryBackend();
  await before?.(db, m);
  vi.stubGlobal("location", { hash: hash(m.nextPay!.payDate) }); vi.stubGlobal("document", { title: "", getElementById: () => null });
  const state = { data: { model: m, missing: [] } as unknown as OwnData, st: { added: new Set<string>() }, checks: {}, captures: {}, minCash: null };
  const page = mountReport(el, db, () => "20261201", { state: () => state } as never, undefined, mg);
  await page.show();
  return { html: (tab === "report" ? el : mg).innerHTML, m, page };
}

it("기간 칸: 이번 주 위에 다음 지급 주 하나(예상)", () => {
  const xs = periodOptions("week", "2026-12-31", {}, { next: "2027-01-08" });
  expect(xs.slice(0, 2)).toEqual([{ value: "2027-01-08", label: "1/8 지급 주 · 예상" }, { value: "", label: "이번 주(지금)" }]);
  expect(periodOptions("month", "2026-12", {}, { next: "2027-01-08" }).some((x) => x.label.includes("예상"))).toBe(false);
});

it("다음 지급 주: 예상으로 그리고, 제출 확정 단추가 없고, 인쇄는 된다", async () => {
  const { html, m } = await open("report", (d) => `#report/week/${d}`);
  expect(html).toContain("다음주거래처");
  expect(html).toContain("(예상)");
  expect(html).toMatch(/재무-\d{6}-주간예상/);   // 같은 날 뽑은 이번 주 보고와 문서번호가 달라야 한다
  expect(html).toContain("지급 주 · 예상</b>");
  expect(html).toContain("아직 오지 않은");
  expect(html).not.toContain('id="report-confirm"');
  expect(html).toContain('id="report-print"');
  expect(html).not.toMatch(/href="#own\/(pay|fw-)/);   // 본인 화면은 이번 주 숫자라 잇지 않는다
  expect(m.payouts.some((p) => p.client === "다음주거래처")).toBe(false);
  const now = await open("report", () => "#report/week");
  expect(now.html).toContain('id="report-confirm"');
  expect(now.html).not.toContain("다음주거래처");
});

it("주가 넘어가 다음 지급 주가 아니게 된 옛 주소는 지금 보고", async () => {
  const { html } = await open("report", (d) => `#report/week/${isoAddDays(d, 7)}`);
  expect(html).toContain("<b>지금 보고</b>");
});

it("경영관리 보고도 다음 지급 주의 근거를 그리고 모두 맞는다", async () => {
  const { html } = await open("mgmt", (d) => `#mgmt/week/${d}`);
  expect(html).toContain("모두 일치");
  expect(html).toContain("이번 주 입금 예정");
  expect(html).toContain("아직 오지 않은");
});

it("전주 대비는 이번 주 보고와 견준다: 확정한 것이 있으면 그것, 없으면 지금 이번 주 숫자. 기록에는 남기지 않는다", async () => {
  const seen = await open("report", (d) => `#report/week/${d}`, async (db, m) => {
    const snap = weekSnap(m, { added: new Set() });
    await db.set("reportHistory", { weeks: { [m.fourWeeks.payDate]: { ...snap, payTotal: 5_000_000 } }, months: {} });
  });
  expect(seen.html).toContain("+200만");   // 700만 − 500만
  const bare = await open("report", (d) => `#report/week/${d}`);
  expect(bare.html).not.toContain("+200만");
  expect(bare.html).toContain("−7,710만");   // 700만 − 지금 이번 주 출금 8,410만
});

it("바뀐 일정은 그 보고의 첫 주부터 견준다(이번 주에 끝날 일정을 「없어짐」으로 적지 않는다)", () => {
  const m = model(), first = m.fourWeeks.weeks[0]!.from, plan = [{ key: "t:1", date: first, kind: "들어옴" as const, label: "가", amount: 10_000_000 }];
  const lw = { ...weekSnap({ ...m, fourWeeks: { ...m.fourWeeks, plan } }, { added: new Set() }), payDate: m.fourWeeks.payDate };
  const n = { ...m, fourWeeks: { ...m.fourWeeks, ...m.nextPay!, settled: undefined } } as ReportModel;
  expect(withHistory(n, { weeks: { [lw.payDate]: lw }, months: {} }).planChanges).toEqual([]);
});

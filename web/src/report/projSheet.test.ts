import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { gapRows } from "../summary";
import { GAP_CAUSES } from "../calc/profitgap";
import { REOPENED, ask, done, unsure, watch } from "../calc/judge";
import { gapGroup, renderProj } from "./projSheet";
import type { ProfitGapRow, ReportModel } from "./model";

const nameOf = (k: string) => GAP_CAUSES.find((c) => c.key === k)!.name;
const gap = (id: string, diff: number, keys: string[], o: Partial<ProfitGapRow> = {}): ProfitGapRow => ({
  id, code: id, name: `행사 ${id}`, quote: 1000, budget: 500, revenue: 1000 + diff, cost: 500, iProfit: 500, bProfit: 500 + diff, diff,
  parts: keys.map((key, i) => ({ key, name: nameOf(key), amount: i ? 0 : diff })), note: "", closed: false, clues: [], approval: "팀장 승인", v: ask("ask", "물어봄"), ...o });
function model(rows: ProfitGapRow[], o: Partial<ReportModel> = {}): ReportModel {
  return { ...makeSample(), profitGap: { excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0, rows: [] }, rows, uncompared: [], unassigned: { revenue: 0, cost: 0, lines: 0 }, balanced: true,
    summary: GAP_CAUSES.map((c) => ({ ...c, n: rows.filter((r) => r.parts.some((p) => p.key === c.key)).length, amount: 0 })).filter((c) => c.n) }, ...o };
}
const trOf = (h: string, id: string) => h.match(new RegExp(`<tr[^>]*id="r-${id}"[\\s\\S]*?</tr>`))?.[0] ?? "";
const pane = (h: string, k: string) => { const i = h.indexOf(`<div data-span-pane="${k}"`, h.indexOf("</header>")); return h.slice(i, h.indexOf("<div data-span-pane", i + 5) < 0 ? undefined : h.indexOf("<div data-span-pane", i + 5)); };

describe("이익이 다른 곳: 묶음은 이미 내린 판정과 원인만 읽는다", () => {
  it("물어볼 것은 고치면 맞는 것 · 기다리면 맞는 것 · 까닭이 적힌 것으로, 나머지는 기다림·끝남으로", () => {
    expect(gapGroup(gap("a", 1, ["cost_less", "intranet_blank"])).k).toBe("fix");
    expect(gapGroup(gap("a", 1, ["unknown"])).k).toBe("fix");
    expect(gapGroup(gap("a", 1, ["cost_less"], { v: ask(REOPENED, "x") })).k).toBe("fix");
    expect(gapGroup(gap("a", 1, ["revenue_not_yet"])).k).toBe("come");
    expect(gapGroup(gap("a", 1, ["prior_missing"])).k).toBe("come");
    expect(gapGroup(gap("a", 1, ["revenue_diff"])).k).toBe("why");
    expect(gapGroup(gap("a", 1, ["revenue_diff"], { v: watch("lead-wait", "x") })).k).toBe("wait");
    expect(gapGroup(gap("a", 1, ["paid_not_booked"], { v: done("settled", "x") })).k).toBe("done");
    expect(gapGroup(gap("a", 1, ["revenue_diff"], { v: unsure("x", "자료가 오래됨") })).k).toBe("unsure");
  });
  const rows = [gap("a", -300, ["paid_not_booked"]), gap("b", 200, ["revenue_not_yet"]), gap("c", 100, ["revenue_diff"]), gap("d", 50, ["revenue_diff"], { v: done("settled", "x") }), gap("e", 0, [])];
  it("노란 줄은 고치면 맞춰지는 것뿐이고, 확인이 안 끝난 수는 현황(gapRows)과 같다", () => {
    const m = model(rows), h = pane(renderProj(m, m), "d");
    expect(h.match(/<tr class="csh-x kid nd"/g)).toHaveLength(1);
    expect(trOf(h, "gap-a")).toContain("nd");
    expect(renderProj(m, m)).toContain(`비교한 5곳 가운데 이익이 다른 곳은 4곳이고, 그중 확인이 안 끝난 것은 ${gapRows(m.profitGap).length}곳입니다.`);
    expect(trOf(h, "gap-e")).toBe("");
  });
  it("맞는 곳·견준 곳 합계 줄은 거르기와 상관없이 고정이다", () => {
    const m = model(rows), h = pane(renderProj(m, m), "d");
    expect(h).toMatch(/이익이 맞는 곳[\s\S]*?1곳/);
    expect(h).toMatch(/비교한 곳 모두[\s\S]*?5곳[\s\S]*?2,500[\s\S]*?2,550[\s\S]*?\+50/);
  });
  it("지난달 차이 칸은 지난 월간 보고에 남은 기록이 있을 때만", () => {
    const m = model(rows), p = m.prevMonth!;
    expect(pane(renderProj(m, m), "d")).not.toContain("지난달 차이");
    const w = { ...m, prevMonth: { ...p, gaps: { a: -500 } } };
    expect(trOf(pane(renderProj(w, w), "d"), "gap-a")).toContain('data-l="지난달 차이">−500<');
  });
  it("펼치면 추정 원인과 인트라넷에서 장부까지 계산표, 시스템이 끝낸 것인지, 전표 링크가 있다", () => {
    const m = model(rows, { projects: [{ ...makeSample().projects[0]!, id: "a" }] }), h = renderProj(m, m), x = (id: string) => h.slice(h.indexOf(`id="x-g-${id}"`)).split("</table>")[0]!;
    expect(x("a")).toContain("gap-bridge");
    expect(x("a")).toContain('href="#own/proj-a"');
    expect(x("d")).toContain("시스템이 끝냄");
  });
  it("전체 표에 없는 프로젝트(팀장 승인 전)에는 전표 링크를 걸지 않는다", () => {
    const s = makeSample(), id = s.projects[0]!.id, m = model([gap(id, -300, ["cost_less"])]), x = () => renderProj(m, m).split(`id="x-g-${id}"`)[1]!.split("</table>")[0]!;
    expect(x()).toContain(`#own/proj-${id}"`);
    m.projects[0]!.leadPending = true;
    expect(x()).not.toContain("#own/proj-");
  });
  it("장부 원가가 0원 이하인 프로젝트의 수익률은 「—」", () => {
    const m = model([gap("a", 250, ["revenue_diff"], { quote: 100, budget: 50, revenue: 200, cost: -100, bProfit: 300 })]);
    expect(renderProj(m, m)).not.toMatch(/150(\.0)?%/);
  });
  it("비교할 자료가 없으면 없다고 적고, 자료가 오래돼 판단을 미뤘으면 그렇게 적는다", () => {
    const m = { ...makeSample(), profitGap: null };
    expect(pane(renderProj(m, m), "d")).toContain("인트라넷 프로젝트 목록");
  });
});

describe("전체 표", () => {
  it("이익 차이는 「이익이 다른 곳」의 숫자를 그대로 쓰고, 같으면 「맞음」, 견줄 수 없으면 「—」", () => {
    const s = makeSample(), [p, q, r] = s.projects.filter((x) => !x.leadPending);
    const m = model([gap(p!.id, -300, ["revenue_diff"], { code: p!.id }), gap(q!.id, 0, [], { code: q!.id })]);
    m.profitGap!.excluded.rows = [{ id: r!.id, iProfit: 7, diff: 70 }];
    const none = s.projects.filter((x) => !x.leadPending)[3]!;
    const h = pane(renderProj(m, m), "all"), cell = (id: string) => trOf(h, `proj-${id}`).match(/data-l="이익 차이">([^<]*)</)![1];
    expect(cell(p!.id)).toBe("−300");
    expect(cell(q!.id)).toBe("맞음");
    expect(cell(r!.id)).toBe("+70");
    expect(cell(none.id)).toBe("—");   // 모델이 비교하지 않은 것은 화면이 세지 않는다
  });
  it("행사 달은 최근 달부터, 행사일 없는 것은 맨 끝에 묶인다", () => {
    const m = makeSample(), ps = m.projects.filter((x) => !x.leadPending);
    ps[0]!.event = "2026-11-05"; ps[1]!.event = "2026-12-05";
    const h = renderProj(m, m), key = (i: number) => trOf(h, `proj-${ps[i]!.id}`).match(/data-by-month="([^"]*)"/)![1]!;
    expect([key(2), key(0), key(1)].sort((a, b) => a.localeCompare(b, "ko", { numeric: true }))).toEqual([key(1), key(0), key(2)]);
    expect(key(1)).toMatch(/\|2026년 12월$/);
    expect(key(2)).toMatch(/\|행사일 없음$/);
  });
  it("인트라넷 팀장 승인 전 프로젝트는 없다", () => {
    const m = makeSample(); m.projects[0]!.leadPending = true;
    expect(trOf(renderProj(m, m), `proj-${m.projects[0]!.id}`)).toBe("");
  });
  it("작년 표는 작년 분개장이 있을 때만 단추가 생긴다", () => {
    const m = makeSample(); m.projectsPrev = null as never;
    expect(renderProj(m, m)).not.toContain('data-span="p"');
    m.projectsPrev = { year: "2025", rows: [{ id: "p1", code: "P1", name: "가", client: "나", team: "다", revenue: 100, cost: -50, quote: null, budget: null, carried: true }] } as never;
    const h = renderProj(m, m);
    expect(h).toContain('data-span="p"');
    expect(trOf(h, "projp-p1")).not.toMatch(/%/);
  });
  it("재작년 분개장도 있으면 연도 단추가 하나 더 생기고, 근거와 찾기가 작년 표와 섞이지 않는다", () => {
    const m = makeSample(), r = { id: "p1", code: "P1", name: "가", client: "나", team: "다", revenue: 100, cost: 50, quote: null, budget: null, carried: true };
    m.projectsPrev = { year: "2025", rows: [r] } as never;
    expect(renderProj(m, m)).not.toContain('data-span="pp"');
    m.projectsPrev2 = { year: "2024", rows: [{ ...r, revenue: 777 }] } as never;
    const h = renderProj(m, m);
    expect([...h.matchAll(/data-span="(\w+)"/g)].map((x) => x[1])).toEqual(["d", "all", "p", "pp", "etc"]);
    expect(trOf(h, "projp2-p1")).toContain("777");
    expect(trOf(h, "projp-p1")).not.toContain("777");
    expect(h).toContain('data-ft="projp2"');
    expect(h).toContain("2024년 분개장 행의 프로젝트 항목");
  });
});

it("아래 목록에 예전 화면의 나머지가 다 있다", () => {
  const m = model([gap("a", 1, ["revenue_diff"])]);
  m.profitGap!.uncompared = [{ id: "z", name: "아직", reason: "견적 없음" }];
  m.extra = { ...m.extra, stages: "<i>단계표</i>", backlog: "<i>잔고표</i>" } as never;
  const h = renderProj(m, m);
  for (const s of ['id="r-gap"', 'id="r-gap-kinds"', "<th>프로젝트 코드가 없는 원가</th>", "아직 · 견적 없음", 'id="r-team-goal"', 'id="own-targets"', 'id="r-o-stage"', 'id="r-o-backlog"', "<th>예산</th>", "사전견적 × 원가율"]) expect(h).toContain(s);
});

describe("계산서가 다른 곳(사용자 카드 2026-12-28)", () => {
  const r = (id: string, invoiced: number, revenue: number, o: object = {}) => ({ id, code: id, name: `행사 ${id}`, client: "가상거래처", event: "2027-02-01", approval: "팀장 승인", listed: true, invoiced, revenue, advance: 0, diff: revenue - invoiced, ...o });
  const at = (rows: ReturnType<typeof r>[], o: object = {}) => { const m = { ...model([]), invoiceGap: { rows, n: 9, unread: [], noPrev: false, noPrev2: false, noOld: false, ...o } }; m.evidence["bill-a"] = [{ date: "2026-11-10", no: "7", account: "40100 매출", client: "가상거래처", memo: "", amount: 500 }]; const h = renderProj(m, m); return { h, p: pane(h, "inv") }; };
  it("「이익이 다른 곳」 바로 옆 단추로 열고, 몇 곳을 비교해 몇 곳이 다른지 적는다", () => {
    const { h } = at([r("a", 900, 500), r("b", 100, 300)]);
    expect([...h.matchAll(/data-span="(\w+)"/g)].slice(0, 2).map((x) => x[1])).toEqual(["d", "inv"]);
    expect(h).toContain("비교한 9곳 가운데 2곳");
  });
  it("줄마다 인트라넷 계산서·장부 매출·선수금·차이를 보이고, 펼치면 근거 전표가 있다", () => {
    const { p } = at([r("a", 900, 500, { advance: 100, diff: -300 })]), tr = trOf(p, "bill-a");
    for (const [l, v] of [["인트라넷 계산서", "900"], ["장부 매출", "500"], ["장부 선수금", "100"], ["차이", "−300"]]) expect(tr).toContain(`data-l="${l}">${v}<`);
    expect(p).toContain('data-ev="bill-a"');
  });
  it("장부가 적은 곳·많은 곳·아예 없는 곳·끝수만 다른 곳에 다른 말을 적는다", () => {
    const { p } = at([r("a", 900, 500), r("b", 100, 300), r("c", 900, 0), r("d", 500, 501), r("e", 0, 300, { listed: false })]);
    expect(trOf(p, "bill-e")).toContain("인트라넷 목록에 없는 코드");
    expect(trOf(p, "bill-a")).toContain("코드가 빠졌는지");
    expect(trOf(p, "bill-b")).toContain("이 코드로 들어왔는지");
    expect(trOf(p, "bill-c")).toContain("잡힌 매출과 선수금이 없습니다");
    expect(trOf(p, "bill-d")).toContain("끝수 차이");
  });
  it("매출 전표가 취소돼 합이 0원이면 전표가 없다고 하지 않는다", () => {
    const tr = trOf(at([r("a", 900, 0)]).p, "bill-a");   // at 은 a 에만 근거 전표를 둔다
    expect(tr).toContain("서로 지워져 0원"); expect(tr).not.toContain("없습니다. 전표에");
  });
  it("장부가 많으면 인트라넷 계산서 칸이 덜 적혔을 수도 있다고 말한다", () => { expect(trOf(at([r("b", 100, 300)]).p, "bill-b")).toContain("인트라넷 「계산서」 칸"); });
  it("이미 시작한 여러 날 행사는 행사 시작 전이 아니다", () => {
    expect(trOf(at([r("a", 900, 500, { event: "2099-02-01", eventStart: "2000-01-01" })]).p, "bill-a")).not.toContain("행사 시작 전");
    expect(trOf(at([r("a", 900, 500, { event: "2099-02-01", eventStart: "2099-01-01" })]).p, "bill-a")).toContain("행사 시작 전");
  });
  it("분개장이나 인트라넷 목록이 오래됐으면 판단을 미루고 확인할 것을 적지 않는다", () => {
    const m = { ...model([]), holds: [{ id: "projects", name: "인트라넷 프로젝트", state: "오래됨", why: "x" }], invoiceGap: { rows: [r("a", 900, 500)], n: 9, unread: [], noPrev: false, noOld: false } } as never;
    const h = renderProj(m, m), p = h.slice(h.indexOf('data-span-pane="inv"'));
    expect(p).toContain("인트라넷 프로젝트 오래됨"); expect(p).toContain("판단을 미뤘습니다");
    expect(p).not.toContain("9곳 가운데"); expect(p).not.toContain("코드가 빠졌는지"); expect(trOf(p, "bill-a")).toContain('data-l="차이">');
  });
  it("예전 인트라넷 파일이 없으면 장부에만 있는 코드는 보지 않았다고 적는다", () => {
    expect(at([], { noOld: true }).h).toContain("예전 인트라넷 프로젝트 파일이 없어");
    expect(at([]).h).not.toContain("예전 인트라넷 프로젝트 파일이 없어");
  });
  it("거래처로 묶을 수 있게 줄마다 거래처를 단다", () => { expect(trOf(at([r("a", 900, 500)]).p, "bill-a")).toContain('data-by-client="1|가상거래처"'); });
  it("작년 분개장이 없거나 계산서 칸을 못 읽었으면 그렇게 적는다", () => {
    const { h } = at([], { unread: ["x"], noPrev: true });
    expect(h).toContain("작년 분개장이 없어"); expect(h).toContain("못 읽은 1곳(x)");
  });
  it("재작년 분개장만 없어도 그렇게 적는다(작년 것도 없으면 그 말 하나만)", () => {
    expect(at([r("a", 900, 500)], { noPrev2: true }).h).toContain("재작년 분개장이 없어");
    expect(at([r("a", 900, 500)], { noPrev: true, noPrev2: true }).h).not.toContain("재작년 분개장이 없어");
    expect(at([r("a", 900, 500)]).h).not.toContain("재작년 분개장이 없어");
  });
  it("한 곳도 비교하지 못했으면 모두 맞다고 하지 않는다", () => {
    const { h } = at([], { n: 0, unread: ["x"] });
    expect(h).not.toContain("모두 맞습니다"); expect(h).toContain("못 읽은 1곳(x)");
    expect(at([], { n: 0 }).h).toContain("비교할 프로젝트가 없습니다");
    expect(at([]).h).toContain("비교한 9곳은 모두 맞습니다");
  });
  it("인트라넷 목록이 없으면 단추가 없다", () => { const m = model([]); expect(renderProj(m, m)).not.toContain('data-span="inv"'); });
});

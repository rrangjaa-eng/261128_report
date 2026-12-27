import { describe, expect, it } from "vitest";
import { normalizeJournal, type RawRow } from "../calc/journal";
import { makeSample } from "../mock/sample";
import { costPanel, periodCols, renderCosts, reportCosts, type CostCtx, type CostState } from "./sheet";
import { trialCheck } from "./table";
import { plRows } from "../report/plSheet";
import { esc } from "../report/format";

let sq = 0;
const row = (date: string, code: string, name: string, debit: number, trade = "가상무대", dept = "[0002]기획1팀"): RawRow =>
  ({ da_date: date, no_acct: "1", sq_acttax2: ++sq, cd_acctit: code, nm_acctit: name, mn_bungae1: debit, mn_bungae2: 0, nm_dept: dept, cd_trade: trade === "가상무대" ? "00101" : "00102", nm_trade: trade, nm_remark: `${trade} 적요` });
const L = (rows: RawRow[]) => normalizeJournal(rows).lines;
const lines = L([
  row("20261005", "63300", "행사외주비(도)", 100), row("20261105", "63300", "행사외주비(도)", 900), row("20261110", "63300", "행사외주비(도)", 40, "가상조명"),
  row("20261006", "64301", "행사진행비_현장F&B(도)", 500), row("20261106", "64302", "행사진행비_식대(도)", 300, "가상조명", "[0003]기획2팀"),
  row("20261020", "80200", "직원급여(판)", 3000), row("20261120", "80200", "직원급여(판)", 3000), row("20261120", "93100", "이자비용", 70),
  row("20261205", "81100", "복리후생비(판)", 11),
]);
const prevLines = L([row("20251105", "63300", "행사외주비(도)", 700), row("20251220", "83100", "지급수수료(판)", 60)]);
const model = () => { const m = makeSample(); m.monthSales.month = "2026-11"; return m; };
const ctx = (o: Partial<CostCtx> = {}): CostCtx => ({ lines, prevLines, trial: null, asOf: "20261210", today: "20261210", rep: model(), now: model(), ...o });
const S = (o: Partial<CostState> = {}): CostState => ({ year: "2026", from: 1, to: 11, dept: null, subs: false, hideSalary: true, ...o });

/** 비용이 없는 달도 장부는 있다(통장 줄). 달마다 줄이 있어야 그 해를 다 받은 것이다. */
const fill = (y: string, from = 1) => Array.from({ length: 13 - from }, (_, i) => row(`${y}${String(from + i).padStart(2, "0")}15`, "10300", "보통예금", 1));

describe("비용표 · 보고 달", () => {
  const r = reportCosts(ctx(), null);
  const of = (code: string) => r.rows.find((x) => x.code === code)!;
  it("보고 달 · 지난달 · 올해 지금까지 · 작년을 장부 값 그대로, 원가와 판관비만", () => {
    expect([of("63300").month, of("63300").last, of("63300").ytd, of("63300").prev]).toEqual([940, 100, 1040, 700]);
    expect([of("64300").month, of("64300").last]).toEqual([300, 500]);
    expect(r.rows.some((x) => x.code === "93100")).toBe(false);   // 이자는 매출원가·판관비가 아니다
    expect(r.total).toEqual({ month: 4240, last: 3600, ytd: 7851, prev: 760, prev2: null });
  });
  it("작년에만 있던 계정도 줄로 남는다", () => expect([of("83100").ytd, of("83100").prev]).toEqual([0, 60]));
  it("가장 많이 달라진 거래처를 까닭으로: 그 거래처가 달라진 금액의 절반을 넘을 때만", () => {
    expect(of("63300").why).toBe("가상무대 비용이 800원 늘었습니다.");
    expect(of("64300").why).toContain("가상무대 비용 500원");
    expect(of("80200").why).toBe("");
  });
  it("작년 장부가 없으면 0이 아니라 기록 없음", () => {
    expect(reportCosts(ctx({ prevLines: null }), null).rows[0]!.prev).toBeNull();
    expect(renderCosts(ctx({ prevLines: null }), S())).toContain("기록 없음");
  });
  it("재작년 장부가 있으면 작년 뒤에 재작년 칸, 없으면 칸도 없다. 작년 장부가 없으면 재작년도 비운다", () => {
    const prev2Lines = L([...fill("2024"), row("20240305", "63300", "행사외주비(도)", 90), row("20240305", "82500", "교육훈련비(판)", 8)]);
    const x = reportCosts(ctx({ prev2Lines }), null), at = (c: string) => x.rows.find((q) => q.code === c)!;
    expect([at("63300").prev2, at("64300").prev2, at("82500").ytd, at("82500").prev2, x.total.prev2, x.total.prev]).toEqual([90, 0, 0, 8, 98, 760]);
    const h = renderCosts(ctx({ prev2Lines }), S());
    expect(h).toContain('data-l="재작년"'); expect(h).toMatch(/작년[\s\S]*?재작년[\s\S]*?확인할 것과 달라진 까닭/);
    expect(renderCosts(ctx(), S())).not.toContain("재작년");
    expect(reportCosts(ctx({ prevLines: null, prev2Lines }), null).total.prev2).toBeNull();
  });
  it("재작년 장부에 빠진 달이 있으면 한 해 금액이 아니므로 재작년 칸을 두지 않는다. 회사를 세우기 전 달은 빠진 달이 아니다", () => {
    const prev2Lines = L([...fill("2024", 5), row("20240505", "63300", "행사외주비(도)", 90)]);
    expect(reportCosts(ctx({ prev2Lines }), null).total.prev2).toBeNull();
    expect(renderCosts(ctx({ prev2Lines }), S())).not.toContain('data-l="재작년"');
    expect(reportCosts(ctx({ prev2Lines, founded: "20240502" }), null).total.prev2).toBe(90);
  });
  it("「달마다」에서 재작년도 고를 수 있다", () => {
    const h = renderCosts(ctx({ prev2Lines: L([row("20240305", "63300", "행사외주비(도)", 90)]) }), S({ year: "2024", to: 12 }));
    expect(h).toContain('<option value="2024" selected>2024년</option>'); expect(h).toContain("2024년 1월부터 12월까지 비용");
  });
  it("1월 보고의 지난달은 작년 장부의 12월", () => {
    const m = model(); m.monthSales.month = "2027-01";
    const x = reportCosts(ctx({ lines: L([row("20270105", "63300", "행사외주비(도)", 5)]), prevLines: lines, rep: m, now: m }), null);
    expect([x.rows.find((a) => a.code === "81100")!.last, x.rows.find((a) => a.code === "63300")!.ytd]).toEqual([11, 5]);
  });
  it("팀을 고르면 그 팀 것만", () => expect(reportCosts(ctx(), "0003").total.ytd).toBe(300));
  it("확인할 것은 매출원가·판관비 줄에 월별 손익과 같은 말로", () => {
    const h = renderCosts(ctx(), S());
    const c = ctx(), pl = plRows(c.rep, c.now, null);
    const notes = JSON.parse(/data-notes="([^"]*)"/.exec(h)![1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) as Record<string, { html: string }>;
    for (const [id, g] of [["cogs", "1|매출원가"], ["sga", "2|판관비"]] as const) { const why = pl.find((x) => x.id === id)!.why.join(" "); expect(notes[g]!.html).toContain(esc(why)); }
    expect(renderCosts(ctx(), S({ dept: "0003" }))).toContain("확인할 것은 전체로 볼 때 나옵니다");
  });
});

describe("비용표 · 달마다", () => {
  it("여섯 달까지는 달별로, 넘으면 끝 달이 든 분기만 달별로", () => {
    expect(periodCols("2026", 6, 11).map((p) => p.head)).toEqual(["6월", "7월", "8월", "9월", "10월", "11월"]);
    expect(periodCols("2026", 2, 11).map((p) => p.head)).toEqual(["2~3월", "4~6월", "7~9월", "10월", "11월"]);
    expect(periodCols("2026", 2, 11).flatMap((p) => p.months)).toHaveLength(10);
  });
  it("칸을 누르면 그 기간의 전표, 영업외비용까지 모두, 세부 보기는 세목 줄", () => {
    const h = renderCosts(ctx(), S());
    expect(h).toContain('data-ev="202610"'); expect(h).toContain("이자비용"); expect(h).toContain('data-xopen="y-64300"');
  });
  it("세부 보기는 세목마다 제 줄이라 찾기와 합계가 세목 금액 그대로 맞고, 펴면 그 세목 전표만", () => {
    const h = renderCosts(ctx(), S({ subs: true }));
    expect(h).toMatch(/data-q="행사진행비_현장f&amp;b 64301 64300"[^>]*data-s-tot="500"/); expect(h).toMatch(/data-s-tot="300"/);
    expect(h).not.toContain('data-xopen="y-64300"'); expect(h).toContain('data-xopen="y-63300"');
    const p = costPanel(ctx(), S({ subs: true }), "s-64301", null);
    expect(p).toContain("가상무대 적요"); expect(p).not.toContain("가상조명 적요"); expect(p).not.toContain("세목별");
  });
  it("다른 해에만 있는 팀을 골라 두면 보고 달 표의 고르기에도 그 팀이 남는다", () => {
    const old = L([{ ...row("20251105", "63300", "행사외주비(도)", 7), nm_dept: "[0009]옛팀" }]);
    expect(renderCosts(ctx({ prevLines: old }), S({ dept: "0009" })).match(/value="0009" selected>옛팀/g)).toHaveLength(2);
  });
  it("달마다는 기준일의 달과 전월이 잠정, 보고 달은 월별 손익 모델이 정한 대로", () => {
    const months = (h: string) => h.split('data-span-pane="y"').at(-1)!, rep = (h: string) => h.split('data-ft="cost-y"')[0]!.split('data-ft="cost-m"')[1]!;
    const of = (provisional: boolean) => { const m = model(); m.profit = { ...m.profit, month: { ...m.profit.month, provisional } }; return renderCosts(ctx({ rep: m }), S()); };
    expect(months(of(false))).toMatch(/11월 \(잠정\)/); expect(months(of(false))).not.toMatch(/10월 \(잠정\)/);
    expect(rep(of(false))).not.toContain("(잠정)"); expect(rep(of(true))).toContain("11월 (잠정)");
  });
});

describe("비용표 · 펼침", () => {
  it("보고 달 줄을 펴면 그달 전표와 합계, 팀별·세목별", () => {
    const h = costPanel(ctx(), S(), "m-64300", null);
    expect(h).toContain("가상조명 적요"); expect(h).not.toContain("가상무대 적요");
    expect(h).toContain("기획2팀"); expect(h).toContain("현장F&amp;B");
  });
  it("달마다의 칸을 누르면 그 달들만", () => {
    const h = costPanel(ctx(), S(), "y-63300", ["202610"]);
    expect(h).toContain("1행"); expect(h).toContain("100");
  });
});

describe("시산표", () => {
  it("계정마다 분개장과 시산표를 나란히, 다르면 그 줄이 노랗다", () => {
    const tb = [{ cd_acctit: "63300", nm_acctit: "행사외주비", mn_bungae1: 1040, mn_bungae2: 0 }] as unknown as RawRow[];
    const trial = trialCheck(lines, { rows: tb, asOf: "20261231" });
    expect(trial!.rows.length).toBe(trial!.checked);
    expect(renderCosts(ctx({ trial }), S())).toMatch(/csh-x nd[^>]*data-x="cost-trial"/);
    expect(renderCosts(ctx(), S())).toContain("위하고 시산표가 없어");
  });
});

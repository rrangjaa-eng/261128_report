import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { cashRows, renderCash } from "./cashSheet";
import { payoutsOf, projection } from "./docs";
import { needCount, weekCheck } from "./readiness";
import { wonT } from "../calc/money";
import type { PlanFlow, ReportModel } from "./model";

const st = () => ({ added: new Set<string>() });
/** 자금계획 건별이 있는 모델(날마다 합 flows = 금요일 출금 뺀 건별 합). */
function planned(n = 7): ReportModel {
  const m = makeSample(), fw = m.fourWeeks;
  const plan: PlanFlow[] = [
    ...Array.from({ length: n }, (_, i): PlanFlow => ({ key: `t:${i + 1}`, date: ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22"][i % 4]!, kind: "들어옴", label: `받을곳${i + 1}`, amount: (n - i) * 1_000_000 })),
    { key: "t:90", date: "2026-12-04", kind: "나감", label: "금요일거래처", amount: 9_000_000 },
    { key: "t:91", date: "2026-12-11", kind: "나감", label: "나중거래처", amount: 5_000_000 },
    { key: "t:92", date: "2026-12-18", kind: "나감", label: "다른거래처", amount: 3_000_000 },
    { key: "item:급여", date: "2026-12-10", kind: "나감", label: "급여", amount: 40_000_000 },
  ];
  fw.plan = plan;
  const by = new Map<string, { date: string; in: number; out: number }>();
  for (const p of plan) { if (p.kind === "나감" && p.date === fw.payDate) continue; const f = by.get(p.date) ?? { date: p.date, in: 0, out: 0 }; if (p.kind === "들어옴") f.in += p.amount; else f.out += p.amount; by.set(p.date, f); }
  fw.flows = [...by.values()];
  return m;
}
const byId = (rows: ReturnType<typeof cashRows>, id: string) => rows.find((r) => r.id === id)!;

describe("자금 4주 표의 줄(cashRows)", () => {
  it.each([["건별 있음", planned()], ["건별 없음(날짜별 합만)", makeSample()]])("%s: 딸린 줄의 합 = 합계 줄 = 대표 보고의 4주 전망", (_, m) => {
    const rows = cashRows(m, st()), pj = projection(m, st());
    for (const [id, k] of [["in", "in"], ["out", "out"]] as const) {
      const top = byId(rows, id), kids = rows.filter((r) => r.under === id);
      expect(top.cells).toEqual(pj.weeks.map((w) => w[k]));
      pj.weeks.forEach((_w, i) => expect(kids.reduce((a, r) => a + (r.cells[i] ?? 0), 0)).toBe(top.cells[i]));
      expect(top.total).toBe(pj.weeks.reduce((a, w) => a + w[k], 0));
    }
    expect(byId(rows, "end").cells).toEqual(pj.weeks.map((w) => w.end));
    expect(byId(rows, "open").cells).toEqual([m.fourWeeks.opening, ...pj.weeks.slice(0, -1).map((w) => w.end)]);
  });
  it("거래처가 많으면 큰 4곳만 따로, 나머지는 「그 밖 n곳」 한 줄", () => {
    const kids = cashRows(planned(9), st()).filter((r) => r.under === "in");
    expect(kids.map((r) => r.label)).toEqual(["받을곳1", "받을곳2", "받을곳3", "받을곳4", "그 밖 5곳"]);
  });
  it("이번 금요일 출금은 체크한 것만, 자금계획의 거래처 출금은 한 줄로 모은다", () => {
    const m = planned(), rows = cashRows(m, st());
    expect(byId(rows, "pay").total).toBe(payoutsOf(m, st()).filter((p) => p.checked).reduce((a, p) => a + p.amount, 0));
    expect(byId(rows, "pay").label).toBe("12월 4일 출금");
    expect(rows.find((r) => r.label === "그 밖의 거래처 출금")!.total).toBe(8_000_000);
    expect(rows.find((r) => r.label === "급여")!.cells).toEqual([0, 40_000_000, 0, 0]);
  });
  it("확인할 것은 현황 확인표가 내린 판단 그대로(새 판단 없음)", () => {
    const m = planned();
    m.minCash = 9_000_000_000; m.advice.push({ level: "확인", text: "자금계획에 없는 미지급금이 있습니다.", figure: 1, ref: "ap" });
    const rows = cashRows(m, st()), c = weekCheck(m, st()), of = (id: string) => c.rows.find((r) => r.id === id)!;
    expect(byId(rows, "pay").need).toEqual(of("pay").need);
    expect(byId(rows, "out").need).toEqual(of("out4w").need);
    expect(byId(rows, "end").need).toEqual(of("low").need);
    expect(byId(rows, "end").need.length).toBeGreaterThan(0);
    expect(byId(rows, "pay").was).toBe(m.lastWeek!.payTotal);
  });
  it("지난 보고와 달라진 까닭은 그 까닭이 생긴 줄에 한 번만", () => {
    const m = planned(9);
    m.planChanges = [
      { key: "t:1", kind: "들어옴", label: "받을곳1", before: 4_000_000, after: 9_000_000, diff: 5_000_000, early: 0 },
      { key: "t:77", kind: "들어옴", label: "사라진곳", before: 2_000_000, after: 0, diff: -2_000_000, early: 0 },
    ];
    const rows = cashRows(m, st());
    expect(byId(rows, "in").why.join(" ")).toContain("사라진곳");
    expect(byId(rows, "in").why.join(" ")).not.toContain("받을곳1");
    const one = rows.find((r) => r.label === "받을곳1")!;
    expect(one.was).toBe(4_000_000);
    expect(one.why.join(" ")).toContain("늘었습니다");
    expect(rows.find((r) => r.label === "받을곳2")!.was).toBeNull();
  });
  it("어느 줄에도 없는 바뀐 일정이 두 건을 넘으면 나머지 건수를 적는다", () => {
    const m = planned(9);
    m.planChanges = [1, 2, 3].map((i) => ({ key: `t:9${i}`, kind: "들어옴" as const, label: `사라진곳${i}`, before: 2_000_000, after: 0, diff: -2_000_000, early: 0 }));
    expect(byId(cashRows(m, st()), "in").why.at(-1)).toBe("그 밖에 1건이 더 바뀌었습니다.");
  });
  it("어느 줄에도 없는 바뀐 일정이 두 건을 넘으면 나머지 건수를 적는다", () => {
    const m = planned(9);
    m.planChanges = [1, 2, 3].map((i) => ({ key: `t:9${i}`, kind: "들어옴" as const, label: `사라진곳${i}`, before: 2_000_000, after: 0, diff: -2_000_000, early: 0 }));
    expect(byId(cashRows(m, st()), "in").why.at(-1)).toBe("그 밖에 1건이 더 바뀌었습니다.");
  });
  it("끝 잔액 줄의 달라진 금액은 그 줄 숫자끼리 견준 것이다(가장 적은 날 차이가 아님)", () => {
    const m = planned(); m.minCash = null;
    const r = byId(cashRows(m, st()), "end"), d = Math.abs(r.total! - m.lastWeek!.end4w!);
    expect(d).toBeGreaterThan(0);
    expect(r.why.filter((x) => /지난 보고보다/.test(x))).toEqual([`지난 보고보다 ${wonT(d)} ${r.total! > m.lastWeek!.end4w! ? "늘었습니다" : "줄었습니다"}.`]);
  });
  it("통장 잔액을 모르면 잔액 줄은 모름(0원으로 보이지 않는다)", () => {
    const m = planned(); m.fourWeeks.noBalance = true; m.fourWeeks.opening = 0;
    const rows = cashRows(m, st());
    expect(byId(rows, "open").cells.every((x) => x === null)).toBe(true);
    expect(byId(rows, "end").total).toBeNull();
  });
  it("어림 예상이 있으면 끝 잔액 아래 「예상까지 넣으면」 한 줄, 없으면 없음", () => {
    const m = planned(), pj = projection(m, st());
    expect(byId(cashRows(m, st()), "exp").cells).toEqual(pj.weeks.map((w) => w.endExp));
    m.fourWeeks.expected = [];
    expect(cashRows(m, st()).some((r) => r.id === "exp")).toBe(false);
  });
});

describe("자금 화면(renderCash)", () => {
  const html = (m = planned()) => renderCash(m, st());
  const pane = (h: string, k: "4w" | "3m") => [...h.matchAll(new RegExp(`<div data-span-pane="${k}"( hidden)?>([\\s\\S]*?)(?=<div data-span-pane|<table class="csh csh-l"|</header>)`, "g"))];
  it("다른 화면·보고서가 찾아오는 자리가 모두 있다", () => {
    const m = planned();
    m.unplannedPayables = [{ id: "a", client: "가나", balance: 5, planned: 1, gap: 4 }] as ReportModel["unplannedPayables"];
    const h = html(m);
    for (const id of ["fw-w0", "fw-w3", "fw-low", "pay-h", "pay", "req", "acct", "ap", "ap-a", "exp", "cardwait", "o-flow", "mincash", "manual", "o-whatif", `flow-${m.sixMonths[0]!.month}`, `acct-${m.accounts[0]!.id}`, `pay-${m.payouts[0]!.id}`])
      expect(h.split(`id="r-${id}"`).length - 1, id).toBe(1);
  });
  it("줄마다 펼칠 내용이 바로 아래 있고 접혀 있다(펼치기는 ownPage). 서랍을 여는 줄(.row-click)과 섞이지 않는다", () => {
    const heads = [...html().matchAll(/<tr class="csh-x[^"]*" data-x="([^"]+)"[^>]*>([\s\S]*?)<\/tr>(<tr[^>]*>)/g)];
    expect(heads.length).toBeGreaterThan(6);
    for (const [, x, cells, next] of heads) {
      expect(next).toBe(`<tr class="xr" id="x-${x}" hidden>`);
      expect(cells).toContain(`aria-expanded="false" aria-controls="x-${x}"`);
    }
    expect(html()).not.toMatch(/row-click[^"]*" data-x/);
  });
  it("노란 줄 수와 머리의 「확인할 것」 수가 같다", () => {
    const m = planned(); m.minCash = 9_000_000_000;
    const h = html(m), n = [...h.matchAll(/<tr class="[^"]*\bnd\b[^"]*"/g)].length;
    expect(n).toBeGreaterThan(0);
    expect(h).toContain(`확인할 것 ${n}가지`);
  });
  it("오래된 자료 하나로 여러 줄이 보류돼도 확인할 것은 하나로 센다(현황 needCount 와 같은 셈)", () => {
    const m = planned(), c = weekCheck(m, st()); m.holds = [{ id: "book", name: "분개장", state: "오래됨", why: "오래됨" }] as ReportModel["holds"];
    const n = needCount(weekCheck(m, st())) - needCount(c), rows = cashRows(m, st());
    expect(rows.filter((r) => r.held).length).toBeGreaterThan(1);
    expect(n).toBe(1);
    expect(renderCash(m, st())).toContain(`확인할 것 ${needCount({ rows })}가지`);
    expect(byId(rows, "end").why).toEqual([]);
  });
  it("보고서에서 「이번 보고에서 빼기」로 고친 출금은 체크 칸을 잠그고 까닭을 적는다", () => {
    const m = planned(); m.payouts[0] = { ...m.payouts[0]!, checked: false, dropped: true };
    const box = html(m).match(new RegExp(`<tr id="r-pay-${m.payouts[0]!.id}"[\\s\\S]*?</tr>`))![0];
    expect(box).toMatch(/<input type="checkbox"[^>]* disabled/);
    expect(box).toContain('보고서에서 뺐습니다');
  });
  it.each([[0], [null]])("최소 보유현금이 %s 이면 0원 아래 잔액을 붉게, 모자란 금액을 적는다", (v) => {
    const m = planned(); m.minCash = v; m.fourWeeks.opening = -900_000_000;
    const h = html(m);
    expect(h).toContain("is-low");
    expect(h.match(/<div id="r-fw-low">[\s\S]*?<\/div>/)![0]).toMatch(/<th>= 부족<\/th><td class="n">[\d,]+원/);
  });
  it("3개월은 월간 보고와 같은 달(이번 달부터)이고 끝 잔액이 다음 달 시작 잔액이다", () => {
    const h = html();
    expect(pane(h, "4w").length).toBeGreaterThan(0);
    const body = pane(h, "3m").map((x) => x[2]).join("");
    const cells = (id: string) => [...body.match(new RegExp(`data-row="${id}">([\\s\\S]*?)</tr>`))![1]!.matchAll(/<td class="n[^>]*>([^<]*)</g)].map((x) => x[1]);
    expect(cells("end").length).toBeGreaterThan(2);
    expect(cells("end").slice(0, -1)).toEqual(cells("open").slice(1));
  });
  it("지급 계획만 있고 입금 계획이 없는 달은 들어올 금액에 0이 아니라 「계획 없음」", () => {
    const m = planned(), f = m.sixMonths[1]!; f.in = 0; f.noIn = true;
    const body = pane(renderCash(m, st()), "3m").map((x) => x[2]).join("");
    const cells = [...body.match(/data-row="in">([\s\S]*?)<\/tr>/)![1]!.matchAll(/<td class="n[^>]*>([^<]*)</g)].map((x) => x[1]);
    expect(cells.filter((x) => x === "계획 없음")).toHaveLength(1);
  });
  it("지급 계획만 있고 입금 계획이 없는 달은 들어올 금액에 0이 아니라 「계획 없음」", () => {
    const m = planned(), f = m.sixMonths[1]!; f.in = 0; f.noIn = true;
    const body = pane(renderCash(m, st()), "3m").map((x) => x[2]).join("");
    const cells = [...body.match(/data-row="in">([\s\S]*?)<\/tr>/)![1]!.matchAll(/<td class="n[^>]*>([^<]*)</g)].map((x) => x[1]);
    expect(cells.filter((x) => x === "계획 없음")).toHaveLength(1);
  });
  it("현금 보유 개월 수는 결산에서 넘어온 값을 그대로, 없으면 적지 않는다", () => {
    const m = planned(); m.runway = { months: 1.24, level: "warn", how: [["현금 잔액", 800], ["= 보유 개월 수", "1.2개월"]] } as ReportModel["runway"];
    expect(html(m)).toMatch(/id="r-runway"><p>[^<]*<strong>1\.2개월<\/strong>[\s\S]*현금 잔액<\/th><td class="n">800원/);
    m.runway = undefined;
    expect(html(m)).not.toContain('id="r-runway"');
  });
  it("위쪽 숫자 카드와 접힌 「자세히」는 없다", () => {
    expect(html()).not.toMatch(/class="figs|r-o-cash-more|class="cash-line/);
  });
});

describe("4주 출금 건별: 남은 예산은 프로젝트마다 한 줄(2026-12-29 문제 분석 4-10)", () => {
  it("금요일마다 나눈 몫을 한 줄로 묶고 합계는 그대로다", () => {
    const m = planned(), w = projection(m, st()).weeks;
    const e = (i: number, code: string, amount: number) => ({ id: `budget:${code}:${i}`, date: w[i]!.from, kind: "나감" as const, label: `[${code}] 행사 남은 예산`, amount, cat: "프로젝트 남은 예산", project: { code, name: "행사" } });
    m.fourWeeks.expected = [e(0, "101", 100), e(1, "101", 100), e(2, "101", 101), e(1, "102", 70)];
    const h = renderCash(m, st()), rows = h.split("<tr").filter((r) => r.includes("예상 출금") && /행사 남은 예산/.test(r));
    const one = rows.filter((r) => r.includes("[101]") && r.includes("3번에 나눠"));
    expect(one).toHaveLength(1);
    expect(one[0]).toContain(">301<");
    expect(rows.filter((r) => r.includes("[102]") && !r.includes("번"))).toHaveLength(1);
  });
});

it("자금계획에 없는 미지급금: 물어볼 곳과 확인함으로 내린 곳을 나눠 합계가 확인표의 말과 같다(문제 분석 7-3)", () => {
  const m = makeSample(), u = (id: string, gap: number) => ({ id, client: `곳${id}`, balance: gap, planned: 0, gap }), j = (target: string, state: "물어볼 것" | "끝남") => ({ topic: "미지급", target, name: "", rule: "short", state, why: "" }) as const;
  m.unplannedPayables = [u("1", 100), u("2", 30), u("3", 7)]; m.judged = [{ ...j("1", "물어볼 것") }, { ...j("2", "끝남") }, { ...j("3", "물어볼 것") }];
  const h = renderCash(m, st()), box = h.slice(h.indexOf('id="r-ap"')), t = box.slice(0, box.indexOf("</div>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(t).toContain("확인할 곳 합계 2곳 107"); expect(t).toContain("확인함으로 내린 곳 1곳 30");
  expect(t.indexOf("곳3")).toBeLessThan(t.indexOf("곳2"));
  m.judged = []; expect(renderCash(m, st())).not.toContain("확인함으로 내린 곳");
});

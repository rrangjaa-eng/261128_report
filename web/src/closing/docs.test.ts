// 결산·세금 서류(시안 승인 2026-12-28 「이대로 만들기」): 항목마다 재무제표처럼 보는 표. 숫자는 결산 모델을 읽기만 한다.
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { closingDocs, type DocLine, type DocPane } from "./docs";
import { minTaxRoom } from "./corptax";
import { lawModel } from "./lawview";
import { buildTaxes } from "./taxes";
import { PARTS } from "./view";
import { ITEMS } from "./cashstmt";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) => ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2 });
const year = (y: string, k: number) => [
  j(`${y}0105`, "1", "10300", "보통예금", 500_000_000 * k, 0), j(`${y}0105`, "1", "40100", "용역매출", 0, 500_000_000 * k),
  j(`${y}0110`, "2", "81300", "접대비", 30_000_000 * k, 0), j(`${y}0110`, "2", "10300", "보통예금", 0, 30_000_000 * k),
  j(`${y}0210`, "3", "80200", "급여_본사", 40_000_000 * k, 0), j(`${y}0210`, "3", "10300", "보통예금", 0, 40_000_000 * k),
  j(`${y}0310`, "4", "46000", "외주비", 100_000_000 * k, 0), j(`${y}0310`, "4", "10300", "보통예금", 0, 100_000_000 * k),
  j(`${y}0410`, "5", "10300", "보통예금", 1_000_000 * k, 0), j(`${y}0410`, "5", "90100", "이자수익", 0, 1_000_000 * k),
];
const caps: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: year("2026", 1) } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { "2025": { at: "x", rows: year("2025", 0.5) } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 100_000_000 }, { cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } },
};
const m = buildClosing(caps, { shareholders: "가 / 100 / 아니오 / 50,000,000 / 0", pr_base: 90_000_000, pr_computed: 9_000_000, pr_reduction: 1_000_000, pr_local: 800_000 }, "20261130")!;
const D = closingDocs(m, { taxes: buildTaxes(caps, "20261130", m.schedule), law: lawModel(2026, undefined) });
const pane = (p: keyof typeof D, t: string): DocPane => { const x = D[p].panes.find((q) => q.title === t); if (!x) throw new Error(`${t} 없음: ${D[p].panes.map((q) => q.title)}`); return x; };
const names = (p: DocPane, kinds = "htf") => p.lines.filter((l) => l.kind && kinds.includes(l.kind)).map((l) => l.name);
const line = (p: DocPane, n: string): DocLine => p.lines.find((l) => l.name === n)!;
const kids = (p: DocPane, n: string) => { const i = p.lines.findIndex((l) => l.name === n) + 1, e = p.lines.findIndex((l, k) => k >= i && l.kind !== "d"); return p.lines.slice(i, e); };
const add = (ls: DocLine[], c: number) => ls.reduce((s, l) => s + ((l.v[c] as number | null) ?? 0), 0);

describe("손익계산서", () => {
  const p = pane("tax", "손익계산서");
  it("매출부터 세전이익까지 재무제표 차례로 적는다", () => {
    expect(names(p)).toEqual(["매출", "매출원가", "매출총이익", "판매비와관리비", "영업이익", "영업외수익", "영업외비용", "감가상각비(결산 때 반영할 것)", "대손상각비(충당금 설정)", "세전이익"]);
    expect(p.cols.map((c) => c.name)).toEqual(["지금까지", "연말 예상", "작년"]);
  });
  it("숫자는 세액 계산과 같고 비용은 양수로 적는다", () => {
    expect(line(p, "매출").v).toEqual([m.st.revenue, m.yearEnd.steps.find((s) => s.key === "revenue")!.amount, 250_000_000]);
    expect(line(p, "매출원가").v[0]).toBe(100_000_000);
    expect(line(p, "세전이익").v.slice(0, 2)).toEqual([m.now.pretax, m.yearEnd.pretax]);
    expect(line(p, "매출총이익").v[1]).toBe((line(p, "매출").v[1] as number) - (line(p, "매출원가").v[1] as number));
  });
  it("계정을 더하면 합계가 되고, 원가 계정의 연말 예상은 계산이 없어 비운다", () => {
    for (const n of ["매출원가", "판매비와관리비"]) for (const c of [0, 2]) expect(add(kids(p, n), c), n).toBe(line(p, n).v[c]);
    expect(add(kids(p, "판매비와관리비"), 1)).toBe(line(p, "판매비와관리비").v[1]);
    expect(kids(p, "매출원가").map((l) => l.v[1])).toEqual([null]);
  });
  it("이름이 같은 계정 둘은 코드를 붙여 가른다(문제 분석 5-14)", () => {
    const c2: Captures = { ...caps, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...year("2026", 1),
      j("20260510", "8", "80600", "퇴직급여(판)", 3_000_000, 0), j("20260510", "8", "80800", "퇴직급여(판)", 2_000_000, 0), j("20260510", "8", "10300", "보통예금", 0, 5_000_000)] } } } };
    const d = closingDocs(buildClosing(c2, {}, "20261130")!, { taxes: buildTaxes(c2, "20261130", []), law: lawModel(2026, undefined) }).tax.panes.find((x) => x.title === "손익계산서")!;
    expect(d.lines.map((l) => l.name).filter((n) => n.startsWith("퇴직급여"))).toEqual(["퇴직급여(806)", "퇴직급여(808)"]);
  });
  it("대손상각비는 0원이어도 줄과 안내를 남긴다", () => {
    const l = line(p, "대손상각비(충당금 설정)");
    expect(l.v[1]).toBe(0);
    expect(l.body).toContain(m.badDebt.text.slice(0, 10));
  });
});

describe("법인세 계산서", () => {
  const p = pane("tax", "법인세 계산서");
  it("세전이익에서 당기순이익까지, 작년 칸은 신고서 값", () => {
    const n = names(p);
    expect(n.filter((x) => !x.startsWith("산출세액"))).toEqual(["세전이익", "세무조정", "이월결손금", "과세표준", "감면·공제", "법인세", "지방소득세", "농어촌특별세", "한 해 세금 모두", "더 낼 세금", "당기순이익"]);
    expect(n.find((x) => x.startsWith("산출세액"))).toMatch(/산출세액\(2억 이하 10%, 넘는 금액 20%\)/);
    expect(line(p, "과세표준").v).toEqual([m.now.base, m.yearEnd.base, 90_000_000]);
    expect(line(p, "감면·공제").v[2]).toBe(-1_000_000);
    expect(line(p, "세전이익").v[2]).toBe(null);   // 신고서에 안 넣은 값은 지어내지 않는다
  });
  // 신고서에는 감면·고용공제 말고 다른 공제도 있을 수 있어, 둘만 빼면 신고한 세금보다 커진다(PR 438 자동 검토).
  it.each([[{ pr_total: 6_500_000 }, 6_500_000], [{}, 8_000_000]])("작년 법인세는 신고서의 총부담세액, 그 칸이 비었을 때만 산출세액에서 공제를 뺀 값 %j", (extra, tax) => {
    const x = buildClosing(caps, { pr_computed: 9_000_000, pr_reduction: 1_000_000, pr_local: 800_000, ...extra }, "20261130")!;
    const q = closingDocs(x, { taxes: buildTaxes(caps, "20261130", x.schedule), law: lawModel(2026, undefined) }).tax.panes.find((y) => y.title === "법인세 계산서")!;
    expect([line(q, "법인세").v[2], line(q, "한 해 세금 모두").v[2]]).toEqual([tax, tax + 800_000]);
  });
  it("세무조정 항목을 더하면 세무조정, 세금을 더하면 한 해 세금", () => {
    for (const c of [0, 1]) {
      expect(add(kids(p, "세무조정"), c)).toBe(line(p, "세무조정").v[c]);
      expect(["법인세", "지방소득세", "농어촌특별세"].reduce((s, n) => s + (line(p, n).v[c] as number), 0)).toBe(line(p, "한 해 세금 모두").v[c]);
    }
    expect(line(p, "더 낼 세금").v[1]).toBe(m.yearEnd.payable);
    expect(line(p, "당기순이익").v[1]).toBe(m.yearEnd.netIncome);
  });
});

describe("그 밖의 서류", () => {
  it("서류 일곱 개, 모두 설명 한 줄과 표를 갖고 줄 이름표는 한 번씩만 쓴다", () => {
    expect(Object.keys(D).sort()).toEqual(PARTS.map(([p]) => p).sort());
    for (const d of Object.values(D)) { expect(d.panes.length, d.part).toBeGreaterThan(0); for (const p of d.panes) expect(p.tip, p.title).toMatch(/\.$/); }
    const ids = Object.values(D).flatMap((d) => [...d.panes.flatMap((p) => p.lines), ...d.more].map((l) => l.id));
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
  });
  it("줄마다 숫자 칸 수가 머리칸과 같다", () => {
    for (const d of Object.values(D)) for (const p of d.panes) for (const l of p.lines) expect(l.v.length, `${p.title} ${l.name}`).toBe(p.cols.length);
  });
  it("감면·공제: 위 글의 개수를 더하면 표의 줄 수(「조건 되면 가능」도 센다)", () => {
    const d = D.credits, ns = [...d.sub.matchAll(/(\d+)개/g)].map((x) => Number(x[1]));
    expect(ns).toHaveLength(4);
    expect(ns.reduce((a, b) => a + b, 0)).toBe(d.panes[0]!.lines.length - 1);
  });
  it("감면·공제: 살펴본 제도가 한 줄씩 빠짐없이", () => {
    const ls = pane("credits", "감면·공제 명세서").lines;
    for (const r of m.credits.results) expect(ls.filter((l) => l.name === r.name), r.name).toHaveLength(1);
  });
  it("현금흐름 서류: 제목과 「재무 상태 살핌」에 어느 날까지의 금액인지 적는다(문제 분석 5-8·5-9)", () => {
    const d = D.cash, to = m.cash.to, mon = +to.slice(4, 6);
    expect(d.say).toMatch(new RegExp(`^${mon}월 ${+to.slice(6, 8)}일까지 올해 현금과 예금이 `));
    expect(pane("cash", "재무 상태 살핌").cols[1]).toMatchObject({ name: "올해", small: `1~${mon}월 장부` });
  });
  it("현금흐름표: 기초에서 기말까지 이어지고, 작년 칸은 작년 전표에서", () => {
    const p = pane("cash", "현금흐름표"), v = (n: string, c = 0) => line(p, n).v[c] as number;
    expect(v("기초 현금") + v("영업활동") + v("투자활동") + v("재무활동")).toBe(v("기말 현금"));
    expect(v("기말 현금")).toBe(m.cash!.end);
    expect(v("현금 증감", 1)).toBe(500_000 + 165_000_000);
    expect(v("기말 현금", 1)).toBe(m.cash!.start);
    expect(p.lines.filter((l) => l.kind === "d").every((l) => ITEMS.some((i) => i[2] === l.name))).toBe(true);
  });
  it("잉여금·배당·신용평가: 처분계산서·권장 배당·주주별 배당·신용평가", () => {
    expect(D.credit.panes.map((p) => p.title)).toEqual(["이익잉여금처분계산서", "권장 배당 계산", "주주별 배당", "신용평가"]);
    expect(line(pane("credit", "이익잉여금처분계산서"), "처분할 수 있는 잉여금").v[0]).toBe(m.surplusBook.cur.unappropriated);
    expect(pane("credit", "권장 배당 계산").lines.at(-1)).toMatchObject({ kind: "f" });
  });
  describe("배당을 정했을 때(코드 검토 2026-12-28)", () => {
    const cash = 7_000_000, A = { shareholders: "가 / 60 / 아니오 / 50,000,000 / 0\n나 / 40 / 아니오 / 0 / 0", cashDividend: cash };
    const w = buildClosing(caps, A, "20261130")!, credit = closingDocs(w, {}).credit, of = (t: string) => credit.panes.find((p) => p.title === t)!;
    it("처분계산서의 처분 줄은 주주총회에 내는 양식과 같다: 배당금 = 실제로 할 현금배당, 이익준비금·다음 해 이월도 그 배당으로", () => {
      const s = of("이익잉여금처분계산서"), row = (t: string) => w.surplus.rows.find((r) => r.label.includes(t))!.amount;
      expect(line(s, "배당금").v[0]).toBe(-cash);
      expect(line(s, "이익준비금").v[0]).toBe(0 - row("이익준비금")!);
      expect(line(s, "다음 해로 넘기는 잉여금").v[0]).toBe(row("Ⅳ."));
      const v = (n: string) => line(s, n).v[0] as number;
      expect(v("처분할 수 있는 잉여금") + v("임의적립금 이입") + v("이익준비금") + v("배당금") + v("임의적립금")).toBe(v("다음 해로 넘기는 잉여금"));
    });
    it("주주별 배당은 정한 배당으로 나누고, 배당이 0원이면 세율 선 기준임을 말한다", () => {
      expect(line(of("주주별 배당"), "합계").v[0]).toBe(cash);
      const none = buildClosing(caps, { ...A, cashDividend: 0 }, "20261130")!, p = closingDocs(none, {}).credit.panes.find((x) => x.title === "주주별 배당")!;
      expect(line(p, "합계").v[0]).toBe(none.dividend!.recommended);
      expect(p.tip).toContain("정한 배당이 없어");
    });
  });
  it("장부와 10원까지 다른 납부는 맞음으로 본다(신고서 원 미만 버림)", () => {
    const tax = { ...m.paidTax[0], date: "20260331", kind: "법인세", forYear: 2025, amount: 1_000_010, expected: 1_000_000, how: [["신고서로 계산", 1_000_000, "작년 총부담세액"]] } as (typeof m.paidTax)[number];
    const note = (amount: number) => JSON.stringify(closingDocs({ ...m, paidTax: [{ ...tax, amount }] }, { taxes: buildTaxes(caps, "20261130", m.schedule) }).pay.panes);
    expect(note(1_000_010)).toContain("장부와 같음");
    expect(note(1_000_011)).toContain("계산은 1,000,000원");
  });
  it("낼 세금·낸 세금의 계산 방법은 표로 그린다(값을 쉼표로 이은 글이 아니다)", () => {
    const tax = { ...m.paidTax[0], date: "20260331", kind: "법인세", forYear: 2025, amount: 1_000_010, expected: 1_000_000, how: [["신고서로 계산", 1_000_000, "작년 총부담세액"]] } as (typeof m.paidTax)[number];
    const bodies = closingDocs({ ...m, paidTax: [tax] }, { taxes: buildTaxes(caps, "20261130", m.schedule) }).pay.panes.flatMap((p) => p.lines).map((l) => l.body ?? "").filter(Boolean);
    expect(bodies.length).toBeGreaterThan(0);
    for (const b of bodies) expect(b).toMatch(/^<table class="how-t">/);
    expect(bodies.at(-1)).toContain("1,000,000원");
  });
  it("더 뺄 수 있는 금액: 최저한세가 안 걸리는 공제를 써도 줄지 않고, 남은 세금을 넘지 않는다", () => {
    const l = (used: number, minTax: boolean) => ({ id: "x", name: "x", amount: used, used, reduction: false, nong: false, minTax });
    expect(minTaxRoom({ computed: 100, minTaxFloor: 40, afterCredits: 70, creditLines: [l(10, true), l(20, false)] })).toEqual({ used: 10, left: 50 });
    expect(minTaxRoom({ computed: 100, minTaxFloor: 40, afterCredits: 20, creditLines: [l(10, true), l(70, false)] })).toEqual({ used: 10, left: 20 });
  });
  it("예산: 매출에서 원가를 뺀 팀 총이익, 급여와 그 밖을 뺀 영업이익", () => {
    const p = pane("budget", "예산 손익계산서");
    expect(line(p, "영업이익").v.slice(0, 2)).toEqual([m.plan.total.profit, m.plan.base.profit]);
    expect(Math.abs(add(pane("budget", "팀별 매출 예산").lines.filter((l) => l.kind !== "f"), 0) - m.plan.total.revenue)).toBeLessThan(12);   // 달마다 원 단위로 나누며 생기는 끝수
  });
  it("확인할 것은 노란 줄로 남는다(정하지 않은 배당 값)", () => {
    expect(D.credit.panes.flatMap((p) => p.lines).some((l) => l.need?.includes(`${m.advice.missing.length}개`))).toBe(true);
  });
  it("세금 계산이 멈춰도 납부 서류는 까닭을 말한다", () => {
    const d = closingDocs(m, { taxes: null, payError: "멈춘 까닭" }).pay;
    expect(d.sub).toBe("멈춘 까닭");
  });
});

describe("추정 서류는 제목 옆에 추정이라고 적는다(문제 분석 6-3·6-6)", () => {
  const marks = (d: ReturnType<typeof closingDocs>, p: "tax" | "credits" | "credit" | "cash" | "law") => d[p].panes.map((x) => [x.title, x.mark ?? ""]);
  it("신고 서류와 이름이 같은 표에 붙고 장부 그대로인 표에는 없다", () => {
    const EST = "추정 · 세무사 확인 전";
    expect(marks(D, "tax")).toEqual([["손익계산서", EST], ["법인세 계산서", EST]]);
    expect(Object.fromEntries(marks(D, "credit"))).toMatchObject({ 이익잉여금처분계산서: EST, "권장 배당 계산": EST });
    expect(Object.fromEntries(marks(D, "credits"))["감면·공제 명세서"]).toBe(EST);
    expect(Object.fromEntries(marks(D, "cash"))["현금흐름표"]).toBe("");
    expect(pane("credit", "이익잉여금처분계산서").cols[0]!.name).toBe("연말 예상");
  });
  it("결산 전표가 들어와 순이익이 확정되면 처분계산서에서 추정과 예상을 뺀다", () => {
    const c2: Captures = { ...caps, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...year("2026", 1),
      j("20261231", "90", "40100", "용역매출", 500_000_000, 0), j("20261231", "90", "90100", "이자수익", 1_000_000, 0), j("20261231", "90", "81300", "접대비", 0, 30_000_000), j("20261231", "90", "80200", "급여_본사", 0, 40_000_000),
      j("20261231", "90", "46000", "외주비", 0, 100_000_000), j("20261231", "90", "40000", "손익", 0, 331_000_000), j("20261231", "91", "40000", "손익", 331_000_000, 0), j("20261231", "91", "37500", "이월이익잉여금", 0, 331_000_000)] } } } };
    const b = buildClosing(c2, { closingYear: 2026 }, "20270320")!;
    expect(b.surplusBook.cur.state).toBe("확정");
    const x = closingDocs(b, {}).credit.panes.find((q) => q.title === "이익잉여금처분계산서")!;
    expect([x.mark ?? "", x.cols[0]!.name]).toEqual(["", "2026년 결산"]);
    expect(b.surplus.rows.find((r) => r.label.includes("당기순이익"))!.plain).toBe("올해 번 이익(세금 제외한 뒤)");
  });
});

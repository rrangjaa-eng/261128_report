// 결산·세금 표 한 장(목업 승인 2026-12-26): 일곱 단계가 한 표의 줄이고, 누르면 그 단계의 줄이 표 안에서 펴진다.
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { pairSteps } from "./corptax";
import { amt } from "../calc/money";
import { esc } from "../report/format";
import { lawModel } from "./lawview";
import { renderClosing } from "./sheet";
import { buildTaxes } from "./taxes";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) => ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2 });
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20260105", "1", "10300", "보통예금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 30_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 30_000_000),
  j("20261120", "3", "10800", "외상매출금", 22_000_000, 0), j("20261120", "3", "40100", "용역매출", 0, 20_000_000), j("20261120", "3", "25500", "부가세예수금", 0, 2_000_000),
] } } }, wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } } };
const m = buildClosing(caps, { shareholders: "가 / 100 / 아니오 / 50,000,000 / 0" }, "20261130")!;
const full = { taxes: buildTaxes(caps, "20261130", m.schedule), law: lawModel(2026, undefined) };
const h = renderClosing(m, full);
const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** 단계 하나의 줄들. */
const part = (html: string, p: string) => new RegExp(`<tbody data-part-body="${p}"[^>]*>([\\s\\S]*?)<!--/${p}-->`).exec(html)![1]!;
const rowOf = (html: string, x: string) => new RegExp(`<tr class="csh-x[^"]*" data-x="${x}"[^>]*>[\\s\\S]*?</tr>`).exec(html)![0];

describe("결산·세금 표 한 장", () => {
  it("모든 계산 줄의 풀이와 근거(지금까지·연말 예상)가 빠지지 않는다", () => {
    const t = text(part(h, "tax")).replace(/\s/g, "");
    for (const s of pairSteps(m.now, m.yearEnd)) for (const x of [s.plain, s.a?.note, s.b?.note]) if (x) expect(t, s.label).toContain(text(esc(x)).replace(/\s/g, ""));
  });
  it("단계 일곱이 차례대로 줄이고, 처음에는 법인세만 펴진다", () => {
    expect([...h.matchAll(/<button type="button" class="cs-b" data-part="(\w+)" aria-expanded="(\w+)"/g)].map((x) => `${x[1]}:${x[2]}`))
      .toEqual(["law:false", "tax:true", "credits:false", "cash:false", "credit:false", "budget:false", "pay:false"]);
    expect([...h.matchAll(/<tbody data-part-body="(\w+)"[^>]*? hidden>/g)].map((x) => x[1])).toEqual(["law", "credits", "cash", "credit", "budget", "pay"]);
    expect(renderClosing(m, { ...full, part: "credits" })).toMatch(/data-part="credits" aria-expanded="true"/);
  });
  it("세액 계산의 모든 줄이 표의 줄이거나 「세전이익」 펼침의 계산표에 있다", () => {
    const steps = pairSteps(m.now, m.yearEnd), upto = steps.findIndex((s) => s.key === "pretax");
    for (const s of steps.slice(upto)) expect(h, s.label).toContain(`data-x="cl-tax-${s.key}"`);
    const calc = rowOf(h, "cl-tax-pretax") && h.slice(h.indexOf('data-tab="계산"'));
    for (const s of steps.slice(0, upto)) expect(calc.slice(0, calc.indexOf("</table>")), s.label).toContain(s.label.replace(/^[=+−±]\s*/, ""));
  });
  it("법인세 줄의 금액은 세액 계산과 같다(지금까지·연말 예상)", () => {
    for (const s of pairSteps(m.now, m.yearEnd).filter((x) => ["pretax", "adj", "carryLoss", "base", "computed", "credits", "local", "prepaid", "payable", "taxTotal", "net"].includes(x.key))) {
      const r = rowOf(h, `cl-tax-${s.key}`);
      expect(r, s.key).toContain(`data-l="지금까지">${s.a ? amt(s.a.amount) : "—"}</td>`);
      expect(r, s.key).toContain(`data-l="연말 예상">${s.b ? amt(s.b.amount) : "—"}</td>`);
    }
    expect(text(h)).toContain(`${amt(Math.abs(m.yearEnd.payable))}원으로 예상합니다`);
  });
  it("감면·공제 후보마다 한 줄, 답할 것은 노란 줄이고 제목의 개수와 맞는다", () => {
    const c = part(h, "credits");
    for (const r of m.credits.results) {
      if (r.verdict === "해당 없음") expect(c, r.id).not.toContain(`data-x="cl-credits-${r.id}"`);
      else expect(rowOf(c, `cl-credits-${r.id}`).includes(" nd"), r.id).toBe(r.verdict === "확인 필요");
    }
    const n = [...h.matchAll(/<tr class="csh-x (?:kid )?nd"/g)].length;   // 단계 안의 노란 줄 + 표 아래 점검 줄
    expect(h).toContain(`data-needs="${n}"`);   // 메뉴 옆 표시가 읽는 수
    expect(n).toBeGreaterThan(0);
    expect(text(h)).toContain(`확인할 것 ${n}가지가 남았습니다`);
  });
  it("점검 줄만 노랗더라도 「모두 확인했습니다」라고 하지 않는다", () => {
    const only = renderClosing({ ...m, hasOpening: false }, full), one = [...only.matchAll(/<tr class="csh-x (?:kid )?nd"/g)].length;
    expect(/<tr class="[^"]*nd" data-x="cl-check"/.test(only)).toBe(true);
    expect(only).toContain(`data-needs="${one}"`);
  });
  it("견준 분기가 없으면 부가세가 같다고 하지 않는다", () => {
    const vat = (state: string) => text(rowOf(renderClosing(m, { ...full, taxes: { ...full.taxes!, vat: [{ period: "2026년 3분기", due: "20261025", calc: 1, paid: 1, paidDate: null, waiting: 0, state }] } as never }), "cl-pay-vat"));
    expect(vat("납부 전")).toContain("아직 견줄 수 있는 납부가 없습니다");
    expect(vat("맞음")).toContain("1개 분기 모두 같습니다");
  });
  it("직접 확인한 중간예납만 있어도 이미 낸 세금으로 말한다", () => {
    const steps = m.yearEnd.steps.filter((s) => s.key !== "prepaid" && s.key !== "paidOff"), paid = { ...steps[0]!, key: "paidOff", amount: -5_000_000 };
    expect(text(renderClosing({ ...m, yearEnd: { ...m.yearEnd, steps: [...steps.slice(0, -3), paid, ...steps.slice(-3)] } } as never, full))).toContain("이미 낸 5,000,000원을 뺀 금액입니다");
  });
  it("접힌 단계만 노랗고 확인할 것을 말한다. 펴면 까닭을 말한다", () => {
    const step = (html: string) => /<tr class="csh-x sum[^"]*" data-step="credits"[\s\S]*?<\/tr>/.exec(html)![0];
    expect(step(h)).toMatch(/^<tr class="csh-x sum nd"/);
    expect(step(h)).toMatch(/<span data-shut>[^<]+<\/span><span data-open hidden>/);
    const open = step(renderClosing(m, { ...full, part: "credits" }));
    expect(open).toMatch(/^<tr class="csh-x sum"/);
    expect(open).toMatch(/<span data-shut hidden>[^<]+<\/span><span data-open>/);
  });
  it("예전 화면의 묶음이 하나도 빠지지 않고 한 번씩만 있다", () => {
    for (const id of ["c-law", "c-lawvals", "c-lawcredits", "c-ops", "c-schedule", "c-dep", "c-adj", "c-baddebt", "c-prior", "c-compare", "c-cq", "c-cash", "c-credit", "c-surplus", "c-dividend", "c-sh", "c-budget", "c-annual", "c-pay", "c-calendar", "c-wht"])
      expect(h.split(`id="${id}"`).length - 1, id).toBe((id === "c-schedule" && !m.schedule.length) || (id === "c-lawcredits" && !full.law.credits.length) ? 0 : 1);
    for (const t of ["현금흐름표", "재무 건전성 점검", "주요 시사점", "재무 12항목", "비재무 11항목", "작년에 받은 평가", "처분계산서", "위하고 결산 화면", "총액별 세금", "이 예산으로 확정", "실적", "지난 부가세", "납부처", "해마다 남은 금액", "결산 숫자 점검"]) expect(text(h), t).toContain(t);
    for (const q of ["closingYear", "depAnnual", "carryLoss", "pr_base", "bg_growth", "sh_0_name", "cr_ceo"]) expect(h.split(`data-q="${q}"`).length - 1, q).toBe(1);
  });
  it("곧 낼 세금은 한 건이 한 줄이다", () => {
    const p = part(h, "pay");
    for (const d of full.taxes!.due.slice(0, 1)) expect(p).toContain(amt(d.amount));
  });
  it("현금흐름의 세 갈래를 더하면 현금 늘어난 금액이다", () => {
    const c = part(h, "cash");
    expect(rowOf(c, "cl-cash-op")).toContain(amt(m.cash!.Y.op));
    expect(/data-step="cash"[\s\S]*?<\/tr>/.exec(h)![0]).toContain(amt(m.cash!.Y.total));
  });
  it("세금 자료나 세법 기준을 못 읽어도 나머지는 그린다", () => {
    const x = renderClosing(m, { payError: "세금 납부 계산이 멈췄습니다" });
    expect(x).toContain("세금 납부 계산이 멈췄습니다");
    expect(x).toContain('data-x="cl-tax-payable"');
  });
});

describe("재작년 신고서 칸(사용자 카드 2026-12-27)", () => {
  const byYear = { 2025: { pr_bookPretax: 70_000_000, pr_base: 60_000_000 }, 2026: { pr_bookPretax: 90_000_000, pr_base: 80_000_000 } };
  it("앞 해 결산에 넣어 둔 작년 신고서가 재작년 칸이 된다", () => {
    const x = buildClosing(caps, { byYear } as never, "20261130")!, t = renderClosing(x, full);
    expect(x.prior2).toMatchObject({ bookPretax: 70_000_000 });
    expect(t).toContain(">재작년</th>");
    expect(rowOf(t, "cl-tax-pretax")).toMatch(/data-l="작년">90,000,000<\/td><td[^>]*data-l="재작년">70,000,000<\/td>/);
    expect(t.match(/data-l="재작년"/g)!.length).toBe(t.match(/data-l="작년"/g)!.length);
    expect(t).not.toMatch(/<tr class="xr"[^>]*><td colspan="5"/);
  });
  it("재작년 신고서가 없으면 칸도 없다", () => { expect(m.prior2).toBeNull(); expect(h).not.toContain("재작년</th>"); });
});

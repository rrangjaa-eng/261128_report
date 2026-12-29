// 결산·세금 서류 화면(시안 승인 2026-12-28): 위에서 서류를 고르고, 서류는 결산표 모양의 표, 입력 칸은 「정한 값」 한 장에만 있다.
import { describe, it, expect } from "vitest";
import { pairSteps } from "./corptax";
import { amt } from "../calc/money";
import { esc } from "../report/format";
import { lawModel } from "./lawview";
import { renderClosing } from "./sheet";
import { closingDocs, docNeeds } from "./docs";
import { buildTaxes } from "./taxes";
import { closingValues } from "./values";
import { answersFor, buildClosing } from "./build";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) => ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2 });
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20260105", "1", "10300", "보통예금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 30_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 30_000_000),
  j("20261120", "3", "10800", "외상매출금", 22_000_000, 0), j("20261120", "3", "40100", "용역매출", 0, 20_000_000), j("20261120", "3", "25500", "부가세예수금", 0, 2_000_000),
] } } }, wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } } };
const answers = { shareholders: "가 / 100 / 아니오 / 50,000,000 / 0", dv_big: "있음", dv_bigAmt: 30_000_000 };
const m = buildClosing(caps, answers, "20261130")!;
const full = { taxes: buildTaxes(caps, "20261130", m.schedule), law: lawModel(2026, undefined), values: closingValues(m, answersFor(answers as never, 2026)) };
const h = renderClosing(m, full);
const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** 서류 하나의 줄들. */
const part = (html: string, p: string) => new RegExp(`<div data-part-body="${p}"[^>]*>([\\s\\S]*?)<!--/${p}-->`).exec(html)![1]!;
const rowOf = (html: string, x: string) => new RegExp(`<tr class="[^"]*" (?:id|data-x)="${x}"[^>]*>[\\s\\S]*?</tr>`).exec(html)![0];
const yellow = (html: string) => [...html.matchAll(/<tr class="[^"]*\bnd\b[^"]*" (?:data-x|id)="/g)].length;
const PARTS7 = ["law", "tax", "credits", "cash", "credit", "budget", "pay"];

describe("결산·세금 서류 화면", () => {
  it("모든 계산 줄의 풀이와 근거(지금까지·연말 예상)가 빠지지 않는다", () => {
    const t = text(part(h, "tax")).replace(/\s/g, "");
    for (const s of pairSteps(m.now, m.yearEnd)) for (const x of [s.plain, s.a?.note, s.b?.note]) if (x) expect(t, s.label).toContain(text(esc(x)).replace(/\s/g, ""));
  });
  it("서류 일곱을 위에서 고르고, 처음에는 법인세만 보인다", () => {
    expect([...h.matchAll(/<button type="button" data-part="(\w+)" aria-pressed="(\w+)"/g)].map((x) => `${x[1]}:${x[2]}`)).toEqual(PARTS7.map((p) => `${p}:${p === "tax"}`));
    expect([...h.matchAll(/<div data-part-body="(\w+)" hidden>/g)].map((x) => x[1])).toEqual(PARTS7.filter((p) => p !== "tax"));
    expect(renderClosing(m, { ...full, part: "credits" })).toMatch(/data-part="credits" aria-pressed="true"/);
  });
  it("서류의 줄은 하나도 빠지지 않고 한 번씩, 금액은 서류와 같다", () => {
    const docs = closingDocs(m, full);
    for (const d of Object.values(docs)) for (const l of [...d.panes.flatMap((x) => x.lines), ...d.more]) expect(h.split(new RegExp(`(?:id|data-x)="${l.id}"`)).length - 1, l.id).toBe(1);
    for (const d of Object.values(docs)) for (const p of d.panes) for (const l of p.lines) for (const v of l.v) if (typeof v === "number") expect(rowOf(h, l.id), l.id).toContain(amt(v));
  });
  it("세율 구간은 구간마다 한 줄, 줄 이름의 날짜는 가운데서 갈리지 않는다", () => {
    const r = rowOf(h, "cl-law-r-법인세율");
    expect(r.match(/<span class="ln">/g)!.length).toBeGreaterThanOrEqual(6);
    expect(text(r)).not.toContain(" / ");
    for (const x of part(h, "pay").matchAll(/<tr class="fs-[^>]*id="cl-pay-[^"]*">[\s\S]*?<\/tr>/g)) for (const d of x[0].match(/(.{17})\d{4}-\d{2}-\d{2}/g) ?? []) expect(d).toContain('class="nb">');
  });
  it("입력 칸은 정한 값 한 장에만 있다(세법 값 확인은 세법 기준에)", () => {
    for (const p of PARTS7.filter((x) => x !== "law")) expect(part(h, p), p).not.toMatch(/<input|<select|<textarea/);
    for (const v of full.values) expect(h.includes(`data-set-value="${v.key}"`), v.key).toBe(true);
    expect(h).toContain('data-q="closingYear"');
  });
  it("줄에 쓴 정한 값은 이름과 지금 값을 적고, 누르면 그 줄로 간다", () => {
    expect(h).toMatch(/href="#closing\/vals\/dv_big"[^>]*>[^<]*있음/);
    expect(h).toMatch(/href="#closing\/vals\/dv_bigAmt"[^>]*>[^<]*30,000,000/);
  });
  it("정한 값을 보고 있으면 서류는 숨고, 돌아갈 서류를 기억한다", () => {
    const x = renderClosing(m, { ...full, part: "cash", vals: { on: true } });
    expect(x).toMatch(/<div data-docs hidden>/); expect(x).toMatch(/<div data-vals>/);
    expect(x).toMatch(/<a class="seg-btn" href="#closing\/cash" data-side="docs">결과와 계산<\/a><a class="seg-btn" href="#closing\/vals" data-side="vals" aria-current="true">/);
    expect(h).toMatch(/<div data-vals hidden>/);
  });
  it("노란 줄 수와 메뉴 옆 표시가 같은 수다", () => {
    const n = yellow(h);
    expect(n).toBeGreaterThan(0);
    expect(n).toBe(Object.values(closingDocs(m, full)).reduce((s, d) => s + docNeeds(d).length, 0) + (/<tr class="[^"]*nd" data-x="cl-check"/.test(h) ? 1 : 0));
    expect(h).toContain(`data-needs="${n}"`);
  });
  it("점검 줄만 노랗더라도 확인할 수에 든다", () => {
    const only = renderClosing({ ...m, hasOpening: false }, full);
    expect(/<tr class="[^"]*nd" data-x="cl-check"/.test(only)).toBe(true);
    expect(only).toContain(`data-needs="${yellow(only)}"`);
  });
  it("견준 분기가 없으면 부가세가 같다고 하지 않는다", () => {
    const vat = (state: string) => text(renderClosing(m, { ...full, taxes: { ...full.taxes!, vat: [{ period: "2026년 3분기", due: "20261025", calc: 1, paid: 1, paidDate: null, waiting: 0, state }] } as never }));
    expect(vat("납부 전")).toContain("아직 견줄 수 있는 납부가 없습니다");
    expect(vat("맞음")).toContain("1개 분기 모두 같습니다");
  });
  it("낸 부가세가 계산과 다르면 그 세금 줄이 노랗고 한 번만 센다(2026-12-29 E-48)", () => {
    const pay = (state: string, paid: number | null) => closingDocs(m, { ...full, taxes: { ...full.taxes!, vat: [{ period: "2026년 3분기", due: "20261025", calc: 1000, paid, paidDate: null, waiting: 0, state }] } as never }).pay;
    const base = docNeeds(pay("맞음", 1000)).length, diff = docNeeds(pay("차이", 3000));
    expect(diff).toHaveLength(base + 1);
    expect(diff.find((l) => l.name === "부가세 2026년 3분기")?.need).toBe("장부로 계산하면 1,000원인데 3,000원을 냈습니다.");
    expect(docNeeds(pay("납부 전표 없음", null)).find((l) => l.id === "cl-pay-vat")?.need).toContain("1개");
  });
  it("예전 화면의 묶음이 하나도 빠지지 않고 한 번씩만 있다", () => {
    for (const id of ["c-law", "c-lawvals", "c-lawcredits", "c-ops", "c-schedule", "c-dep", "c-adj", "c-baddebt", "c-compare", "c-cash", "c-annual", "c-pay", "c-calendar", "c-wht"])
      expect(h.split(`id="${id}"`).length - 1, id).toBe((id === "c-schedule" && !m.schedule.length) || (id === "c-lawcredits" && !full.law.credits.length) ? 0 : 1);
    for (const t of ["현금흐름표", "재무 건전성 점검", "주요 시사점", "재무 12항목", "비재무 11항목", "작년에 받은 평가", "처분계산서", "위하고 결산 화면", "총액별 세금", "이 예산으로 확정", "실적", "지난 부가세", "납부처", "해마다 남은 금액", "결산 숫자 점검"]) expect(text(h), t).toContain(t);
  });
  it("세금 자료나 세법 기준을 못 읽어도 나머지는 그린다", () => {
    const x = renderClosing(m, { payError: "세금 납부 계산이 멈췄습니다" });
    expect(x).toContain("세금 납부 계산이 멈췄습니다");
    expect(x).toContain('"cl-tax-t-payable"');
  });
});

describe("재작년 신고서 칸(사용자 카드 2026-12-27)", () => {
  const byYear = { 2025: { pr_bookPretax: 70_000_000, pr_base: 60_000_000 }, 2026: { pr_bookPretax: 90_000_000, pr_base: 80_000_000 } };
  it("앞 해 결산에 넣어 둔 작년 신고서가 재작년 칸이 된다", () => {
    const x = buildClosing(caps, { byYear } as never, "20261130")!, t = renderClosing(x, full);
    expect(x.prior2).toMatchObject({ bookPretax: 70_000_000 });
    expect(t).toContain(">재작년</th>");
    expect(rowOf(t, "cl-tax-t-pretax")).toMatch(/data-l="작년">90,000,000<\/td><td[^>]*data-l="재작년">70,000,000<\/td>/);
  });
  it("재작년 신고서가 없으면 칸도 없다", () => { expect(m.prior2).toBeNull(); expect(h).not.toContain("재작년</th>"); });
});

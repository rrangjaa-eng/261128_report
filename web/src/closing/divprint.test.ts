// 배당 설명 한 장(인쇄)과 인쇄 틀. 금액·이름은 가짜.
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { dividendSheet } from "./divprint";
import { printSheet } from "./printsheet";
import { renderClosing } from "./sheet";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
    j("20261105", "1", "10300", "보통예금", 500_000_000, 0), j("20261105", "1", "40100", "용역매출", 0, 500_000_000),
    j("20261110", "2", "81300", "접대비", 30_000_000, 0), j("20261110", "2", "10300", "보통예금", 0, 30_000_000),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } },
} as unknown as Captures;
const answers = { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음", shareholders: "가 / 100 / 아니오 / 30,000,000 / 0" };

describe("배당 설명 한 장", () => {
  const m = buildClosing(caps, answers, "20261130")!;
  const h = dividendSheet(m);
  it("결재 보고서 양식: 제목·결재란·작성일·보고 요약", () => {
    expect(h).toContain("2026년 이익잉여금 처분·배당 판단");
    expect(h).toContain('class="approve"');
    expect(h).toContain("2026. 11. 10.");
    expect(h).toContain("보고 요약");
    expect(h).toContain("배당 한도");
  });
  it("수신은 대표 보고와 같은 이름(적지 않았으면 대표이사)", () => {
    expect(h).toContain("<th>수신</th><td>대표이사</td>");
    expect(dividendSheet(m, { to: { dept: "", name: "라<마", title: "사장", at: "" } })).toContain("<th>수신</th><td>라&lt;마 사장</td>");
  });
  it("결재란은 적어 둔 직함, 없으면 담당·대표이사", () => {
    expect(h).toContain("<th>담당</th><th>대표이사</th>");
    const w = (title: string) => ({ dept: "", name: "가나다", title, at: "" });
    expect(dividendSheet(m, { from: w("실장"), to: w("사장") })).toContain("<th>실장</th><th>사장</th>");
  });
  it("배당 총액별 세금·건강보험료 표가 들어 있다", () => {
    expect(h).toContain("배당 총액별 세금·건강보험료");
    expect(h).toContain("건강보험료");
    expect(h).toContain("(권장)");
  });
  it("항목 번호가 빈 항목 없이 1부터 이어진다", () => {
    const nums = [...h.matchAll(/<h2>(\d+)\. /g)].map((x) => Number(x[1]));
    expect(nums).toEqual(nums.map((_, i) => i + 1));
    expect(nums.length).toBeGreaterThanOrEqual(3);
  });
  it("화면에 인쇄 단추가 있다", () => {
    expect(renderClosing(m, { part: "credit" })).toContain("data-div-print");
  });
});

describe("인쇄 틀", () => {
  it("인쇄할 동안만 한 장을 붙이고, 끝나면 뗀다", () => {
    const listeners: Record<string, () => void> = {};
    const els: { id: string; innerHTML: string; remove: () => void }[] = [];
    const doc = {
      getElementById: (id: string) => els.find((e) => e.id === id) ?? null,
      createElement: () => { const e = { id: "", innerHTML: "", remove: () => { els.splice(els.indexOf(e), 1); } }; return e; },
      body: { appendChild: (e: never) => { els.push(e); }, classList: { s: new Set<string>(), add(c: string) { this.s.add(c); }, remove(c: string) { this.s.delete(c); }, contains(c: string) { return this.s.has(c); } } },
      defaultView: { addEventListener: (t: string, f: () => void) => { listeners[t] = f; } },
    };
    let printed = 0;
    printSheet("<p>가짜</p>", doc as never, () => { printed++; expect(els.length).toBe(1); expect(doc.body.classList.contains("print-sheet-on")).toBe(true); });
    expect(printed).toBe(1);
    listeners.afterprint?.();
    expect(els.length).toBe(0);
    expect(doc.body.classList.contains("print-sheet-on")).toBe(false);
  });
});

describe("배당 세금표 용어: 「돈」 대신 업무 용어(docs/rules/screens.md 「용어」, 사용자 2026-12-04)", () => {
  const m = buildClosing(caps, answers, "20261130")!;
  it("인쇄·화면 모두 「주주 실수령액」", () => {
    for (const h of [dividendSheet(m), renderClosing(m)]) {
      expect(h).not.toContain("주주 손에 남는 돈");
    }
    expect(dividendSheet(m)).toContain("주주 실수령액");
  });
});

// 다시 검토 지적(2026-12-29): 화면은 연도로 적는데 인쇄본은 「올해」였다. 이름을 지키려고 넣은 보이지 않는 글자는 화면 글에 남았다.
describe("지난 해 결산의 인쇄본", () => {
  const jr = (caps as unknown as Record<string, unknown>).wehago_journal;
  const prev = { ...caps, wehago_journal: { label: "분개장", parts: {} }, wehago_journal_prev: jr } as unknown as Captures;
  it("「올해」「내년」을 연도로 적는다", () => {
    const m = buildClosing(prev, { ...answers, closingYear: 2026 } as never, "20270115")!;
    expect(m.st.year).toBe(2026);
    expect(dividendSheet(m).match(/.{0,20}(?:올해|작년|내년).{0,20}/g)).toBeNull();
    expect(dividendSheet({ ...m, todayYear: 2026, advice: { ...m.advice, reasons: ["올해 이익"] } })).toContain("올해 이익");
    expect(dividendSheet({ ...m, advice: { ...m.advice, reasons: ["올해 이익"] } })).toContain("2026년 이익");
  });
  it("보이지 않는 글자는 화면에 남지 않고 장부 이름은 그대로다", () => {
    const rows = [...(jr as { parts: { a: { rows: Record<string, unknown>[] } } }).parts.a.rows.map((r) => (r.no_acct === "2" ? { ...r, nm_remark: "올해 감사 선물" } : r))];
    for (const [c, a, day] of [[{ ...caps, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows } } } }, answers, "20261130"],
      [{ ...prev, wehago_journal_prev: { label: "분개장", parts: { a: { at: "x", rows } } } }, { ...answers, closingYear: 2026 }, "20270115"]] as const) {
      const html = renderClosing(buildClosing(c as unknown as Captures, a as never, day)!);
      expect(html).toContain("올해 감사 선물");
      expect(html).not.toContain("\u2060");
    }
  });
});

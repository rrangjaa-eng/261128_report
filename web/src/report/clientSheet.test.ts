import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import type { ClientRow, ReportModel } from "./model";
import { clientBody, renderClients } from "./clientSheet";

const row = (id: string, over: Partial<ClientRow> = {}): ClientRow => ({ id, key: `t:${id}`, client: `거래처${id}`, sales: 0, purchases: 0, ar: 0, arLate: 0, ap: 0, nextIn: null, outs: [], projects: [], avgDays: null, ...over });
const model = (clients: ClientRow[], over: Partial<ReportModel> = {}): ReportModel => ({ ...makeSample(), clients, incoming: { rows: [], of: {}, paid: {} }, overdue: [], judged: [], unplannedPayables: [], lastWeek: null, ...over });
const tr = (html: string, id: string) => html.match(new RegExp(`<tr[^>]* id="r-cl-${id}"[\\s\\S]*?</tr>`))![0];
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const ask = (target: string, state: "물어볼 것" | "끝남" = "물어볼 것", why = "자금계획에 지급이 없거나 모자랍니다.") => ({ topic: "미지급", target, name: "", rule: "short", state, why }) as const;

/** 늦은 입금 40원(자금계획에 없어 평균 회수일로 본 날). */
const late = (over: Partial<ClientRow> = {}) => model([row("a", { ar: 100, ...over })], { overdue: [{ id: "z", client: "가", amount: 40, dueDate: "2026-12-01", daysLate: 5 }], incoming: { rows: [], of: { z: { invoice: "2026-10-01", net: null, vat: null, projects: [], key: "t:a", guess: true } }, paid: {} } });

describe("거래처 표", () => {
  it("장부 잔액이 0이어도 자금계획에 오갈 것이 있거나 잔액이 마이너스면 「오갈 금액이 없는 곳」이 아니다", () => {
    const o = { date: "2026-12-31", amount: 5, projects: [] };
    const h = renderClients(model([row("a", { nextIn: { date: "2027-01-15", amount: 10 } }), row("b", { outs: [o] }), row("c", { ar: -3 }), row("d", { ap: -3 }), row("e", { ap: 4, ar: -3 })]));
    expect(["a", "b", "c", "d", "e"].map((x) => tr(h, x).match(/data-by-side="(\d)/)![1])).toEqual(["0", "1", "0", "1", "1"]);
    expect(["a", "b", "c", "d", "e"].every((x) => tr(h, x).includes('data-k="open"'))).toBe(true);
  });
  it("받을 금액이 있는 곳 · 낼 금액이 있는 곳 · 오갈 금액이 없는 곳으로 묶고, 처음에는 받거나 낼 것이 있는 곳만", () => {
    const h = renderClients(model([row("a", { ar: 100 }), row("b", { ap: 50 }), row("c", { sales: 7 }), row("d", { ar: 1, ap: 2 })]));
    const by = (id: string) => tr(h, id).match(/data-by-side="([^"]*)"/)![1];
    expect([by("a"), by("b"), by("c"), by("d")]).toEqual(["0|받을 금액이 있는 곳", "1|낼 금액이 있는 곳", "2|오갈 금액이 없는 곳", "0|받을 금액이 있는 곳"]);
    expect(h).toContain('data-def="open"');
    expect(tr(h, "c")).toContain('data-k=""');
    expect(text(h)).toContain("받을 거래처 2곳, 낼 거래처 1곳");
  });
  it("제목의 곳 수는 아래 묶음의 곳 수와 같다(잔액 0·마이너스로 묶음에 든 곳까지)", () => {
    const h = renderClients(model([row("a", { ar: 100 }), row("b", { ap: 50 }), row("c", { ap: -3 }), row("d", { outs: [{ date: "2026-12-31", amount: 5, projects: [] }] }), row("e", { nextIn: { date: "2027-01-15", amount: 1 } })]));
    const of = (g: string) => (h.match(new RegExp(`data-by-side="${g}\\|`, "g")) ?? []).length;
    expect([of("0"), of("1")]).toEqual([2, 3]);
    expect(text(h)).toContain("받을 거래처 2곳, 낼 거래처 3곳");
  });
  it("받거나 낼 것이 하나도 없으면 처음부터 모두", () => { expect(renderClients(model([row("c", { sales: 7 })]))).toContain('data-def="all"'); });
  it("다음에 오갈 날은 입금과 출금 가운데 먼저 오는 것", () => {
    const o = (date: string) => ({ date, amount: 5, projects: [] });
    const h = renderClients(model([row("a", { ar: 10, nextIn: { date: "2027-01-15", amount: 10 } }), row("b", { ap: 5, outs: [o("2026-12-31")] }), row("d", { ar: 1, ap: 5, nextIn: { date: "2027-01-15", amount: 1 }, outs: [o("2026-12-31")] })]));
    expect(text(tr(h, "a"))).toContain("1/15 입금 10원");
    expect(text(tr(h, "b"))).toContain("12/31 출금 5원");
    expect(text(tr(h, "d"))).toContain("12/31 출금 5원");
  });
  it("같은 날 낼 것이 여러 줄이면 그날 금액을 모두 더해 적는다(다른 날 것은 빼고)", () => {
    const o = (date: string, amount: number) => ({ date, amount, projects: [] });
    const h = renderClients(model([row("a", { ap: 100, outs: [o("2026-12-31", 5), o("2026-12-31", 7), o("2027-01-10", 88)] })]));
    expect(text(tr(h, "a"))).toContain("12/31 출금 12원");
  });
  it("자금계획에 없는 미지급은 판단(judged)이 물어볼 것일 때만 노란 줄, 확인함으로 내린 것은 노랑이 아니다", () => {
    const gap = (id: string) => ({ id, client: id, balance: 50, planned: 20, gap: 30 });
    const cs = [row("a", { ap: 50 }), row("b", { ap: 50 })];
    const h = renderClients(model(cs, { unplannedPayables: [gap("a"), gap("b")], judged: [ask("a"), ask("b", "끝남", "확인함으로 내렸습니다.")] }));
    expect(tr(h, "a")).toMatch(/class="[^"]*\bnd\b/);
    expect(text(tr(h, "a"))).toContain("미지급금 30원이 자금계획에 없습니다.");
    expect(tr(h, "b")).not.toMatch(/class="[^"]*\bnd\b/);
    expect(text(tr(h, "b"))).toContain("확인함으로 내렸습니다.");
    expect(text(h)).toContain("확인할 것 1가지");
  });
  it("약속한 날이 지난 입금은 금액과 함께 적는다", () => {
    const h = renderClients(late());
    expect(text(tr(h, "a"))).toContain("약속한 날이 지난 입금 40원");
    expect(tr(h, "a")).toContain('data-k="open late"');
  });
});

describe("거래처 한 줄의 내역", () => {
  it("장부 잔액이 마이너스면 자금계획 탓으로 말하지 않고 잔액을 확인하라고 한다", () => {
    const t = text(clientBody(model([row("a", { ap: -50 })]), "cl-a")!);
    expect(t).toContain("장부 잔액이 마이너스(−50원)입니다");
    expect(t).not.toContain("자금계획이 장부 잔액보다");
  });
  it("자금계획에 없이 예상한 날로 늦은 미수는 자금계획에 없다고 적는다", () => {
    const t = text(clientBody(late(), "cl-a")!);
    expect(t).toContain("자금계획에 없음(예상 12/01) 40");
    expect(t).toContain("합계 100");
  });
  it("받을 것은 입금 예정과 같은 줄이고, 장부 잔액에서 남는 몫은 날짜 없음으로 적어 합이 받을 금액과 같다", () => {
    const m = model([row("a", { ar: 100 })], { incoming: { rows: [{ id: "x", key: "t:a", client: "가", due: "2027-01-15", amount: 70, in4w: true }], of: { x: { invoice: "2026-11-20", net: null, vat: null, projects: [{ code: "P1", name: "행사" }], key: "t:a" } }, paid: {} } });
    const t = text(clientBody(m, "cl-a")!);
    expect(t).toContain("P1 행사 2027/01/15 70");
    expect(t).toContain("자금계획에 없음 30");
    expect(t).toContain("합계 100");
  });
  it("낼 것도 자금계획 출금과 계획에 없는 몫의 합이 낼 금액과 같다", () => {
    const t = text(clientBody(model([row("a", { ap: 50, outs: [{ date: "2026-12-31", amount: 20, projects: [] }] })]), "cl-a")!);
    expect(t).toContain("12/31 20");
    expect(t).toContain("자금계획에 없음 30");
    expect(t).toContain("합계 50");
  });
  it("자금계획이 장부 잔액보다 많으면 그만큼을 말한다", () => {
    expect(text(clientBody(model([row("a", { ap: 5, outs: [{ date: "2026-12-31", amount: 20, projects: [] }] })]), "cl-a")!)).toContain("자금계획이 장부 잔액보다 15원 많습니다");
  });
  it("올해 프로젝트마다 매출·매입, 프로젝트 없는 몫도 빠뜨리지 않는다", () => {
    const t = text(clientBody(model([row("a", { sales: 100, purchases: 30, projects: [{ code: "P1", name: "행사", sales: 60, purchases: 30 }, { code: "", name: "", sales: 40, purchases: 0 }] })]), "cl-a")!);
    expect(t).toContain("P1 행사 60 30");
    expect(t).toContain("프로젝트 없음 40");
  });
  it("모르는 줄이면 null(이미 그린 내역 그대로)", () => { expect(clientBody(model([]), "cl-z")).toBeNull(); });
});

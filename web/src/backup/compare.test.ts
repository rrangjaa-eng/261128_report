// 직접 정한 값 되돌리기: 지난 기록의 값과 지금 값을 나란히 보고 고른 것만 바꾼다(문제 분석 3-4, 2026-12-29).
import { describe, expect, it } from "vitest";
import { memoryBackend } from "../localstore";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { applyPicked, compareSaved, type CompareLook } from "./compare";
import type { SavedValues } from "./saved";
import { SAVED_AT_KEY, readSavedAt } from "./savedAt";

const LOOK: CompareLook = { fix: { payNo: () => undefined, project: () => undefined, code: () => undefined, trade: (k) => (k === "98000" ? "가은행" : undefined), plan: () => undefined }, edit: () => ["금요일 출금 · 가상무대 · 금액", "x", "y"], team: (id) => (id === "d1" ? "가팀" : undefined), closing: () => [] };
const NOW = new Date("2026-12-29T03:00:00.000Z"), T0 = "2026-12-20T00:00:00.000Z", T1 = "2026-12-28T00:00:00.000Z";
const then = (over: Partial<SavedValues>): SavedValues => ({ madeAt: T0, checkFixes: {}, settings: {}, reportEdits: {}, savedAt: {}, transferLog: [], ...over });

describe("지난 기록과 지금 값 견주기", () => {
  it("다른 칸만 지금 값과 그때 값으로 보이고, 지금 비어 있는 칸만 미리 골라 둔다. 그 뒤에 새로 넣은 것은 보이지 않는다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 999); await b.set("teamTargets", { 2026: { d1: 5, d2: 7 } });
    await b.set(FIXES_KEY, { trades: { 가상상사: { code: "9", name: "나중", at: "" }, 새것: { code: "8", name: "새것", at: "" } } });
    const rows = await compareSaved(b, then({ settings: { minCash: 100, teamTargets: { 2026: { d1: 3, d2: 7, "d1:rate": 20 } } }, checkFixes: { trades: { 가상상사: { code: "1", name: "처음", at: "" } } } }), LOOK);
    expect(rows.map((r) => [r.kind, r.name, r.now, r.then, r.blank])).toEqual([
      ["거래처 연결", "가상상사", "9 나중", "1 처음", false],
      ["최소 보유현금", "", "999원", "100원", false],
      ["팀 목표", "2026년 · 가팀", "5원", "3원", false],
      ["팀 목표", "2026년 · 가팀 목표 수익률", "", "20%", true]]);
  });
  it("값은 같고 고친 때만 다른 칸은 보이지 않는다", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { trades: { 가상상사: { code: "1", name: "처음", at: "b" } } });
    expect(await compareSaved(b, then({ checkFixes: { trades: { 가상상사: { code: "1", name: "처음", at: "a" } } } }), LOOK)).toEqual([]);
  });
  it("고른 칸만 그때 값으로 바꾸고 지금 시각을 적는다(다른 기기의 지금 값을 이기게)", async () => {
    const b = memoryBackend();
    await b.set("minCash", 999); await b.set("loanDue", { 1: "2027-01-01", 2: "2027-02-01" });
    await b.set(SAVED_AT_KEY, { "s:minCash": { at: T1 }, "s:loanDue/1": { at: T1 } });
    const v = then({ settings: { minCash: 100, loanDue: { 1: "2026-06-01", 2: "2026-07-01" } } });
    const rows = await compareSaved(b, v, LOOK);
    const r = await applyPicked(b, v, rows.filter((x) => x.path === "s:loanDue/1" || x.path === "s:minCash"), NOW);
    expect(r).not.toBe("moved");
    expect(await b.get("minCash")).toBe(100);
    expect(await b.get("loanDue")).toEqual({ 1: "2026-06-01", 2: "2027-02-01" });
    const at = readSavedAt(await b.get(SAVED_AT_KEY));
    expect([at["s:minCash"], at["s:loanDue/1"], at["s:loanDue/2"]]).toEqual([{ at: NOW.toISOString() }, { at: NOW.toISOString() }, undefined]);
  });
  it("줄을 하나씩 넣는 목록은 고른 줄만 되돌리고 나머지 줄은 둔다", async () => {
    const b = memoryBackend(), row = (id: string, amount: number) => ({ id, date: "2026-12-30", label: `줄${id}`, amount });
    await b.set("manualOut", [row("a", 1), row("n", 5)]);
    const v = then({ settings: { manualOut: [row("a", 9), row("g", 7)] } }), rows = await compareSaved(b, v, LOOK);
    expect(rows.map((r) => [r.path, r.blank])).toEqual([["s:manualOut/a", false], ["s:manualOut/g", true]]);
    await applyPicked(b, v, rows, NOW);
    expect(((await b.get("manualOut")) as { id: string; amount: number }[]).map((x) => [x.id, x.amount]).sort()).toEqual([["a", 9], ["g", 7], ["n", 5]]);
  });
  it("확인함·보관본처럼 하나씩 고를 일이 없는 기록은 한 줄로 묶어, 지금 없는 것만 채운다", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { seen: { k1: { at: "", sig: "지금" } } });
    const v = then({ checkFixes: { seen: { k1: { at: "", sig: "그때" }, k2: { at: "" }, k3: { at: "" } } } }), rows = await compareSaved(b, v, LOOK);
    expect(rows.map((r) => [r.kind, r.then, r.blank])).toEqual([["확인함(문제 없음)", "그때만 있던 2건", true]]);
    await applyPicked(b, v, rows, NOW);
    const seen = readFixes(await b.get(FIXES_KEY)).seen;
    expect([Object.keys(seen).sort(), seen.k1!.sig]).toEqual([["k1", "k2", "k3"], "지금"]);
  });
  it("결산 답은 이름과 해를 붙여 보이고 고른 해의 칸만 바꾼다", async () => {
    const b = memoryBackend();
    await b.set("closing-answers", { byYear: { 2025: { dv_big: "없음" }, 2026: { dv_big: "없음", hcOther: "3" } } });
    const v = then({ settings: { "closing-answers": { byYear: { 2025: { dv_big: "있음" }, 2026: { dv_big: "있음", hcOther: "3" } } } } });
    const rows = await compareSaved(b, v, LOOK);
    expect(rows.map((r) => [r.name.slice(0, 5), r.now, r.then])).toEqual([["2025년", "없음", "있음"], ["2026년", "없음", "있음"]]);
    await applyPicked(b, v, rows.slice(1), NOW);
    expect(await b.get("closing-answers")).toEqual({ byYear: { 2025: { dv_big: "없음" }, 2026: { dv_big: "있음", hcOther: "3" } } });
  });
  it("견주는 사이 다른 탭에서 바뀐 칸이 있으면 아무것도 바꾸지 않는다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 999); await b.set("loanDue", { 1: "2027-01-01" });
    const v = then({ settings: { minCash: 100, loanDue: { 1: "2026-06-01" } } }), rows = await compareSaved(b, v, LOOK);
    await b.set("minCash", 500);
    expect(await applyPicked(b, v, rows, NOW)).toBe("moved");
    expect([await b.get("minCash"), await b.get("loanDue")]).toEqual([500, { 1: "2027-01-01" }]);
  });
  it("차입금은 차입처 이름과 화면 말로 적는다", async () => {
    const b = memoryBackend(); await b.set("loanDue", { 98000: "20270401" }); await b.set("loanDueState", { 98000: "상환" });
    const rows = await compareSaved(b, then({ settings: { loanDue: { 98000: "20270501" }, loanDueState: { 98000: "예정" } } }), LOOK);
    expect(rows.map((r) => [r.kind, r.name, r.now, r.then])).toEqual([["차입금 만기일", "가은행", "2027-04-01", "2027-05-01"], ["차입금 연장 여부", "가은행", "만기 상환 예정", "연장 예정(미확정)"]]);
  });
  it("해를 나누기 전의 결산 답은 2026년 칸과 견준다: 같으면 안 보이고, 바꾸면 2026년 칸이 바뀐다", async () => {
    const b = memoryBackend(); await b.set("closing-answers", { region: "서울", byYear: { 2026: { cr_ceo: "840", cr_tax: "없음" } } });
    const v = then({ settings: { "closing-answers": { region: "서울", cr_ceo: "870", cr_tax: "없음" } } }), rows = await compareSaved(b, v, LOOK);
    expect(rows.map((r) => [r.path, r.blank])).toEqual([["s:closing-answers/byYear/2026/cr_ceo", false]]);
    expect(await applyPicked(b, v, rows, NOW)).not.toBe("moved");
    expect(await b.get("closing-answers")).toEqual({ region: "서울", byYear: { 2026: { cr_ceo: "870", cr_tax: "없음" } } });
  });
});

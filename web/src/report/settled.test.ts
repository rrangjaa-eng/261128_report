// 스스로 끝내기(판단 구조 3단계, 사용자 카드 2026-12-25): 두 규칙이 모델·첫 화면·결산에 같은 뜻으로 들어가고, 끝낸 것은 까닭과 함께 목록에 남으며, 언제든 다시 연다.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { memoryBackend } from "../localstore";
import { emptyFixes, fixCount, FIXES_KEY, readFixes, type CheckFixes } from "../calc/fixes";
import { REOPENED } from "../calc/judge";
import { gapRows, gapNote } from "../summary";
import { projectGapTodos } from "../today";
import { AUTO_DONE } from "./checkActs";
import { checkBody } from "./checkSheet";
import { chkRef } from "./format";
import { buildOwn } from "./fromCalc";
import { caps, j } from "./judge.test.data";
import { stampStored } from "./ownPage";
import { buildClosing } from "../closing/build";
import { mergeStamped } from "../../../server/value-sync.mjs";
import { renderOwn } from "./views";
import { renderProj } from "./projSheet";

type P = Record<string, { label: string; parts: Record<string, { at: string; rows: Record<string, unknown>[] }> }>;
/** 관리팀 승인까지 끝난 P1: 장부 원가 350(중복 없음)이 실행가 300보다 많다. */
const settledCaps = (o: { mgmt?: string; cost?: number; pays?: Record<string, unknown>[]; journal?: Record<string, unknown>[] } = {}): Captures => {
  const c = caps() as unknown as P, cost = o.cost ?? 350;
  c.wehago_journal!.parts.a!.rows = [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
    j("20261115", "3", "1", "45500", "외주용역비", cost, 0, "2", "B", "[W1][P1] 행사"), j("20261115", "3", "2", "25300", "미지급금", 0, cost, "2", "B"),
    ...(o.journal ?? []),
    j("20261130", "6", "1", "83100", "지급수수료", 1, 0), j("20261130", "6", "2", "10300", "보통예금", 0, 1)];
  Object.assign(c.intranet_projects!.parts.p!.rows[0]!, { 팀장: "승인완료", 관리팀: o.mgmt ?? "승인완료" });
  c.intranet_payments!.parts.p!.rows = o.pays ?? [];
  return c as unknown as Captures;
};
const build = (c: Captures, fixes: CheckFixes = emptyFixes(), o: object = {}) => buildOwn(c, "20261201", { minCash: null, fixes, ...o })!;
const verdict = (d: ReturnType<typeof build>) => d.model.judged!.find((x) => x.topic === "프로젝트 차이" && x.target === "P1")!;
const autoRows = (d: ReturnType<typeof build>) => d.model.checks.find((c) => c.title === AUTO_DONE)?.rows ?? [];
const seen = (x: CheckFixes["seen"][string]): CheckFixes => ({ ...emptyFixes(), seen: { "gap:P1": x } });
const closed = (sig: string): CheckFixes => ({ ...emptyFixes(), closed: { "gap:P1": { at: "x", sig } } });

describe("승인 끝·전표 단서 없는 프로젝트 차이", () => {
  it("끝내고, 차이 표에는 그대로 두며, 까닭과 함께 목록에 남긴다", () => {
    const d = build(settledCaps());
    expect(verdict(d)).toMatchObject({ rule: "settled", state: "끝남" });
    expect(d.model.profitGap!.rows[0]).toMatchObject({ code: "P1", diff: -50, v: { rule: "settled" } });
    expect(gapRows(d.model.profitGap)).toEqual([]);
    expect(gapNote(d.model.profitGap)).toMatch(/확인이 끝난 프로젝트<\/th><td class="n">1개<\/td><td>제외/);
    expect(projectGapTodos(d.model.profitGap)).toEqual([]);
    expect(autoRows(d)).toEqual([expect.objectContaining({ 종류: "프로젝트 차이", 대상: "[P1] 행사", 까닭: expect.stringContaining("관리팀 승인"), _reopen: "gap:P1" })]);
    expect(checkBody(d.model, chkRef(AUTO_DONE))).toContain(`data-seen="gap:P1" data-sig="${REOPENED}"`);
  });
  it("승인 전이거나, 전표 단서가 있거나, 금액을 못 읽은 요청이 있으면 끝내지 않는다", () => {
    expect(verdict(build(settledCaps({ mgmt: "미승인" }))).rule).toBe("differs");
    const dup = [1, 2].flatMap((n) => [j("20261116", `9${n}`, "1", "45500", "외주용역비", 40, 0, "2", "B", "[W1][P1] 행사"), j("20261116", `9${n}`, "2", "25300", "미지급금", 0, 40, "2", "B")]);
    expect(verdict(build(settledCaps({ journal: dup }))).rule).toBe("differs");
    const unread = [{ 번호: "1", 파트너: "Z", 금액: "협의", 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "9", 사장님승인: "미승인" }];
    expect(verdict(build(settledCaps({ pays: unread }))).rule).toBe("differs");
  });
  it("표에서 뺀 것(고치면 없어질 까닭이 없음)도 모델이 준 차이를 전체 표에 그대로 쓰고, 비교하지 않은 것은 화면이 따로 세지 않는다(2026-12-26)", () => {
    const cell = (d: ReturnType<typeof build>) => renderProj(d.model, d.model).split('id="r-proj-P1"')[1]!.match(/data-l="이익 차이">([^<]*)</)![1];
    const out = build(settledCaps({ cost: 280 }));
    expect(out.model.profitGap!.rows).toEqual([]);
    expect(out.model.profitGap!.excluded.rows).toEqual([{ id: "P1", iProfit: 200, diff: 20 }]);
    expect(cell(out)).toBe("+20");
    const c = settledCaps() as unknown as P;   // 장부 전표가 하나도 없는 승인 끝 프로젝트
    c.wehago_journal!.parts.a!.rows = c.wehago_journal!.parts.a!.rows.filter((r) => !JSON.stringify(r).includes("[P1]"));
    const none = build(c as unknown as Captures);
    expect(none.model.profitGap!.excluded.rows).toEqual([]);
    expect(cell(none)).toBe("—");
  });
  it("자료가 오래돼 보류면 끝내지도 기록하지도 않고, 지난 보고도 그대로 전부 보인다", () => {
    const held = buildOwn(settledCaps(), "20261220", { minCash: null, fixes: emptyFixes() })!;
    expect(verdict(held).state).toBe("판단 못 함");
    expect(held.settledNow).toEqual({}); expect(autoRows(held)).toEqual([]);
    const past = build(settledCaps(), emptyFixes(), { until: "20261120" });
    expect(gapRows(past.model.profitGap)).toHaveLength(1);
    expect(past.settledNow).toEqual({});
  });
  it("끝낸 금액을 기록해 두고, 뒤에 금액이 바뀌면 까닭과 함께 다시 묻는다", async () => {
    const d = build(settledCaps());
    expect(d.settledNow).toEqual({ "gap:P1": "500|300|500|350" });
    const b = memoryBackend(), f = await stampStored(b, emptyFixes(), {}, d.settledNow);
    expect(f.closed["gap:P1"]).toMatchObject({ sig: "500|300|500|350" }); expect(f.seen).toEqual({});   // 본인 결정(seen)과 다른 칸: 기기끼리 합칠 때도 본인 것을 덮지 않는다
    expect(readFixes(await b.get(FIXES_KEY)).closed["gap:P1"]!.sig).toBe("500|300|500|350");
    expect(build(settledCaps(), f).settledNow).toEqual({});
    expect(await stampStored(b, f, {}, { "gap:P1": "9|9|9|9" })).toBe(f);   // 이미 적은 것은 고치지 않는다
    const next = build(settledCaps({ cost: 360 }), f), todo = projectGapTodos(next.model.profitGap)[0]!;
    expect(verdict(next).rule).toBe("changed");
    expect(todo.sub).toContain("바뀌었습니다");
    expect(todo.acts).toContainEqual({ label: "확인함", own: { act: "seen", key: "gap:P1", sig: "500|300|500|360" } });
  });
  it("시스템이 끝낸 기록은 「직접 정한 것」으로 세지 않고, 본인이 다시 연 것은 「다시 엶」으로 되돌릴 수 있다", () => {
    const auto = closed("500|300|500|350");
    expect(fixCount(auto)).toBe(0);
    expect(build(settledCaps(), auto).model.checks.some((c) => c.title === "직접 정한 것")).toBe(false);
    const d = build(settledCaps(), seen({ at: "x", sig: REOPENED }));
    expect(verdict(d)).toMatchObject({ rule: "reopened", state: "물어볼 것" });
    expect(gapRows(d.model.profitGap)).toHaveLength(1);
    expect(d.model.checks.find((c) => c.title === "직접 정한 것")!.rows![0]).toMatchObject({ 대상: "프로젝트 차이 P1", 상태: "다시 엶", _undo: "seen|gap:P1" });
    expect(d.settledNow).toEqual({});
  });
});

describe("끝낸 기록과 본인 결정", () => {
  it("다른 기기의 끝냄 기록이 더 늦어도 「다시 엶」이 남는다", () => {
    const a = { checkFixes: { ...emptyFixes(), seen: { "gap:P1": { at: "2026-12-01T01:00:00Z", sig: REOPENED } } }, savedAt: { "f:seen/gap:P1": { at: "2026-12-01T01:00:00Z" } } };
    const b = { checkFixes: closed("500|300|500|350"), savedAt: { "f:closed/gap:P1": { at: "2026-12-01T02:00:00Z" } } };
    for (const m of [mergeStamped(a, b), mergeStamped(b, a)]) {
      const f = readFixes(m.checkFixes);
      expect(verdict(build(settledCaps(), f)).rule).toBe("reopened");
      expect(f.closed["gap:P1"]).toBeTruthy();
    }
  });
  it("1월에 여는 12월 월간 확인표도 지금 판정으로 센다", () => {
    const c = settledCaps() as unknown as P;
    const old = c.wehago_journal!; c.wehago_journal_prev = { ...old, label: "작년 분개장" };
    c.wehago_journal = { label: "분개장", parts: { a: { at: "2027-01-05T00:00:00Z", rows: [j("20270105", "1", "1", "83100", "지급수수료", 1, 0), j("20270105", "1", "2", "10300", "보통예금", 0, 1)] } } };
    for (const k of Object.keys(c)) for (const p of Object.values(c[k]!.parts)) p.at = "2027-01-05T00:00:00Z";
    c.wehago_journal_prev!.parts = { a: { ...c.wehago_journal_prev!.parts.a!, at: "2027-01-05T00:00:00Z" } };
    const d = buildOwn(c as unknown as Captures, "20270106", { minCash: null, fixes: emptyFixes(), focus: "month" })!;
    expect(d.model.monthSales.month).toBe("2026-12");
    expect(verdict(d).rule).toBe("settled");
    expect(gapRows(d.model.profitGap)).toEqual([]);
  });
});

describe("거래처 저절로 잇기가 계산에 쓰인다", () => {
  const p = (no: string, amt: string, who = "새봄") => ({ 번호: no, 파트너: who, 금액: amt, 지급요청일: "2026.12.04", 등록일: `2026-11-2${no} 10:00:00`, 행사명: "[P1] 행사", pro_num: "77", quo_num: no, 사장님승인: "수락완료" });
  const book = (code2 = "2") => [j("20261116", "7", "1", "45500", "외주용역비", 80, 0, code2, "B", "[W1][P1] 행사"), j("20261116", "7", "2", "25300", "미지급금", 0, 80, code2, "B")];
  const data = (code2?: string) => settledCaps({ journal: book(code2), pays: [p("1", "350"), p("2", "80")] });
  it("근거 2건이 한 거래처면 잇고, 점검은 「찾음」으로, 목록에는 근거 건수와 다르게 연결할 단추를 남긴다", () => {
    const d = build(data());
    expect(d.model.checks.find((c) => c.title.startsWith("지급 요청 거래처 코드"))!.status).toBe("ok");
    expect(autoRows(d)).toContainEqual(expect.objectContaining({ 종류: "거래처 연결", 대상: "새봄", 까닭: expect.stringContaining("2건"), _fix: "trades|새봄" }));
    expect(d.fixOptions.subjects["trades|새봄"]).toBeTruthy();
    expect(d.model.checks.some((c) => c.title === "직접 정한 것")).toBe(false);
  });
  it("근거가 갈리면 잇지 않고 묻는다", () => {
    const d = build(data("3"));
    expect(autoRows(d).filter((r) => r.종류 === "거래처 연결")).toEqual([]);
    expect(d.model.checks.find((c) => c.title.startsWith("지급 요청 거래처 코드"))!.status).toBe("unknown");
  });
  it("본인이 이은 것이 먼저다", () => {
    const d = build(data(), { ...emptyFixes(), trades: { 새봄: { code: "3", name: "C", at: "x" } } });
    expect(autoRows(d).filter((r) => r.종류 === "거래처 연결")).toEqual([]);
  });
  it("지난 보고에서도 이은 것은 목록에 남긴다", () => {
    const d = build(data(), emptyFixes(), { until: "20261129" });
    expect(autoRows(d).map((r) => r.대상)).toEqual(["새봄"]);
  });
  it("이은 거래처로 요청과 장부를 맞춘다: 본인 확인표와 결산이 본인이 이은 것과 같은 답을 낸다", () => {
    // 금액이 같고 거래처가 다른 승인 전 요청 두 건(3·4)에 원가 줄은 하나: 3의 거래처를 알아야 3은 장부에 있고 4가 앞으로 나갈 금액이 된다(결산은 10만원 이하 남은 원가를 세지 않으므로 큰 금액).
    const c = settledCaps({ mgmt: "미승인", journal: [...book(), j("20261117", "8", "1", "45500", "외주용역비", 600000, 0, "2", "B", "[W1][P1] 행사"), j("20261117", "8", "2", "25300", "미지급금", 0, 600000, "2", "B")],
      pays: [p("1", "350"), p("2", "80"), { ...p("3", "600000"), 사장님승인: "미승인" }, { ...p("4", "600000"), 파트너: "처음 보는 곳", 사장님승인: "미승인" }] });
    const fix = (more: CheckFixes["trades"]) => ({ ...emptyFixes(), trades: { "처음 보는 곳": { code: "5", name: "Z", at: "x" }, ...more } });
    const auto = fix({}), mine = fix({ 새봄: { code: "2", name: "B", at: "x" } }), off = fix({ 새봄: { code: "999", name: "없음", at: "x" } });
    const own = (f: CheckFixes) => { const m = build(c, f).model; return JSON.stringify([m.unplannedRequests, m.requests, m.judged!.filter((x) => x.topic.includes("요청"))]); };
    const close = (f: CheckFixes) => JSON.stringify(buildClosing(c, { remainCost: "요청" } as never, "20261201", { fixes: f })!.remain);
    expect(own(auto)).toBe(own(mine)); expect(own(off)).not.toBe(own(mine));
    expect(close(auto)).toBe(close(mine)); expect(close(off)).not.toBe(close(mine));
  });
});

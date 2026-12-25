// 스스로 끝내기(판단 구조 3단계, 사용자 카드 2026-12-25): 두 규칙이 모델·첫 화면·결산에 같은 뜻으로 들어가고, 끝낸 것은 까닭과 함께 목록에 남으며, 언제든 다시 연다.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { memoryBackend } from "../localstore";
import { emptyFixes, fixCount, FIXES_KEY, readFixes, type CheckFixes } from "../calc/fixes";
import { REOPENED } from "../calc/profitgap";
import { gapRows, gapNote } from "../summary";
import { projectGapTodos } from "../today";
import { AUTO_DONE } from "./checkActs";
import { buildOwn } from "./fromCalc";
import { caps, j } from "./judge.test.data";
import { stampStored } from "./ownPage";
import { renderOwn } from "./views";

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

describe("승인 끝·전표 단서 없는 프로젝트 차이", () => {
  it("끝내고, 차이 표에는 그대로 두며, 까닭과 함께 목록에 남긴다", () => {
    const d = build(settledCaps());
    expect(verdict(d)).toMatchObject({ rule: "settled", state: "끝남" });
    expect(d.model.profitGap!.rows[0]).toMatchObject({ code: "P1", diff: -50, v: { rule: "settled" } });
    expect(gapRows(d.model.profitGap)).toEqual([]);
    expect(gapNote(d.model.profitGap)).toContain("확인이 끝난 1개 제외");
    expect(projectGapTodos(d.model.profitGap)).toEqual([]);
    expect(autoRows(d)).toEqual([expect.objectContaining({ 종류: "프로젝트 차이", 대상: "[P1] 행사", 까닭: expect.stringContaining("관리팀 승인"), _reopen: "gap:P1" })]);
    expect(renderOwn(d.model, { added: new Set() }, "check")).toContain(`data-seen="gap:P1" data-sig="${REOPENED}"`);
  });
  it("승인 전이거나, 전표 단서가 있거나, 금액을 못 읽은 요청이 있으면 끝내지 않는다", () => {
    expect(verdict(build(settledCaps({ mgmt: "미승인" }))).rule).toBe("differs");
    const dup = [1, 2].flatMap((n) => [j("20261116", `9${n}`, "1", "45500", "외주용역비", 40, 0, "2", "B", "[W1][P1] 행사"), j("20261116", `9${n}`, "2", "25300", "미지급금", 0, 40, "2", "B")]);
    expect(verdict(build(settledCaps({ journal: dup }))).rule).toBe("differs");
    const unread = [{ 번호: "1", 파트너: "Z", 금액: "협의", 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "9", 사장님승인: "미승인" }];
    expect(verdict(build(settledCaps({ pays: unread }))).rule).toBe("differs");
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
    expect(f.seen["gap:P1"]).toMatchObject({ sig: "500|300|500|350", by: "auto" });
    expect(readFixes(await b.get(FIXES_KEY)).seen["gap:P1"]!.by).toBe("auto");
    expect(build(settledCaps(), f).settledNow).toEqual({});
    expect(await stampStored(b, f, {}, { "gap:P1": "9|9|9|9" })).toBe(f);   // 이미 적은 것은 고치지 않는다
    const next = build(settledCaps({ cost: 360 }), f), todo = projectGapTodos(next.model.profitGap)[0]!;
    expect(verdict(next).rule).toBe("changed");
    expect(todo.sub).toContain("바뀌었습니다");
    expect(todo.acts).toContainEqual({ label: "확인함", own: { act: "seen", key: "gap:P1", sig: "500|300|500|360" } });
  });
  it("시스템이 끝낸 기록은 「직접 정한 것」으로 세지 않고, 본인이 다시 연 것은 「다시 엶」으로 되돌릴 수 있다", () => {
    const auto = seen({ at: "x", sig: "500|300|500|350", by: "auto" });
    expect(fixCount(auto)).toBe(0);
    expect(build(settledCaps(), auto).model.checks.some((c) => c.title === "직접 정한 것")).toBe(false);
    const d = build(settledCaps(), seen({ at: "x", sig: REOPENED }));
    expect(verdict(d)).toMatchObject({ rule: "reopened", state: "물어볼 것" });
    expect(gapRows(d.model.profitGap)).toHaveLength(1);
    expect(d.model.checks.find((c) => c.title === "직접 정한 것")!.rows![0]).toMatchObject({ 대상: "프로젝트 차이 P1", 상태: "다시 엶", _undo: "seen|gap:P1" });
    expect(d.settledNow).toEqual({});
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
});

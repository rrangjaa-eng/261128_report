// 자금계획 등록(사용자 카드 2026-12-28 「등록한 건 모두 세기」): 새로 등록한 줄과 예정일을 바꾼 줄을 자료를 받아 처음 확인한 날로 센다. 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import type { PlanLog, PlanLogLine } from "../calc/planchanges";
import { isoAddDays } from "../calc/util";
import { batchOf, KIND_TYPE, matched } from "./batch";
import { askHtml, askRows } from "./dayPart";
import { addDraft, attachDraft, draftsOf } from "./drafts";
import { DUTY_OF, guessRole } from "./duty";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { planEntries } from "./planentry";
import { rolePage } from "./rolepage";
import { mergeWorklog } from "./store";
import { guessType } from "./worktype";

const D = "2027-01-05", T = "2027-01-06", NOW = "2027-01-06T01:00:00.000Z";
const S0 = "2027-01-04T00:00:00.000Z", S1 = "2027-01-04T16:00:00.000Z", S2 = "2027-01-06T00:30:00.000Z";   // 서울 1/4 · 1/5 새벽 · 1/6
const line = (h: PlanLogLine["h"], io = "지급"): PlanLogLine => ({ t: "1", tn: "가상상사", f: "1", io, h });
const log = (lines: Record<string, PlanLogLine>, months: Record<string, string> | undefined = { "202701": S0, "202702": S0 }): PlanLog => ({ version: 1, from: S0, at: S2, last: "", lines, ...(months ? { months } : {}) });
const base = log({ old: line([[S0, "20270110", 100]]), a: line([[S1, "20270112", 200]]), b: line([[S1, "20270201", 300]], "입금"), moved: line([[S0, "20270110", 100], [S1, "20270120", 100]]) });
const drafts = (w: Worklog, l: PlanLog | null = base) => draftsOf(w, null, null, T, null, l && planEntries(l)).filter((d) => d.kind === "자금계획 등록");

describe("센 것과 날", () => {
  it("새로 나타난 줄과 예정일이 바뀐 줄을 받은 날(서울)로 센다. 처음 받은 날에 있던 줄은 언제 등록했는지 몰라 세지 않는다", () => {
    expect(planEntries(base).map((x) => [x.key, x.day, x.was ?? null, x.due])).toEqual([[`a|${S1}`, D, null, "20270112"], [`b|${S1}`, D, null, "20270201"], [`moved|${S1}`, D, "20270110", "20270120"]]);
  });
  it("금액만 바뀌었거나 없어졌다가 같은 예정일로 다시 나온 줄은 세지 않는다", () => {
    expect(planEntries(log({ x: line([[S0, "20270110", 100], [S1, "20270110", 900], [S2, "20270110", 900]]) }))).toEqual([]);
  });
  it("그 달 자금계획을 처음 받은 수집에 있던 줄은 새 등록이 아니다. 그 뒤에 나타난 줄만 센다", () => {
    const l = { p: line([[S1, "20270401", 1]]), q: line([[S2, "20270402", 1]]) };
    expect(planEntries(log(l, { "202704": S1 })).map((x) => x.key)).toEqual([`q|${S2}`]);
    expect(planEntries(log(l, {}))).toEqual([]);                     // 아직 다 받지 못한 달
    const { months: _m, ...before } = log(l);                        // 달을 적기 전의 기록: 그 달 줄이 처음 나온 때로 본다
    expect(planEntries(before).map((x) => x.key)).toEqual([`q|${S2}`]);
  });
});

describe("확인할 줄", () => {
  it("날마다 한 줄. 예정일을 바꾼 건이 있으면 나눠 적고, 펼치면 거래처·예정일·금액", () => {
    const [d, ...more] = drafts(emptyWorklog());
    expect(more).toEqual([]);
    expect(d).toMatchObject({ date: D, n: 3, area: "자금·지급", text: "자금계획 등록 3건(새 등록 2 · 예정일 변경 1)" });
    expect(drafts(emptyWorklog(), log({ a: base.lines.a! }))[0]!.text).toBe("자금계획 등록 1건");
    const html = askHtml(askRows(emptyWorklog(), [d!], []), null);
    for (const x of ["자금계획 3건 보기", "가상상사", "예정일 변경", "01/10", "01/20"]) expect(html).toContain(x);
    expect(drafts(emptyWorklog(), null)).toEqual([]);
  });
  it("넣은 줄은 다시 안 올라오고, 같은 날 뒤에 늘어난 것만 추가로 올라온다", () => {
    const wl = addDraft(emptyWorklog(), drafts(emptyWorklog())[0]!, NOW);
    expect(drafts(wl)).toEqual([]);
    const grown = log({ ...base.lines, "0": line([[S1, "20270111", 50]]) });
    expect(drafts(wl, grown)).toMatchObject([{ n: 1, keys: [`0|${S1}`], text: "자금계획 등록 1건 추가" }]);
  });
});

describe("업무 보고", () => {
  const page = (w: Worklog, from = D, to = D) => rolePage(w, from, to, { today: T });
  it("넣은 것만 센다: 넣기 전에는 보고에 없고, 넣으면 그 건수만큼 자금 업무로 센다", () => {
    expect(page(emptyWorklog()).done).toEqual([]);
    const wl = addDraft(emptyWorklog(), drafts(emptyWorklog())[0]!, NOW), e = wl.entries[0]!;
    expect(KIND_TYPE["자금계획 등록"]).toBe("자금계획·대표 보고");
    expect(guessType(e, wl).type).toBe("자금계획·대표 보고");
    expect(DUTY_OF[KIND_TYPE["자금계획 등록"]]).toBe("자금");
    expect(guessRole(e, wl).role).toBe("직접 처리");
    expect(page(wl).done).toMatchObject([{ duty: "자금", type: "자금계획·대표 보고" }]);
    expect(page(wl).done[0]!.how).toContain("자금계획 3건 등록");
    expect(batchOf("자금계획 등록", undefined, wl.entries, D, D, () => false).left.size).toBe(0);
  });
  it("직접 쓴 일지에 붙이면 그 일지가 건수를 가진다", () => {
    const e: Entry = { id: "e1", kind: "정기", date: D, area: "자금·지급", text: "자금계획 정리", qty: [], createdAt: NOW, updatedAt: NOW };
    const w0 = { ...emptyWorklog(), entries: [e] }, d = drafts(w0)[0]!;
    expect(d.same.map((x) => x.id)).toEqual(["e1"]);
    const w = attachDraft(w0, d, "e1", NOW);
    expect(drafts(w)).toEqual([]);
    expect(page(w).duties.reduce((n, x) => n + x.acts, 0)).toBe(3);
  });
  const acts = (w: Worklog, from = D, to = D) => page(w, from, to).duties.reduce((n, x) => n + x.acts, 0);
  it("넣은 일지의 날짜를 고치면 고친 날 보고에서 그 건수 그대로 센다", () => {
    const wl = addDraft(emptyWorklog(), drafts(emptyWorklog())[0]!, NOW), next = isoAddDays(D, 1);
    const moved = { ...wl, entries: wl.entries.map((e) => ({ ...e, date: next })) };
    expect(acts(moved)).toBe(0);
    expect(acts(moved, next, next)).toBe(3);
    expect(page(moved, next, next).done[0]!.how).toContain("자금계획 3건 등록");
    expect(acts(moved, D, next)).toBe(3);
  });
  it("두 기기에서 같은 등록을 따로 넣고 붙였어도 한 번만 센다", () => {
    const e: Entry = { id: "e1", kind: "정기", date: D, area: "자금·지급", text: "자금계획 정리", qty: [], createdAt: NOW, updatedAt: NOW };
    const w0 = { ...emptyWorklog(), entries: [e] }, d = drafts(w0)[0]!;
    const both = mergeWorklog(addDraft(w0, d, NOW), attachDraft(w0, d, "e1", "2099-01-01T00:00:00.000Z"));
    expect(both.entries).toHaveLength(2);
    const b = batchOf("자금계획 등록", undefined, both.entries, D, D, () => false);
    expect(both.entries.reduce((n, x) => n + matched(b, x.id), 0)).toBe(3);
  });
});

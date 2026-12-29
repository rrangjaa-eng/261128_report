import { describe, expect, it } from "vitest";
import { emptyWorklog, evDismissed, redoEvent, setEvOff, undoEvent, type Worklog } from "./model";
import { addEvents, candidates, transferEvent } from "./events";
import { mergeWorklog } from "./store";
import { dayFlow } from "./flow";

const T = "2099-01-05T01:00:00Z";
const tr = transferEvent({ madeAt: T, payDate: "20990106", file: "x", items: [{ sig: "a", amount: 100 }] });

describe("「안 씀」 하나로(사용자 2026-12-08 「안 씀을 누르면 하루 흐름과 주간, 월간에서도 다 빠지는 거」·「다음 날에는 한 일 목록에 추가할지 보이게」)", () => {
  it("안 씀: 후보에는 그대로 남고(사용자 「후보에서도 숨기지 말고」) 하루 기록에서 빠진다", () => {
    const wl = setEvOff(addEvents(emptyWorklog(), [tr], T), [tr.id], true, T);
    expect(candidates(wl, "2099-01-05", 30).map((e) => e.id)).toEqual([tr.id]);
    expect(dayFlow(wl, null, "2099-01-05").some((x) => x.ev === tr.id)).toBe(false);
    expect(evDismissed(wl, tr.id)).toBe(true);
    expect(evDismissed(setEvOff(wl, [tr.id], false, "2099-01-05T02:00:00Z"), tr.id)).toBe(false);   // 다시 셈
  });
  it("예전에 뺀 것(dismissed)도 후보에 다시 뜬다(보고에서는 빠진 채)", () => {
    const wl = { ...addEvents(emptyWorklog(), [tr], T), dismissed: [tr.id] };
    expect(candidates(wl, "2099-01-05", 30).map((e) => e.id)).toEqual([tr.id]);
    expect(evDismissed(wl, tr.id)).toBe(true);
  });
  it("12/4까지 안 씀으로 뺀 줄은 목록에서 숨김, 안 쓴 줄과 그 뒤 안 씀은 남음(사용자 2026-12-09)", () => {
    const old = transferEvent({ madeAt: "2026-12-04T02:00:00Z", payDate: "20261204", file: "o", items: [{ sig: "o", amount: 1 }] });
    const keep = transferEvent({ madeAt: "2026-12-03T02:00:00Z", payDate: "20261203", file: "k", items: [{ sig: "k", amount: 1 }] });
    const after = transferEvent({ madeAt: "2026-12-05T02:00:00Z", payDate: "20261205", file: "n", items: [{ sig: "n", amount: 1 }] });
    const wl = setEvOff({ ...addEvents(emptyWorklog(), [old, keep, after], T), dismissed: [old.id] }, [after.id], true, T);
    expect(candidates(wl, "2026-12-09", 30).map((e) => e.id).sort()).toEqual([after.id, keep.id].sort());
  });
  it("합칠 때 나중 누른 것이 이긴다", () => {
    const base = addEvents(emptyWorklog(), [tr], T);
    const off = setEvOff(base, [tr.id], true, "2099-01-05T02:00:00Z"), on = setEvOff(base, [tr.id], false, "2099-01-05T03:00:00Z");
    expect(evDismissed(mergeWorklog(on, off), tr.id)).toBe(false);
  });
});

describe("업무 보고 처리량", () => {
  it("안 씀은 처리량에서 빠지고, 되살린 안 씀도 다시 들어간다", async () => {
    const { aggregate } = await import("./aggregate");
    const base = addEvents(emptyWorklog(), [tr], T);
    const site = (w: Worklog) => aggregate(w, "week", "2099-01-01", "2099-01-07").qty.reduce((a, q) => a + (q.site ?? 0), 0);
    expect(site(setEvOff(base, [tr.id], true, T))).toBe(0);   // 안 씀이면 보고에서 빠짐
    expect(site({ ...base, dismissed: [tr.id] })).toBe(0);
    expect(site(setEvOff({ ...base, dismissed: [tr.id] }, [tr.id], false, T))).toBeGreaterThan(0);
  });
});

describe("제출 확정 되돌리기와 다시 확정(2026-12-29)", () => {
  const wl = addEvents(emptyWorklog(), [tr], T), later = "2099-01-05T02:00:00Z";
  it("되돌리면 빠지고, 다시 확정하면(다른 PC·새로고침 뒤에도) 다시 센다", () => {
    const off = undoEvent(wl, tr.id, T), saved = JSON.parse(JSON.stringify(off)) as Worklog;
    expect(evDismissed(off, tr.id)).toBe(true);
    expect(evDismissed(redoEvent(saved, tr.id, later), tr.id)).toBe(false);
  });
  it("본인이 「안 씀」으로 뺀 것은 되돌리고 다시 확정해도 빠진 채로 둔다", () => {
    const mine = setEvOff(wl, [tr.id], true, T);
    expect(evDismissed(redoEvent(undoEvent(mine, tr.id, later), tr.id, later), tr.id)).toBe(true);
  });
});

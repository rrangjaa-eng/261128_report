// 코덱스 검토 라 묶음(2026-12-16): 업무일지 사이트 기록·반복 업무. 여러 해(2027·2030)로 돌린다.
import { describe, expect, it } from "vitest";
import { emptyWorklog, setEvOff, type Worklog } from "./model";
import { deadlineRows, entryFromEvent, transferEvent } from "./events";
import { aggregate } from "./aggregate";
import { syncRoutineTodos } from "./measures";

describe.each([2027, 2030])("업무일지 사이트 기록(%i년)", (y) => {
  const ev = transferEvent({ madeAt: `${y}-03-02T01:00:00Z`, payDate: `${y}0306`, file: "a.txt", items: [{ sig: "a", amount: 300 }, { sig: "b", amount: 600 }] });
  it("M05: 이체 기록을 일지로 옮겨도 지급 금액이 집계에 남는다", () => {
    const wl0: Worklog = { ...emptyWorklog(), events: [ev] };
    const before = aggregate(wl0, "month", `${y}-03-01`, `${y}-03-31`).qty.find((q) => q.item === "지급 금액")?.amount;
    const wl1: Worklog = { ...wl0, entries: [entryFromEvent(ev, "e1", `${y}-03-02T02:00:00Z`)] };
    const after = aggregate(wl1, "month", `${y}-03-01`, `${y}-03-31`).qty;
    expect(before).toBe(900);
    expect(after.find((q) => q.item === "지급 금액")?.amount).toBe(900);
    expect(after.find((q) => q.item === "지급")?.amount).toBe(2);
  });
  it("M06: 「안 씀」 기록은 기한 준수에서 빼고 다음 기록을 본다", () => {
    const late = transferEvent({ madeAt: `${y}-03-09T01:00:00Z`, payDate: `${y}0306`, file: "b.txt", items: [{ sig: "a", amount: 1 }] });
    const wl = setEvOff({ ...emptyWorklog(), events: [ev, late] }, [ev.id], true, `${y}-03-09T02:00:00Z`);
    const rows = deadlineRows(wl, `${y}-03-01`, `${y}-03-31`);
    expect(rows.map((r) => [r.date, r.onTime])).toEqual([[`${y}-03-09`, false]]);
  });
});

describe.each([2027, 2030])("반복 업무 기한 바꾸기(%i년)", (y) => {
  let n = 0;
  const mk = () => `t${++n}`;
  it("M14: 기한을 바꿔도 이미 올라온 회차가 있는 달은 다시 만들지 않는다", () => {
    const t0 = `${y}-11-01T00:00:00Z`;
    let wl: Worklog = { ...emptyWorklog(), routines: [{ id: "r1", title: "월 정산", area: "자금·지급", every: "month", day: 10, createdAt: t0, updatedAt: t0 }] };
    wl = syncRoutineTodos(wl, `${y}-12-16`, t0, mk);
    expect(wl.todos.map((x) => x.due)).toEqual([`${y}-11-10`, `${y}-12-10`]);
    wl = { ...wl, routines: wl.routines!.map((r) => ({ ...r, day: 15 })) };
    wl = syncRoutineTodos(wl, `${y + 1}-01-20`, t0, mk);
    expect(wl.todos.map((x) => x.due)).toEqual([`${y}-11-10`, `${y}-12-10`, `${y + 1}-01-15`]);
  });
  it("M14: 만든 날은 서울 날짜로 본다(서울 아침 9시 전에 만든 틀)", () => {
    const t0 = `${y}-03-14T20:00:00Z`;   // 서울 3월 15일 05시
    const wl = syncRoutineTodos({ ...emptyWorklog(), routines: [{ id: "r2", title: "월 정산", area: "자금·지급", every: "month", day: 14, createdAt: t0, updatedAt: t0 }] }, `${y}-04-20`, t0, mk);
    expect(wl.todos.map((x) => x.due)).toEqual([`${y}-04-14`]);   // 서울로 3월 15일에 만들었으므로 3월 14일 회차는 없다
  });
});

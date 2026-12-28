import { describe, expect, it } from "vitest";
import { copyReport, newReport, pickYear, regenerate, yearWorks } from "./draft";
import { emptyWorklog, type Entry, type Report, type Worklog } from "./model";
import { yearPicksHtml } from "./uiParts";

const t = "2099-01-05T00:00:00.000Z";
const E = (id: string, date: string, result = ""): Entry => ({ id, kind: "개선", date, area: "자금·지급", text: `업무 ${id}`, qty: [], fromEvent: null, createdAt: t, updatedAt: t, ...(result ? { detail: { result, resultDate: date } } : {}) }) as unknown as Entry;
const wl0: Worklog = { ...emptyWorklog(), entries: [E("a", "2099-01-05", "끝"), E("b", "2099-02-05"), E("c", "2099-03-05")] };
const year = (wl = wl0) => newReport(wl, "year", "2099-06-01", "y", t);
const rows = (r: Report) => r.items.filter((x) => x.sec === "2").map((x) => x.key);
const run = (r: Report, wl: Worklog, how: Parameters<typeof pickYear>[2]) => regenerate(pickYear(r, wl, how), wl, t).report;

describe("연간 보고에 실을 업무 고르기(사용자 2026-12-27 「전체 선택 체크는 없는거야?」)", () => {
  it("전체 선택은 모든 업무를 싣고, 그 뒤에 적은 업무도 싣는다", () => {
    const r = run(year(), wl0, "all");
    expect(rows(r).sort()).toEqual(["s:e:a", "s:e:b", "s:e:c"]);
    const later = { ...wl0, entries: [...wl0.entries, E("d", "2099-04-05")] };
    expect(rows(regenerate(r, later, t).report)).toContain("s:e:d");
    expect(rows(copyReport({ ...r }, { ...later, reports: [r] }, "y2", t))).toContain("s:e:d");
  });
  it("전체 선택은 차례까지 굳히지 않는다: 고르는 기준이나 일지가 바뀌면 시스템 차례도 새로 정한다. 직접 고른 업무는 앞에 남는다", () => {
    const all = run(year(), wl0, "all"), fix = { ...E("d", "2099-04-05", "끝"), text: "급여대장 오류를 바로잡음" }, wl = { ...wl0, entries: [...wl0.entries, fix] };
    expect(rows(regenerate(all, wl, t).report)[0]).toBe("s:e:d");
    const mine = run(run(year(), wl0, { key: "e:c", on: true }), wl0, "all");
    expect(rows(regenerate(mine, wl, t).report).slice(0, 2)).toEqual(["s:e:a", "s:e:c"]);
  });
  it("전체 해제는 하나도 싣지 않고(하나씩 모두 푼 것과 같음), 자동으로 고르기는 처음처럼 시스템이 고른다", () => {
    const none = run(run(year(), wl0, "all"), wl0, "none");
    expect(rows(none)).toEqual([]); expect(rows(regenerate(none, wl0, t).report)).toEqual([]);
    const auto = run(none, wl0, "auto");
    expect(rows(auto)[0]).toBe("s:e:a"); expect(yearWorks(wl0, auto.start, auto.end, auto.picks).on.map((w) => w.key)).toEqual(["e:a"]);
    expect(auto).not.toHaveProperty("picks");
  });
  it("전체 선택에서 하나를 빼면 그것만 빠지고(사본에도), 하나씩 고른 목록은 고른 차례가 앞이다", () => {
    const r = run(run(year(), wl0, "all"), wl0, { key: "e:b", on: false });
    expect(rows(r).sort()).toEqual(["s:e:a", "s:e:c"]);
    expect(rows(regenerate(r, { ...wl0, entries: [...wl0.entries, E("d", "2099-04-05", "끝")] }, t).report)).toEqual(["s:e:a", "s:e:c", "s:e:d"]);
    expect(rows(run(year(), wl0, { key: "e:c", on: true }))).toEqual(["s:e:a", "s:e:c", "s:e:b"]);   // 고르지 않은 b 는 빈 자리를 채운 것
    expect(rows(regenerate(copyReport(r, { ...wl0, reports: [r] }, "y3", t), wl0, t).report)).not.toContain("s:e:b");
  });
  it("고르는 칸: 시스템이 채울 업무는 바로 뺄 수 있고, 뺀 업무는 뺐다고 보인다", () => {
    const r = year(), h = yearPicksHtml(wl0, r); expect(h).toContain('data-pickout="e:b"'); expect(h).not.toContain('data-pickout="e:a"');
    const out = run(r, wl0, { key: "e:b", on: false }), h2 = yearPicksHtml(wl0, out);
    expect(rows(out)).toEqual(["s:e:a", "s:e:c"]); expect(h2).not.toContain('data-pickout="e:b"'); expect(h2).toContain("싣지 않음");
  });
  it("차례를 바꿔도 전체 선택은 그대로다", () => {
    const r = run(year(), wl0, "all"), order = yearWorks(wl0, r.start, r.end, r.picks, r.pickAll).on.map((w) => w.key);
    const m = run(r, wl0, { move: 0, to: 1 });
    expect(rows(m).slice(0, 2)).toEqual([`s:${order[1]}`, `s:${order[0]}`]);
    expect(m.pickAll).toBe(true);
  });
  it("고르는 칸: 일부만 고르면 중간 표시, 전부면 체크, 직접 고른 뒤에만 「자동으로 고르기」", () => {
    const some = yearPicksHtml(wl0, year()), all = yearPicksHtml(wl0, run(year(), wl0, "all"));
    expect(some).toMatch(/data-pickall="some"/); expect(some).not.toContain("자동으로 고르기");
    expect(all).toMatch(/data-pickall="all" checked/); expect(all).toContain("자동으로 고르기");
  });
  it("하나 뺐다가 다시 넣어 모두 고르면 다시 전체 선택이다(그 뒤 업무도 실림)", () => {
    const back = run(run(run(year(), wl0, "all"), wl0, { key: "e:b", on: false }), wl0, { key: "e:b", on: true });
    expect(back.pickAll).toBe(true);
    expect(yearPicksHtml(wl0, back)).toContain('data-pickall="all" checked');
  });
  it("시스템이 고른 것이 우연히 전부면 전체 선택으로 보이지 않는다(새 업무가 빠질 수 있으므로)", () => {
    const only = { ...wl0, entries: [E("a", "2099-01-05", "끝")] };
    expect(yearPicksHtml(only, year(only))).toContain('data-pickall="some"');
  });
  it("끝에서 더 옮기면 그대로다(저장하지 않게 같은 보고서를 돌려준다)", () => {
    const r = run(year(), wl0, "all");
    expect(pickYear(r, wl0, { move: 0, to: -1 })).toBe(r);
  });
});

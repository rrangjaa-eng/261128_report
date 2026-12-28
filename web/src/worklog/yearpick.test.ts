import { describe, expect, it } from "vitest";
import { copyReport, newReport, pickYear, regenerate, yearWorks } from "./draft";
import type { Digest } from "./digest";
import { emptyWorklog, readWorklog, storedReport, type Entry, type Report, type Worklog } from "./model";
import { reportPaper } from "./paper";
import { yearPicksHtml as picksHtml } from "./uiParts";

const t = "2099-01-05T00:00:00.000Z";
const E = (id: string, date: string, result = ""): Entry => ({ id, kind: "개선", date, area: "자금·지급", text: `업무 ${id}`, qty: [], fromEvent: null, createdAt: t, updatedAt: t, ...(result ? { detail: { result, resultDate: date } } : {}) }) as unknown as Entry;
const wl0: Worklog = { ...emptyWorklog(), entries: [E("a", "2099-01-05", "끝"), E("b", "2099-02-05"), E("c", "2099-03-05")] };
const year = (wl = wl0) => newReport(wl, "year", "2099-06-01", "y", t);
const rows = (r: Report) => r.items.filter((x) => x.sec === "2").map((x) => x.key);
const run = (r: Report, wl: Worklog, how: Parameters<typeof pickYear>[2]) => regenerate(pickYear(r, wl, how), wl, t).report;

/** 화면과 같이: 1쪽에 무엇이 실렸는지는 문서에서 받는다. */
const yearPicksHtml = (wl: Worklog, r: Report) => picksHtml(wl, r, reportPaper(r, wl, "2099-12-31").first);
/** 고르는 칸의 줄 차례(업무 열쇠)와 체크. */
const list = (r: Report, wl = wl0) => [...yearPicksHtml(wl, r).matchAll(/data-pick="e:(\w+)"( checked)?/g)].map((m) => `${m[1]}${m[2] ? "*" : ""}`);
const li = (h: string, k: string) => h.split("<li>").find((x) => x.includes(`data-pick="e:${k}"`))!;

describe("연간 보고에 실을 업무 고르기(사용자 카드 2026-12-28 「날짜순 목록에서 체크」)", () => {
  // b 는 2월, a 는 1월이지만 적은 차례와 시스템 차례는 다르다.
  const wl: Worklog = { ...wl0, entries: [E("c", "2099-03-05"), E("d", "2099-04-05", "끝"), E("b", "2099-02-05"), E("a", "2099-01-05")] };
  it("처음에는 아무것도 체크돼 있지 않고 날짜순이다. 줄마다 날짜가 보인다. 「전체 선택」은 없다", () => {
    expect(list(year(wl), wl)).toEqual(["a", "b", "c", "d"]);
    const h = yearPicksHtml(wl, year(wl)); expect(h).toContain("1. 5."); expect(h).not.toContain("전체 선택"); expect(h).not.toContain("자동으로 고르기");
  });
  it("체크하면 목록 맨 위로 올라가고 보고서 줄도 맨 앞이다. 나머지는 날짜순 그대로, 빈 자리는 시스템 차례", () => {
    const one = run(year(wl), wl, { key: "e:c", on: true }); expect(list(one, wl)).toEqual(["c*", "a", "b", "d"]); expect(rows(one).slice(0, 2)).toEqual(["s:e:c", "s:e:d"]);
    const two = run(one, wl, { key: "e:b", on: true }); expect(list(two, wl)).toEqual(["c*", "b*", "a", "d"]); expect(rows(two).slice(0, 3)).toEqual(["s:e:c", "s:e:b", "s:e:d"]);
    expect(two.picks).toEqual(["e:c", "e:b"]);   // 시스템이 고른 것은 적어 두지 않는다: 적어 두면 직접 고른 것보다 앞을 차지한다
  });
  it("화살표로 체크한 업무끼리 차례를 바꾼다. 끝에서 더 옮기면 같은 보고서를 돌려준다", () => {
    const two = run(run(year(wl), wl, { key: "e:c", on: true }), wl, { key: "e:b", on: true }), m = run(two, wl, { move: 1, to: 0 });
    expect(list(m, wl)).toEqual(["b*", "c*", "a", "d"]); expect(rows(m).slice(0, 2)).toEqual(["s:e:b", "s:e:c"]);
    expect(pickYear(two, wl, { move: 0, to: -1 })).toBe(two); expect(pickYear(two, wl, { move: 1, to: 2 })).toBe(two);
  });
  it("「싣지 않기」를 누르거나 체크를 푼 업무는 채우지 않고, 뺐다고 보인다. 다시 체크하면 실린다. 사본도 같다", () => {
    const out = run(year(), wl0, { key: "e:b", on: false }), h = yearPicksHtml(wl0, out);
    expect(yearPicksHtml(wl0, year())).toContain('data-pickout="e:b"'); expect(h).not.toContain('data-pickout="e:b"'); expect(h).toContain("싣지 않음");
    expect(rows(out)).toEqual(["s:e:a", "s:e:c"]); expect(list(out)).toEqual(["a", "b", "c"]); expect(out.picks ?? []).toEqual([]);
    expect(rows(regenerate(copyReport(out, { ...wl0, reports: [out] }, "y3", t), wl0, t).report)).not.toContain("s:e:b");
    const un = run(run(year(), wl0, { key: "e:b", on: true }), wl0, { key: "e:b", on: false }); expect(rows(un)).not.toContain("s:e:b");
    expect(rows(run(out, wl0, { key: "e:b", on: true }))[0]).toBe("s:e:b");
  });
  it("「자동으로 고르기」는 체크와 뺀 것을 모두 풀어 처음처럼 되돌린다", () => {
    const r = run(run(year(), wl0, { key: "e:b", on: true }), wl0, { key: "e:c", on: false }); expect(yearPicksHtml(wl0, r)).toContain("자동으로 고르기");
    const auto = run(r, wl0, "auto"); expect(auto).not.toHaveProperty("picks"); expect(auto).not.toHaveProperty("pickOff"); expect(rows(auto)).toEqual(rows(year()));
  });
  it("그 뒤에 적은 업무도 고르지 않은 자리에 들어간다. 업무가 많아도 날짜별 내역에는 모두 남는다", () => {
    const r = run(year(), wl0, { key: "e:c", on: true }), many = { ...wl0, entries: [...wl0.entries, ...Array.from({ length: 60 }, (_, i) => E(`n${i}`, "2099-05-05"))] };
    const out = rows(regenerate(r, many, t).report); expect(out[0]).toBe("s:e:c"); expect(out).toHaveLength(63);
  });
  it("예전에 「전체 선택」으로 저장한 보고는 체크 없는 날짜순으로 열린다. 뺀 것은 남고 확정본은 그대로다", () => {
    const old = (x: object) => readWorklog({ ...wl0, reports: [{ ...year(), pickAll: true, ...x }] })!.reports[0]!;
    const r = old({ picks: [] }); expect(r).not.toHaveProperty("pickAll"); expect(list(r)).toEqual(["a", "b", "c"]); expect(rows(regenerate(r, wl0, t).report)).toEqual(rows(year()));
    const moved = old({ picks: ["e:c", "e:a", "e:b"], pickOff: ["e:b"] }); expect(list(moved)).toEqual(["a", "b", "c"]); expect(moved.pickOff).toEqual(["e:b"]);   // 그때 picks 에는 시스템 차례까지 적혔다
    expect(old({ picks: [], confirmed: { at: t, items: [], html: "그대로" } })).toHaveProperty("pickAll", true);
  });
  it("예전 「전체 선택」이라도 직접 고른 것만 적혀 있으면 그대로 둔다. 확정본의 사본도 같은 규칙으로 바꾼다", () => {
    const full = { ...year(), pickAll: true, picks: ["e:c", "e:a", "e:b"] }, some = { ...full, picks: ["e:c"] }, read = (x: object) => readWorklog({ ...wl0, reports: [x] })!.reports[0]!;
    expect(list(read(some))).toEqual(["c*", "a", "b"]); expect(read(some)).not.toHaveProperty("pickAll"); expect(list(read(full))).toEqual(["a", "b", "c"]);
    const one = { ...year(), picks: ["e:c", "e:a"], pickOff: ["e:b"] }; expect(list(read(one))).toEqual(["a", "b", "c"]); expect(read(one).pickOff).toEqual(["e:b"]);   // 전체에서 하나를 푼 것: 표시는 없어졌어도 시스템 차례가 모두 적혀 있다
    const mine = storedReport(run(run(year(), wl0, { key: "e:c", on: true }), wl0, { key: "e:b", on: false })); expect(list(read({ ...mine, picks: ["e:c", "e:a"] }))).toEqual(["c*", "a*", "b"]);   // 지금 판이 저장한 것은 모두 직접 체크한 것이다
    const copy = (x: object) => { const r = read({ ...x, confirmed: { at: t, items: [], html: "그대로" } }); return copyReport(r, { ...wl0, reports: [r] }, "y3", t); };
    expect(list(copy(full))).toEqual(["a", "b", "c"]); expect(copy(full).picks ?? []).toEqual([]); expect(list(copy(some))).toEqual(["c*", "a", "b"]); expect(copy(full)).not.toHaveProperty("pickAll");
  });
  it("요약 글의 주요 과제에 묶인 업무는 어느 주요 과제인지 보인다", () => {
    const d = { kind: "year", start: "2099-01-01", at: t, sum: [], areas: {}, steps: [], open: [], topics: [{ name: "바람개비", title: "바람개비를 맡음", what: "했다.", ids: ["b"] }] } as Digest;
    const r = { ...year(), digest: { ...d, touched: "" } };
    expect(li(yearPicksHtml(wl0, r), "b")).toContain("주요 과제 「바람개비」"); expect(li(yearPicksHtml(wl0, r), "a")).not.toContain("주요 과제");
    expect(yearPicksHtml(wl0, { ...r, digest: { ...r.digest, off: true } })).not.toContain("주요 과제 「바람개비」");
  });
  it("「싣지 않기」는 문서 1쪽에 시스템이 실제로 채운 업무에만 있다(어림하지 않는다). 주요 과제가 있거나 줄이 길어도 같다", () => {
    const word = "가나다라마바사 ".repeat(8), mk = (x: (i: number) => string): Worklog => ({ ...wl0, entries: Array.from({ length: 60 }, (_, i) => ({ ...E(`n${i}`, `2099-03-${String(1 + (i % 28)).padStart(2, "0")}`), text: x(i) })) });
    const outs = (wl: Worklog, r: Report) => { const by = new Map(wl.entries.map((e) => [e.id, e.text])); return [...yearPicksHtml(wl, r).matchAll(/data-pickout="e:(\w+)"/g)].map((m) => by.get(m[1]!)!).sort(); };
    const printed = (wl: Worklog, r: Report) => { const h = reportPaper(r, wl, "2099-12-31").html.split('class="wl-pg"')[1]!; return wl.entries.map((e) => e.text).filter((x) => h.includes(`"무엇을">${x}</td>`)).sort(); };
    for (const wl of [mk((i) => `업무 n${i}`), mk((i) => `n${i} 업무 처리한 일`)]) {
      const long = { ...wl, entries: wl.entries.map((e) => ({ ...e, detail: { action: word } }) as never) };
      for (const w of [wl, long]) {
        const r = year(w), ids = yearWorks(w, r.start, r.end).fill.slice(0, 5).map((x) => x.entries[0]!.id);
        const big = { ...r, digest: { kind: "year", start: "2099-01-01", at: t, sum: [], areas: {}, steps: [], open: [], topics: [{ name: "과제", title: "과제", what: "했다.", ids }], touched: "" } } as Report;
        for (const x of [r, big]) { expect(outs(w, x).length).toBeGreaterThan(3); expect(outs(w, x)).toEqual(printed(w, x)); }
        const one = run(r, w, { key: "e:n50", on: true }), text = w.entries[50]!.text; expect(printed(w, one)).toContain(text); expect(outs(w, one)).toEqual(printed(w, one).filter((x) => x !== text));   // 체크한 것은 체크를 푼다
      }
    }
  });
  it("지난해에 적은 업무는 연도까지 적는다", () => {
    const wl: Worklog = { ...wl0, entries: [{ ...E("a", "2098-12-10", "끝"), detail: { result: "끝", resultDate: "2099-01-09" } } as never, E("b", "2099-02-05")] }, r = year(wl);
    expect(li(yearPicksHtml(wl, r), "a")).toContain(">2098. 12. 10.<"); expect(li(yearPicksHtml(wl, r), "b")).toContain(">2. 5.<");
  });
});

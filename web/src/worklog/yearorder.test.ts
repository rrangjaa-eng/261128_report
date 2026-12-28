// 연간 업무 보고의 차례는 한 곳(draft.ts yearWorks)에서만 정한다: 고르기 목록의 차례 = 보고서에 싣는 차례(사용자 2026-12-28 「둘 다 고치기」).
// 예전에는 인쇄(paper.ts)가 차례를 따로 다시 정해, 업무가 1쪽을 넘으면 목록 앞쪽 업무가 빠지고 뒤쪽 업무가 실렸다. 가상 자료.
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Detail, type Entry, type Todo, type Worklog } from "./model";
import { newReport, pickYear, regenerate, yearWorks, type YearPick } from "./draft";
import { reportHtml } from "./paper";

const t = "2099-01-05T01:00:00Z";
/** 씨앗이 같으면 같은 자료(되풀이해도 같은 결과). */
const rnd = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
// 글을 짧게 해 줄 높이가 모두 같다: 높은 줄이 안 들어가 다음 줄로 빈 자리를 채우는 것(pagefit.ts fitPick)이 섞이지 않게.
const TEXTS = ["세금 발행", "미수 확인", "급여 작성", "계약 검토", "카드 정리", "비품 점검", "대금 지급"];
function make(seed: number): Worklog {
  const r = rnd(seed), entries: Entry[] = [], todos: Todo[] = [], n = 30 + Math.floor(r() * 40);
  for (let i = 0; i < n; i++) {
    const d: Partial<Detail> = { ...(r() < 0.5 ? { action: "대조" } : {}), ...(r() < 0.3 ? { cause: "요청" } : {}), ...(r() < 0.5 ? { result: "끝" } : {}) };
    entries.push({ id: `e${i}`, date: `2099-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-05`, area: "기타", text: r() < 0.15 ? "증빙 보완" : `${TEXTS[Math.floor(r() * 7)]} ${i}`, qty: [], caseId: null, createdAt: t, updatedAt: t, detail: d as Detail });
    if (r() < 0.2) todos.push({ id: `t${i}`, title: `${i} 다음 조치`, fromEntry: `e${i}`, createdAt: t, updatedAt: t } as Todo);
  }
  return { ...emptyWorklog(), entries, todos };
}
/** 1쪽 「주요 업무」 줄의 제목(업무 구분 칸 다음 칸). */
const printed = (h: string) => [...h.split('class="wl-pg"')[1]!.split("1. 주요 업무")[1]!.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]!.replace(/<[^>]+>/g, "").trim())).filter((x) => x.length).map((x) => x.at(-4)!);

describe("연간 업무 보고: 고르기 목록의 차례 = 싣는 차례", () => {
  const hows: [string, (wl: Worklog) => YearPick | null][] = [["자동 고르기", () => null], ["전체 선택", () => "all"], ["일부만 고름", (wl) => ({ key: yearWorks(wl, "2099-01-01", "2099-12-31", undefined).all.at(-1)!.key, on: true })], ["하나 뺌", (wl) => ({ key: yearWorks(wl, "2099-01-01", "2099-12-31", undefined).all[0]!.key, on: false })]];
  it.each(hows)("%s: 목록 앞쪽 업무를 건너뛰고 뒤쪽 업무를 싣지 않는다", (_n, how) => {
    for (let seed = 1; seed <= 30; seed++) {
      const wl = make(seed), h = how(wl);
      let r = newReport(wl, "year", "2099-01-05", "r", t);
      if (h) r = regenerate(pickYear(r, wl, h), wl, t).report;
      const names = printed(reportHtml(r, wl, "2099-12-31")), list = yearWorks(wl, r.start, r.end, r.picks, r.pickAll, r.pickOff).all.map((w) => w.title);
      expect(names.length, `씨앗 ${seed}`).toBeGreaterThan(4);
      expect([...names].sort(), `씨앗 ${seed}`).toEqual(list.slice(0, names.length).sort());
    }
  });
  it("시스템이 고르는 차례: 결과를 적었거나 며칠 이어진 일 → 나머지 끝난 일 → 같은 제목이 되풀이된 일 → 진행 중", () => {
    const en = (id: string, text: string, result?: string): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...(result ? { detail: { result } as Detail } : {}) });
    const wl: Worklog = { ...emptyWorklog(), entries: [en("going", "대출 연장", "접수"), en("a1", "증빙 보완", "끝"), en("a2", "증빙 보완", "끝"), en("plain", "명함 신청")], todos: [{ id: "t", title: "심사 확인", fromEntry: "going", createdAt: t, updatedAt: t } as Todo] };
    const y = yearWorks(wl, "2099-01-01", "2099-12-31", undefined);
    expect(y.all.map((w) => w.title)).toEqual(["증빙 보완", "명함 신청", "증빙 보완", "대출 연장"]);
    expect(y.on.map((w) => w.title)).toEqual(["증빙 보완"]);   // 되풀이·진행 중은 앞의 것이 모자랄 때 채우는 업무
  });
});

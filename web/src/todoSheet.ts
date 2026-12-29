// 현황 「그 밖의 할 일」(#today/todo) 표 한 장(승인 목업 2026-12-27): 이번 주 안에(노란 줄) · 천천히 해도 되는 것. 줄을 누르면 근거와 나머지 단추.
// 무엇을 올릴지는 homeJudge.ts, 줄 하나의 글과 근거는 today.ts 에 있다. 여기서는 순서를 정하고 그리고 단추를 넘기기만 한다.
import { say, linesOf } from "./calc/how";
import { cnt, amt } from "./calc/money";
import { isoAddDays, mdSlash, weekdayOf } from "./calc/util";
import { escapeText as esc } from "./escape";
import { ftAttrs, ftMount, ftSort, ftWrap } from "./report/filterTable";
import { caret, dTd, ghName, mountSheet, nTd, pair, sheetBox, sub, th } from "./report/sheet";
import { groupKey, HOME_GROUPS, type HomeGroup, type TodayAct, type TodayItem, type TodayOwnAct } from "./today";

export const TODO_SHEET = "todo-sheet";
const COLS = 5, WD = ["일", "월", "화", "수", "목", "금", "토"], LV = { 주의: 0, 확인: 1, 참고: 2 };
const WHEN = ["이번 주 안에", "천천히 해도 되는 것"] as const;
export interface TodoCtx { items: readonly TodayItem[]; today: string; /** 오늘 끝낸 일 수 */ done: number; /** 종류마다 합계 설명(이미 만든 HTML) */ notes: Partial<Record<HomeGroup, string>> }

/** 줄이 든 종류 묶음의 이름(data-by-kind). */
const kindKey = (g: HomeGroup) => `${HOME_GROUPS.indexOf(g)}|${g}`;
/** 종류를 정해 오는 주소(#today/todo/<이름>). 월간 확인표의 매출 줄이 쓴다. */
const KIND_AT: Record<string, HomeGroup> = { invoice: "계산서 미발행" };
export const todoKind = (hash: string): string | null => { const g = KIND_AT[/^#today\/todo\/([^/]+)$/.exec(hash)?.[1] ?? ""]; return g ? kindKey(g) : null; };

/** 이번 주 안에 할 일: 기한이 이번 주 일요일까지이거나, 기한은 없지만 「주의」인 것. */
export function soon(x: Pick<TodayItem, "due" | "level">, today: string): boolean {
  return x.due ? x.due <= isoAddDays(today, 7 - (weekdayOf(today) || 7)) : x.level === "주의";
}
/** 이번 주 안에 할 일 먼저. 그 안은 기한 빠른 순, 기한이 없으면 급한 순 · 종류 순 · 금액 큰 순. */
export function sortTodo(items: readonly TodayItem[], today: string): TodayItem[] {
  const key = (x: TodayItem) => [soon(x, today) ? 0 : 1, x.due ? Date.parse(x.due) : Infinity, LV[x.level ?? "확인"], HOME_GROUPS.indexOf(groupKey(x)), -(x.amt ?? 0)];
  return items.map((x) => ({ x, k: key(x) })).sort((a, b) => { const i = a.k.findIndex((v, n) => v !== b.k[n]); return i < 0 ? 0 : a.k[i]! < b.k[i]! ? -1 : 1; }).map(({ x }) => x);
}
/** 줄에 바로 보일 단추 두 개까지: 그 자리에서 끝나는 처리(고르기·확인함·끝내기 …), 없으면 가 볼 화면 하나. 나머지는 펼친 칸에. */
export function cellActs(acts: readonly TodayAct[]): TodayAct[] {
  const now = acts.filter((a) => a.fix || a.own || a.todo || a.now);
  return now.length ? now.slice(0, 2) : acts.slice(0, 1);
}

const button = (a: TodayAct): string => a.fix ? `<button type="button" class="btn sm" data-todo-fix="${esc(a.fix)}">${esc(a.label)}</button>`
  : a.own ? `<button type="button" class="btn sm" data-own-act="${a.own.act}" data-key="${esc(a.own.key)}" data-sig="${esc(a.own.sig ?? "")}" data-todo="${esc(a.own.todo ?? "")}"${a.off ? " disabled" : ""}>${esc(a.label)}</button>`
  : a.todo ? `<button type="button" class="btn sm" data-todo-done="${esc(a.todo)}"${a.todoHow ? ` data-how="${a.todoHow}"` : ""}>${esc(a.label)}</button>`
  : `<a class="btn sm" href="${esc(a.hash ?? "#today/todo")}">${esc(a.label)}</a>`;

function dueText(x: TodayItem, today: string): string {
  if (!x.due) return `기한 없음${soon(x, today) ? sub("먼저 볼 것") : ""}`;
  return x.due === today ? "오늘" : `${mdSlash(x.due)}(${WD[weekdayOf(x.due) % 7]})${x.due < today ? " 지남" : ""}`;
}

export function renderTodo({ items, today, done, notes }: TodoCtx): string {
  const xs = sortTodo(items, today), urgent = xs.filter((x) => soon(x, today)), n = urgent.length, undated = urgent.filter((x) => !x.due).length;
  const row = (x: TodayItem): string => {
    const id = `td-${encodeURIComponent(x.id)}`, now = soon(x, today), g = groupKey(x), why = x.sub ?? "", show = cellActs(x.acts), rest = x.acts.filter((a) => !show.includes(a));
    const body = `<div class="cs-calc">${x.facts?.length ? `<table><tbody>${x.facts.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${say(v)}</td></tr>`).join("")}</tbody></table>` : `<p>${say(why || x.title)}</p>`}${rest.length ? `<p class="acts no-print">${rest.map(button).join("")}</p>` : ""}</div>`;
    const attrs = ftAttrs({ q: `${x.title} ${why} ${g}`, s: { name: x.title, due: x.due ?? null, amt: x.amt ?? null }, by: { when: `${now ? 0 : 1}|${WHEN[now ? 0 : 1]}`, kind: kindKey(g) } });
    return pair(id, `<td title="${esc(x.title)}">${sub(g)}${caret(esc(x.title), id)}</td>${dTd("언제까지", dueText(x, today), x.due && x.due <= today ? " is-low" : "")}${nTd("걸린 금액", x.amt === undefined ? "" : amt(x.amt))}<td class="wy">${say(why)}</td><td class="act" data-l="처리">${show.map(button).join("")}</td>`, COLS, body, attrs, now ? "nd" : "");
  };
  const table = `<table class="csh csh-t csh-todo"><thead><tr>${th(ftSort("할 일", "name", 1))}${th(ftSort("언제까지", "due", 1), "d")}${th(ftSort("걸린 금액", "amt"), "n")}${th("왜 남아 있나", "wy")}${th("", "act")}</tr></thead><tbody>${xs.map(row).join("")}</tbody></table>`;
  const html = xs.length ? ftWrap("todo", { find: "할 일·거래처·프로젝트", ph: "할 일 찾기", by: { options: [{ k: "when", label: "언제까지" }, { k: "kind", label: "종류" }], shut: [], head: `<tr class="ft-gh sum">${ghName("가지")}<td colspan="${COLS - 1}"></td></tr>` } }, table)
    : `<p class="meta">지금 확인할 것이 없습니다.</p>`;
  const lead = linesOf(n ? `이번 주 안에 할 일 ${cnt(n)}가지가 노란 줄입니다.` : "이번 주 안에 꼭 할 일은 없습니다.", undated ? `그중 기한은 없지만 먼저 볼 것 ${cnt(undated)}가지입니다.` : "", done ? `오늘 끝낸 일은 ${cnt(done)}건입니다.` : "");
  const foot = HOME_GROUPS.filter((g) => notes[g] && xs.some((x) => groupKey(x) === g)).map((g) => `<div class="meta"><h4>${esc(g)}</h4>${notes[g]}</div>`).join("");
  return sheetBox(TODO_SHEET, [{ k: "todo", name: "할 일", title: `그 밖에 남은 일 ${cnt(xs.length)}가지`, lead, html }], "", foot, "todo");
}

export interface TodoDo { finish: (id: string, how?: "part" | "cont") => void; fix: (kindKey: string) => void; own: (a: TodayOwnAct) => void }
/** 화면 붙이기: 줄 펴기·찾기·묶기는 공용 부품, 단추는 여기서 받아 넘긴다. */
export function mountTodo(root: HTMLElement, act: TodoDo) {
  let c: TodoCtx | null = null, want: string | null = null;
  const go = () => { if (c && want && ft.only("todo", "kind", want)) want = null; };   // 처음 그릴 때는 자료를 아직 덜 읽어 그 묶음이 없을 수 있다
  const sheet = mountSheet(root, TODO_SHEET, "todoSpan", () => (c ? renderTodo(c) : "")), ft = ftMount(root, new Map());
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button"), d = b?.dataset;
    if (!b || !d) return;
    if (d.ownAct) {
      if (d.ownAct === "seen" || d.ownAct === "todo" || d.ownAct === "invoice") { b.disabled = true; b.dataset.busy = ""; }   // 두 번 누르지 않게. 다시 그릴 때 풀린다
      act.own({ act: d.ownAct as TodayOwnAct["act"], key: d.key ?? "", sig: d.sig ?? "", todo: d.todo ?? "" });
    } else if (d.todoFix) act.fix(d.todoFix);
    else if (d.todoDone) act.finish(d.todoDone, d.how as "part" | "cont" | undefined);
  });
  return {
    show(next: TodoCtx) {
      c = next;
      root.querySelectorAll<HTMLButtonElement>("button[data-busy]").forEach((b) => { b.disabled = false; delete b.dataset.busy; });
      if (root.querySelector(`#${TODO_SHEET}`)) sheet.redraw();
      else { const back = sheet.hold(); root.innerHTML = sheet.fresh(); back(); }
      ft.applyAll(); go();
    },
    /** 주소가 종류를 정해 왔으면 그 묶음만 편다. 아직 안 그렸으면 그린 뒤에. */
    toKind(hash: string) { want = todoKind(hash); go(); },
  };
}

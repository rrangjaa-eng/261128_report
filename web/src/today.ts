// 오늘 할 일(사이트 틀 2, 사용자 승인 시안 2026-12-01): 본인 확인표·업무일지·결산·세금에 흩어진 할 일을 한 표로.
// 묶음: 오늘(기한 지남·오늘·주의) → 이번 주(이번 주 기한·확인) → 나중. 줄마다 그 일을 하는 단추.
// 숫자는 각 화면의 값을 그대로 옮긴다(여기서 다시 계산하지 않음).

export type TodayKind = "자금" | "미수" | "점검" | "세금" | "보고" | "일지" | "손익·프로젝트" | "기타";
/** own: 점검 줄 바로 처리(확인함·보기·할 일로·지금 모으기, 사용자 2026-12-02). */
export interface TodayOwnAct { act: "seen" | "look" | "todo" | "collect"; key: string; sig?: string; todo?: string }
export interface TodayAct { label: string; hash?: string; todo?: string; fix?: string; own?: TodayOwnAct; pri?: boolean; off?: boolean }
export interface TodayItem { id: string; kind: TodayKind; title: string; sub?: string; due?: string; level?: "주의" | "확인" | "참고"; acts: TodayAct[] }

/** 분류 탭(사용자 2026-12-02 「카테고리별로 분류」, 결정 카드 안 A): 종류 → 분류. 한 번에 한 분류만 보여 스크롤을 줄인다. */
const FILTER: Record<TodayKind, string> = { 자금: "자금·미수", 미수: "자금·미수", 점검: "점검", 세금: "보고·세금", 보고: "보고·세금", 일지: "내 할 일", "손익·프로젝트": "손익·프로젝트", 기타: "손익·프로젝트" };
const FILTERS = ["자금·미수", "점검", "보고·세금", "내 할 일", "손익·프로젝트"];
/** 처음 열 분류: 오늘(기한 지남·오늘·주의)이 있는 첫 분류, 없으면 건이 있는 첫 분류. */
export function firstTab(items: TodayItem[], today: string): string {
  return FILTERS.find((f) => items.some((x) => FILTER[x.kind] === f && groupOf(x, today) === "오늘")) ?? FILTERS.find((f) => items.some((x) => FILTER[x.kind] === f)) ?? FILTERS[0]!;
}
const LV: Record<string, number> = { 주의: 0, 확인: 1, 참고: 2 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const mdw = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${WD[new Date(s + "T00:00:00Z").getUTCDay()]})`;

export type TodayGroup = "오늘" | "이번 주" | "나중";
/** 묶음: 기한이 있으면 기한으로, 없으면 급한 정도로. */
export function groupOf(x: Pick<TodayItem, "due" | "level">, today: string): TodayGroup {
  const dow = new Date(today + "T00:00:00Z").getUTCDay() || 7, weekEnd = addDays(today, 7 - dow);   // 이번 주 일요일까지
  if (x.due) return x.due <= today ? "오늘" : x.due <= weekEnd ? "이번 주" : "나중";
  return x.level === "주의" ? "오늘" : x.level === "확인" ? "이번 주" : "나중";
}

export function sortToday(items: TodayItem[], today: string) {
  const order: TodayGroup[] = ["오늘", "이번 주", "나중"];
  return order.map((g) => ({ g, rows: items.filter((x) => groupOf(x, today) === g)
    .sort((a, b) => (a.due ?? "9999") .localeCompare(b.due ?? "9999") || LV[a.level ?? "확인"]! - LV[b.level ?? "확인"]!) })).filter((x) => x.rows.length);
}

export function renderToday(items: TodayItem[], today: string, doneToday: number, filter: string): string {
  const tab = FILTERS.includes(filter) ? filter : firstTab(items, today);
  const shown = items.filter((x) => FILTER[x.kind] === tab);
  const tabs = `<div class="today-tabs" role="tablist" aria-label="할 일 분류">${FILTERS.map((f) => {
    const xs = items.filter((x) => FILTER[x.kind] === f), late = xs.some((x) => groupOf(x, today) === "오늘");
    return `<button type="button" role="tab" data-tf="${esc(f)}" aria-pressed="${f === tab}" aria-selected="${f === tab}">${esc(f)} <span class="n${late ? " late" : ""}"${late ? ' title="오늘 할 것 있음"' : ""}>${xs.length}</span></button>`;
  }).join("")}</div>`;
  const dueCell = (x: TodayItem) => {
    if (!x.due) return x.level === "주의" ? `<span class="today-late" title="주의">오늘</span>` : x.level === "참고" ? `<span title="참고">-</span>` : `<span title="확인">이번 주</span>`;
    if (x.due < today) return `<span class="today-late">${mdw(x.due)} 지남</span>`;
    if (x.due === today) return `<span class="today-late">오늘</span>`;
    return `${mdw(x.due)}까지`;
  };
  const act = (a: TodayAct) => a.fix ? `<button type="button" class="btn sm pri" data-todo-fix="${esc(a.fix)}">${esc(a.label)}</button>`
    : a.own ? `<button type="button" class="btn sm${a.pri ? " pri" : ""}" data-own-act="${a.own.act}" data-key="${esc(a.own.key)}" data-sig="${esc(a.own.sig ?? "")}" data-todo="${esc(a.own.todo ?? "")}"${a.off ? " disabled" : ""}>${esc(a.label)}</button>`
    : a.todo ? `<button type="button" class="btn sm${a.pri === false ? "" : " pri"}" data-todo-done="${esc(a.todo)}">${esc(a.label)}</button>`
    : `<a class="btn sm${a.pri ? " pri" : ""}" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`;
  const row = (x: TodayItem) => `<tr><td class="today-t"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</td><td class="today-d">${dueCell(x)}</td><td class="today-a">${x.acts.map(act).join("")}</td></tr>`;
  // 분류 안에서는 급한 순(오늘 → 이번 주 → 나중), 묶음 제목 줄은 두지 않는다(기한 칸이 같은 뜻).
  const rows = sortToday(shown, today).flatMap((g) => g.rows);
  const body = rows.length ? rows.map(row).join("")
    : `<tr><td colspan="3" class="meta">${items.length ? "이 분류에는 할 일이 없습니다." : "지금 할 일이 없습니다."}</td></tr>`;
  return `<section class="today" id="today-box"><div class="today-head"><h2>미처리 ${items.length}건${doneToday ? ` · 오늘 끝낸 일 ${doneToday}건` : ""}</h2></div>${tabs}
<div class="today-scroll"><table class="today-tbl"><thead><tr><th>할 일</th><th>기한</th><th class="today-a">처리</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}

/** 본인 확인표 「확인할 것」의 ref → 종류·단추 이름. */
export function adviceKind(ref: string): { kind: TodayKind; act: string } {
  if (ref === "mincash") return { kind: "자금", act: "넣기" };
  if (/^ar/.test(ref)) return { kind: "미수", act: "근거 보기" };
  if (/^(fw-|req|ap|pay|acct)/.test(ref)) return { kind: "자금", act: "근거 보기" };
  if (ref === "o-check" || ref.startsWith("chk-")) return { kind: "점검", act: "그 줄 보기" };
  if (ref.startsWith("proj-")) return { kind: "손익·프로젝트", act: "프로젝트 보기" };
  if (ref === "o-advice") return { kind: "기타", act: "보기" };
  return { kind: "손익·프로젝트", act: "근거 보기" };
}

/** 화면 붙이기: 거르기 단추·「끝내기」(일지 서랍)는 여기서 받는다. */
export function mountToday(el: HTMLElement, onFinishTodo: (id: string) => void, onFix?: (kindKey: string) => void, onOwn?: (a: TodayOwnAct) => void) {
  let filter = "", last: { items: TodayItem[]; today: string; done: number } = { items: [], today: "", done: 0 };
  const draw = () => { el.innerHTML = last.today ? renderToday(last.items, last.today, last.done, filter) : ""; };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, f = t.closest<HTMLElement>("[data-tf]"), d = t.closest<HTMLElement>("[data-todo-done]"), x = t.closest<HTMLElement>("[data-todo-fix]"), o = t.closest<HTMLButtonElement>("[data-own-act]");
    if (o) { if (o.dataset.ownAct === "seen" || o.dataset.ownAct === "todo") o.disabled = true; onOwn?.({ act: o.dataset.ownAct as TodayOwnAct["act"], key: o.dataset.key ?? "", sig: o.dataset.sig ?? "", todo: o.dataset.todo ?? "" }); }
    else if (f) { filter = f.dataset.tf!; draw(); }
    else if (x) onFix?.(x.dataset.todoFix!);
    else if (d) onFinishTodo(d.dataset.todoDone!);
  });
  return { show(items: TodayItem[], today: string, done: number) { last = { items, today, done }; if (filter && !items.some((x) => FILTER[x.kind] === filter)) filter = ""; draw(); } };
}

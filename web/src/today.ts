// 현황 「확인할 것」 한 목록(2026-12-17 한 화면): 프로젝트 차이·본인 확인표·업무일지·결산·세금에 흩어진 할 일을 한 표로.
// 묶음 머리 줄(HOME_GROUPS 순서), 묶음 안은 기한 지남·오늘 → 이번 주 → 나중(금액 묶음은 금액 큰 순). 줄마다 그 일을 하는 단추.
// 숫자는 각 화면의 값을 그대로 옮긴다(여기서 다시 계산하지 않음).
import { escapeText as esc } from "./escape";
import { isoAddDays, weekdayOf } from "./calc/util";
import type { Check, ProfitGapModel, ReportModel } from "./report/model";
import { heldBy } from "./calc/freshness";
import { gapRows } from "./summary";
import { cutPages, PAGE_OFF, pagerText } from "./pager";
import { cnt, signedWonT, wonT } from "./calc/money";
import { billedElsewhere } from "./calc/gapclues";

export type TodayKind = "자금" | "미수" | "점검" | "세금" | "보고" | "일지" | "손익·프로젝트" | "기타";
/** own: 점검 줄 바로 처리(확인함·보기·할 일로·지금 모으기, 사용자 2026-12-02). */
export interface TodayOwnAct { act: "seen" | "look" | "todo" | "collect"; key: string; sig?: string; todo?: string }
export interface TodayAct { label: string; hash?: string; todo?: string; todoHow?: "part" | "cont"; fix?: string; own?: TodayOwnAct; pri?: boolean; off?: boolean; link?: boolean }
export interface TodayItem { id: string; kind: TodayKind; title: string; sub?: string; due?: string; level?: "주의" | "확인" | "참고"; acts: TodayAct[];
  /** 분류 안 원인 묶음(손익·프로젝트, 사용자 2026-12-02 「계산서 안 낸 것으로 보임 이런 식으로 원인을 카테고리화」). amt = 묶음 금액 합에 더할 값. */
  grp?: string; amt?: number }

const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
// 프로젝트 차이는 원인마다가 아니라 프로젝트마다 한 줄(projectGapTodos, 사용자 카드 2026-12-17 「프로젝트마다 한 줄」). 원인은 「근거 보기」에서.

/** 계산서 미발행 한 줄(사용자 2026-12-04 「계산서 안 낸 것으로 보이는 것도 전부 계산서 미발행」): 행사가 지났는데 장부 매출이 견적보다 적은 프로젝트.
 *  전부 안 낸 것(장부 매출 0)과 일부만 낸 것을 같이 둔다. amount = 견적 − 장부 매출(모르면 null). */
export function invoiceTodo(x: Pick<ReportModel["monthSales"]["invoicesDue"][number], "client" | "date" | "amount" | "billed">, ref: string, today: string): TodayItem {
  const days = Math.round((Date.parse(today) - Date.parse(x.date)) / 864e5);
  return { id: `inv-${ref}`, kind: "손익·프로젝트", grp: x.billed?.all ? "프로젝트 차이" : "계산서 미발행", amt: x.amount ?? 0, level: "주의", title: x.client,
    sub: `행사 ${md(x.date)}(${days}일 경과) · ${x.amount === null ? "견적 없음 · 장부 매출 0" : `${x.billed?.all ? "모자란 매출" : "안 낸 금액"} ${wonT(x.amount)}(견적 − 장부 매출)`}${x.billed ? ` · ${x.billed.text}` : ""}`,
    acts: [{ label: "근거 보기", hash: `#own/${ref}`, pri: true }] };
}

/** 「확인할 것」 한 목록의 묶음(현황 한 화면, 사용자 카드 2026-12-17). 순서 = 화면 순서, 프로젝트 차이가 첫 묶음.
 *  예전 분류 탭(자금·미수·점검·보고·세금·내 할 일·손익·프로젝트)은 묶음 머리 줄이 되었다. */
export const HOME_GROUPS = ["프로젝트 차이", "계산서 미발행", "자금·미수", "점검", "보고·세금", "입력 대기", "손익·프로젝트", "내 할 일"] as const;
export type HomeGroup = (typeof HOME_GROUPS)[number];
const FILTER: Record<TodayKind, HomeGroup> = { 자금: "자금·미수", 미수: "자금·미수", 점검: "점검", 세금: "보고·세금", 보고: "보고·세금", 일지: "내 할 일", "손익·프로젝트": "손익·프로젝트", 기타: "손익·프로젝트" };
/** 한 줄이 드는 묶음: 원인 묶음 이름이 목록 묶음이면 그것, 아니면 종류로. */
export function groupKey(x: Pick<TodayItem, "kind" | "grp">): HomeGroup {
  return x.grp && (HOME_GROUPS as readonly string[]).includes(x.grp) ? (x.grp as HomeGroup) : FILTER[x.kind];
}
/** 프로젝트 차이: 장부·인트라넷 이익이 다른 프로젝트마다 한 줄(차이 큰 순, 손익·프로젝트 화면 판정 그대로). 근거 = 그 프로젝트의 차이 줄. */
/** 계산서 쪽 원인만 있는 차이(행사 지났는데 매출 아직·장부 매출이 적음): 「계산서 미발행」 줄이 같은 일을 말한다. */
const invoiceOnly = (r: { parts: { key: string; amount: number }[] }) => {
  const ps = r.parts.filter((p) => p.amount !== 0);
  return ps.length > 0 && ps.every((p) => p.key === "revenue_not_yet" || (p.key === "revenue_diff" && p.amount < 0));
};
/** 프로젝트 차이: 장부·인트라넷 이익이 다른 프로젝트마다 한 줄(사용자 카드 2026-12-17). invoiced = 「계산서 미발행」에 오른 프로젝트 코드:
 *  그 프로젝트의 차이가 계산서 쪽 원인뿐이면 그 줄 하나로 둔다(2026-12-04 「계산서 쪽 원인을 한 줄로만」). 다른 원인도 있으면 남긴다. */
export function projectGapTodos(gap: ProfitGapModel | null | undefined, invoiced: ReadonlySet<string> = new Set()): TodayItem[] {
  const skip = new Set((gap?.rows ?? []).filter((r) => invoiced.has(r.code) && invoiceOnly(r)).map((r) => r.id));
  const billed = billedElsewhere(new Map((gap?.rows ?? []).map((r) => [r.code, r.clues])));
  return gapRows(gap).filter((r) => !skip.has(r.id)).map((r) => ({ id: `pgap-${r.code}`, kind: "손익·프로젝트" as const, grp: "프로젝트 차이", amt: Math.abs(r.diff), level: "확인" as const, title: `[${r.code}] ${r.name}`,
    sub: `차이 ${signedWonT(r.diff)}${r.why ? ` · ${r.why}` : ""}${billed.has(r.code) ? ` · ${billed.get(r.code)!.text}` : ""} · 인트라넷 이익 ${wonT(r.iProfit)} · 장부 이익 ${wonT(r.bProfit)}`,
    acts: [{ label: "근거 보기", hash: `#own/gap-${encodeURIComponent(r.id)}`, pri: true }] }));
}
const LV: Record<string, number> = { 주의: 0, 확인: 1, 참고: 2 };

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const mdw = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${WD[new Date(s + "T00:00:00Z").getUTCDay()]})`;

export type TodayGroup = "오늘" | "이번 주" | "나중";
/** 묶음: 기한이 있으면 기한으로, 없으면 급한 정도로. */
export function groupOf(x: Pick<TodayItem, "due" | "level">, today: string): TodayGroup {
  const dow = weekdayOf(today) || 7, weekEnd = isoAddDays(today, 7 - dow);   // 이번 주 일요일까지
  if (x.due) return x.due <= today ? "오늘" : x.due <= weekEnd ? "이번 주" : "나중";
  return x.level === "주의" ? "오늘" : x.level === "확인" ? "이번 주" : "나중";
}

export function sortToday(items: TodayItem[], today: string) {
  const order: TodayGroup[] = ["오늘", "이번 주", "나중"];
  return order.map((g) => ({ g, rows: items.filter((x) => groupOf(x, today) === g)
    .sort((a, b) => (a.due ?? "9999") .localeCompare(b.due ?? "9999") || LV[a.level ?? "확인"]! - LV[b.level ?? "확인"]!) })).filter((x) => x.rows.length);
}

/** 「확인할 것」 한 목록: 묶음 머리 줄(이름·건수·묶음 설명) 아래 그 묶음 줄들. 묶음 안은 프로젝트 차이·계산서 미발행은 금액 큰 순, 나머지는 급한 순.
 *  notes: 묶음 머리 설명, 이미 이스케이프한 HTML(링크를 담으므로 그대로 넣는다).
 *  page·per: 쪽 나누기(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」, per=0 이면 나누지 않음). 쪽 첫 줄이 묶음 중간이면 머리를 다시 단다. */
export function renderToday(items: TodayItem[], today: string, doneToday: number, page = 0, per: number | readonly number[] = 0, notes: Partial<Record<HomeGroup, string>> = {}): string {
  const dueCell = (x: TodayItem) => {
    if (!x.due) return x.level === "주의" ? `<span class="today-late" title="주의">오늘</span>` : x.level === "참고" ? `<span title="참고">-</span>` : `<span title="확인">이번 주</span>`;
    if (x.due < today) return `<span class="today-late">${mdw(x.due)} 지남</span>`;
    if (x.due === today) return `<span class="today-late">오늘</span>`;
    return `${mdw(x.due)}까지`;
  };
  const act = (a: TodayAct) => a.fix ? `<button type="button" class="btn sm pri" data-todo-fix="${esc(a.fix)}">${esc(a.label)}</button>`
    : a.own ? `<button type="button" class="btn sm${a.pri ? " pri" : ""}" data-own-act="${a.own.act}" data-key="${esc(a.own.key)}" data-sig="${esc(a.own.sig ?? "")}" data-todo="${esc(a.own.todo ?? "")}"${a.off ? " disabled" : ""}>${esc(a.label)}</button>`
    : a.todo ? `<button type="button" class="btn sm${a.pri === false ? "" : " pri"}" data-todo-done="${esc(a.todo)}"${a.todoHow ? ` data-how="${a.todoHow}"` : ""}>${esc(a.label)}</button>`
    : a.link ? `<a class="today-link" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`
    : `<a class="btn sm${a.pri ? " pri" : ""}" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`;
  const row = (x: TodayItem, off = false) => `<tr${off ? ` class="${PAGE_OFF}"` : ""}><td class="today-t"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</td><td class="today-d">${dueCell(x)}</td><td class="today-a">${x.acts.map(act).join("")}</td></tr>`;
  const groups = homeGroups(items, today);
  const head = (g: HomeGroup, n: number, cont: boolean, off = false, screenOnly = false) => `<tr class="today-g${off ? ` ${PAGE_OFF}` : ""}${screenOnly ? " no-print" : ""}" data-tg="${esc(g)}"><th colspan="3">${esc(g)} <b>${cnt(n)}건</b>${cont ? " <small>이어서</small>" : ""}${notes[g] ? `<span class="today-gn">${notes[g]}</span>` : ""}</th></tr>`;
  const flat = groups.flatMap((x) => x.rows.map((r) => ({ g: x.g, n: x.rows.length, r })));
  // per: 한 쪽 줄 수, 또는 쪽마다 첫 줄 번호(cutPages, 잰 높이로 나눈 것)
  const cuts = typeof per === "number" ? (per > 0 ? Array.from({ length: Math.max(1, Math.ceil(flat.length / per)) }, (_, i) => i * per) : [0]) : per.length ? per : [0];
  const pages = cuts.length, pg = Math.min(Math.max(0, page), pages - 1);
  // 모든 줄을 그리고 다른 쪽 줄만 화면에서 숨긴다(pg-off, 인쇄 = 모든 줄, 사용자 카드 Q9). 쪽 첫 줄이 묶음 가운데면 화면에만 「이어서」 머리(no-print).
  const a = cuts[pg]!, b = cuts[pg + 1] ?? flat.length;
  let body = "";
  flat.forEach((x, i) => {
    const off = i < a || i >= b;
    if (i === 0 || flat[i - 1]!.g !== x.g) body += head(x.g, x.n, false, off);
    if (i === a && i > 0 && flat[i - 1]!.g === x.g) body += head(x.g, x.n, true, false, true);
    body += row(x.r, off);
  });
  if (!body) body = `<tr><td colspan="3" class="meta">지금 확인할 것이 없습니다.</td></tr>`;
  const pager = pages > 1 ? `<nav class="ft-pager today-pager" aria-label="쪽"><button type="button" class="tool-btn" data-tpg="${pg - 1}"${pg ? "" : " disabled"}>‹ 이전</button><span class="ft-pn">${pagerText(pg, pages, cuts[pg]!, cuts[pg + 1] ?? flat.length, flat.length)}</span><button type="button" class="tool-btn" data-tpg="${pg + 1}"${pg < pages - 1 ? "" : " disabled"}>다음 ›</button></nav>` : "";
  return `<section class="today" id="today-box"><div class="today-h"><h2>확인할 것 <small>한 목록 · 처리하면 빠짐</small></h2>${doneToday ? `<span class="today-done">오늘 끝낸 일 ${cnt(doneToday)}건</span>` : ""}</div>
<div class="today-scroll"><table class="today-tbl"><thead><tr><th>무엇</th><th>기한</th><th class="today-a">처리</th></tr></thead><tbody>${body}</tbody></table>${pager}</div></section>`;
}
/** 묶음별 줄(빈 묶음은 뺌). 위 3단계 칸의 「묶음별 건수」도 이것으로 센다. */
export function homeGroups(items: TodayItem[], today: string): { g: HomeGroup; rows: TodayItem[] }[] {
  const byAmt = (g: HomeGroup) => g === "프로젝트 차이" || g === "계산서 미발행";
  return HOME_GROUPS.map((g) => {
    const xs = items.filter((x) => groupKey(x) === g);
    return { g, rows: byAmt(g) ? [...xs].sort((a, b) => (b.amt ?? 0) - (a.amt ?? 0)) : sortToday(xs, today).flatMap((x) => x.rows) };
  }).filter((x) => x.rows.length);
}

/** 본인 확인표 「확인할 것」의 ref → 종류·단추 이름. */
export function adviceKind(ref: string): { kind: TodayKind; act: string } {
  if (ref === "mincash") return { kind: "자금", act: "입력" };
  if (/^ar/.test(ref)) return { kind: "미수", act: "근거 보기" };
  if (/^(fw-|req|ap|pay|acct)/.test(ref)) return { kind: "자금", act: "근거 보기" };
  if (ref === "o-check" || ref.startsWith("chk-")) return { kind: "점검", act: "해당 행 보기" };
  if (ref.startsWith("proj-")) return { kind: "손익·프로젝트", act: "프로젝트 보기" };
  if (ref === "o-advice") return { kind: "기타", act: "보기" };
  return { kind: "손익·프로젝트", act: "근거 보기" };
}

/** 본인 확인표 「확인할 것」(model.advice)을 첫 화면 줄로. 판단 보류 줄은 다시 모으기 단추. invoiced = 「계산서 미발행」에 오른 프로젝트 코드. */
export function adviceTodos(m: ReportModel | null | undefined, today: string): { items: TodayItem[]; invoiced: Set<string> } {
  const invoiced = new Set<string>(), gapCodes = new Set(gapRows(gapToJudge(m)).map((r) => r.code));
  const items = (m?.advice ?? []).flatMap((a, i): TodayItem | TodayItem[] => {
    const inv = a.ref.startsWith("inv-") ? m!.monthSales.invoicesDue.find((x) => `inv-${x.id}` === a.ref) : undefined;
    // 모자란 금액이 모두 다른 곳에 있으면 미발행이 아니다: 프로젝트 차이 줄이 같은 일을 말하면 그 줄 하나로 둔다.
    if (inv?.billed?.all) return gapCodes.has(inv.code) ? [] : invoiceTodo(inv, a.ref, today);
    if (inv) { invoiced.add(inv.code); return invoiceTodo(inv, a.ref, today); }
    if (a.ref.startsWith("hold-")) return { id: a.ref, kind: "점검", title: a.text, level: "주의", acts: [{ label: "지금 모으기", own: { act: "collect", key: "" }, pri: true }, { label: "수집 자료 보기", hash: "#data/sources", link: true }] };
    const k = adviceKind(a.ref);
    return { id: `adv${i}`, kind: k.kind, title: a.text, level: a.level ?? "확인", acts: [{ label: k.act, hash: `#own/${a.ref}`, pri: true }] };
  });
  return { items, invoiced };
}
/** 프로젝트 차이로 판단할 것. 기대는 자료(분개장·인트라넷 프로젝트·지급 요청)가 보류면 판단하지 않는다(null). */
export const gapToJudge = (m: ReportModel | null | undefined): ProfitGapModel | null => (m && !heldBy("gap", m.holds ?? []).length ? m.profitGap ?? null : null);
/** 보류한 점검의 줄은 첫 화면에 내지 않는다. 다시 모으기·파일 업로드 줄은 자료를 새로 받는 일이라 남긴다. */
export const heldCheck = (c: Pick<Check, "held">, row: Record<string, unknown>): boolean => !!c.held && !row._collect && !row._upload;

/** 화면 붙이기: 쪽 넘기기·「끝내기」(일지 서랍)는 여기서 받는다. 한 쪽 줄 수 = 지금 화면에 다 들어가는 줄 수(그려 보고 잰다). */
export function mountToday(el: HTMLElement, onFinishTodo: (id: string, how?: "part" | "cont") => void, onFix?: (kindKey: string) => void, onOwn?: (a: TodayOwnAct) => void) {
  let page = 0, cuts: number[] = [0], last: { items: TodayItem[]; today: string; done: number; notes: Partial<Record<HomeGroup, string>> } = { items: [], today: "", done: 0, notes: {} };
  const draw = () => {
    if (!last.today) { el.innerHTML = ""; return; }
    el.innerHTML = renderToday(last.items, last.today, last.done, 0, 0, last.notes);
    const sc = el.querySelector<HTMLElement>(".today-scroll");
    cuts = [0];
    if (sc && sc.clientHeight > 0 && sc.scrollHeight > sc.clientHeight + 4) {
      // 다 그려 보고 줄마다 높이를 잰 뒤, 표 머리·쪽 넘김 줄 몫을 뺀 높이에 들어가는 만큼씩 나눈다(묶음 머리 줄도 잰 높이로).
      const heads: Record<string, number> = {}, rows: { g: string; h: number }[] = [];
      let g = "";
      for (const tr of Array.from(el.querySelectorAll<HTMLElement>(".today-tbl tbody tr"))) {
        const h = tr.getBoundingClientRect().height;
        if (tr.classList.contains("today-g")) { g = tr.dataset.tg ?? ""; heads[g] = h; } else rows.push({ g, h });
      }
      const thead = el.querySelector<HTMLElement>(".today-tbl thead")?.getBoundingClientRect().height ?? 0;
      cuts = cutPages(rows, (x) => heads[x] ?? 32, sc.clientHeight - thead - 48);
      page = Math.min(page, cuts.length - 1);
      el.innerHTML = renderToday(last.items, last.today, last.done, page, cuts, last.notes);
    }
  };
  let seen = 0;
  if (typeof ResizeObserver === "function") new ResizeObserver(() => { const h = el.clientHeight; if (h && h !== seen) { seen = h; draw(); } }).observe(el);
  el.addEventListener("click", (e: Event) => {
    const t = e.target as HTMLElement, d = t.closest<HTMLElement>("[data-todo-done]"), x = t.closest<HTMLElement>("[data-todo-fix]"), o = t.closest<HTMLButtonElement>("[data-own-act]");
    const p = t.closest<HTMLElement>("[data-tpg]");
    if (o) { if (o.dataset.ownAct === "seen" || o.dataset.ownAct === "todo") o.disabled = true; onOwn?.({ act: o.dataset.ownAct as TodayOwnAct["act"], key: o.dataset.key ?? "", sig: o.dataset.sig ?? "", todo: o.dataset.todo ?? "" }); }
    else if (p) { page = Number(p.dataset.tpg); draw(); }
    else if (x) onFix?.(x.dataset.todoFix!);
    else if (d) onFinishTodo(d.dataset.todoDone!, (d.dataset.how as "part" | "cont" | undefined) || undefined);
  });
  return {
    show(items: TodayItem[], today: string, done: number, notes: Partial<Record<HomeGroup, string>> = {}) { last = { items, today, done, notes }; draw(); },
    /** 그 묶음이 시작하는 쪽으로(위 3단계 칸에서). */
    goGroup(g?: string) {
      g ??= homeGroups(last.items, last.today)[0]?.g;
      if (!g) return;
      if (cuts.length < 2) { el.querySelector(`[data-tg="${CSS.escape(g)}"]`)?.scrollIntoView({ block: "start" }); return; }
      const i = homeGroups(last.items, last.today).flatMap((x) => x.rows.map(() => x.g)).indexOf(g as HomeGroup);
      if (i >= 0) { page = cuts.filter((c) => c <= i).length - 1; draw(); }
    },
  };
}

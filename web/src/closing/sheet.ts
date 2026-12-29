// 결산·세금 화면(시안 승인 2026-12-28): 위에서 서류를 고르면 재무제표·결산표 모양의 표가 나오고, 줄을 누르면 까닭과 쓴 값이 바로 아래 펴진다.
// 여기서는 배치와 움직임만 한다. 줄과 금액은 docs.ts(결산 모델을 읽기만), 고치는 칸은 「정한 값」 한 장(values.ts·valuesview.ts)에만 있다.
import { say, sayHtml } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { amt, cnt } from "../calc/money";
import { caret, lowerTable, pair, revealInSheet } from "../report/sheet";
import { stabReveal } from "../secTabs";
import type { ClosingModel } from "./build";
import { closingDocs, docNeeds, type Cell, type ClosingDoc, type ClosingView, type DocCol, type DocLine, type DocPane } from "./docs";
import { qField } from "./field";
import type { ValueItem } from "./values";
import { showNumber } from "./values";
import { valuesHtml, valuesTools, type ValuesView } from "./valuesview";
import { yearWords } from "./yearwords";
import { PARTS, selfCheckHtml, shortTitle, type Part } from "./view";

export const SHEET_ID = "closing-sheet";
/** values = 정한 값 목록, vals.on = 지금 「정한 값」을 보는 중. */
export interface SheetView extends ClosingView { values?: ValueItem[]; vals?: ValuesView & { on?: boolean } }

// ───────── 그리기 ─────────

/** 화면 글: 줄바꿈(\n)은 한 줄씩, 날짜는 가운데서 갈리지 않게, 좁은 화면에서는 가운뎃점 뒤에서 줄을 바꿔도 되게. */
const shown = (t: string): string => { const x = esc(t).replace(/\d{4}-\d{2}-\d{2}/g, '<span class="nb">$&</span>').replace(/·(?=\S)/g, "·<wbr>"); return x.includes("\n") ? x.split("\n").map((l) => `<span class="ln">${l}</span>`).join("") : x; };
const cell = (v: Cell | undefined, c: DocCol): string => {
  const x = c.cls?.split(" ").includes("x"), neg = typeof v === "number" && v < 0;
  return `<td class="${x ? "" : "n "}${c.cls ?? ""}${neg ? " neg" : ""}" data-l="${esc(c.name)}">${v == null || v === "" ? "—" : typeof v === "number" ? amt(v) : shown(v)}</td>`;
};
/** 줄에 쓴 정한 값: 「이름: 지금 값」, 누르면 정한 값의 그 줄로. */
function useHtml(keys: string[] | undefined, by: Map<string, ValueItem>): string {
  const xs = (keys ?? []).flatMap((k) => by.get(k) ?? []);
  const now = (v: ValueItem) => (v.value ? (v.options?.find(([k]) => k === v.value)?.[1] ?? (v.kind === "number" ? `${showNumber(v.key, v.value)}${v.unit}` : v.value)) : v.sys || "안 정함");
  return xs.length ? `<p class="us"><b>쓴 값</b>${xs.map((v) => `<a href="#closing/vals/${encodeURIComponent(v.key)}">${esc(v.name)}: ${esc(now(v))}</a>`).join("")}</p>` : "";
}
function lineHtml(l: DocLine, cols: DocCol[], by: Map<string, ValueItem>): string {
  const body = (l.body ?? "") + useHtml(l.use, by), cls = `${l.kind ? `fs-${l.kind}` : "fs-n"}${l.need ? " nd" : ""}`, note = l.need ?? l.tip;
  const name = (label: string) => `<td>${label}${note ? `<small>${say(note)}</small>` : ""}</td>${cols.map((c, i) => cell(l.v[i], c)).join("")}`;
  return body ? pair(l.id, name(caret(shown(l.name), l.id)), cols.length + 1, `<div class="cs-calc cl-x">${body}</div>`, "", cls) : `<tr class="${cls}" id="${l.id}">${name(shown(l.name))}</tr>`;
}
/** 칸 너비 이름만: m0 휴대폰에서 숨김 · wn 세율 구간 · wt 글이 긴 칸. */
const widthOf = (c: DocCol) => { const w = (c.cls ?? "").split(" ").filter((x) => ["m0", "wn", "wt"].includes(x)).join(" "); return w && ` class="${w}"`; };
function paneHtml(p: DocPane, by: Map<string, ValueItem>): string {
  return `<section${p.wide ? ` class="w2"` : ""}><h3>${esc(p.title)}${p.noUnit ? "" : "<small>단위: 원</small>"}</h3><p class="tip">${say(p.tip)}</p><table class="fs"><colgroup><col>${p.cols.map((c) => `<col${widthOf(c)}>`).join("")}</colgroup><thead><tr><th>항목</th>${p.cols.map((c) => `<th class="${c.cls?.split(" ").includes("x") ? "" : "n "}${c.cls ?? ""}">${esc(c.name)}${c.small ? `<small>${esc(c.small)}</small>` : ""}</th>`).join("")}</tr></thead><tbody>${p.lines.map((l) => lineHtml(l, p.cols, by)).join("") || `<tr><td colspan="${p.cols.length + 1}">표에 적을 줄이 없습니다.</td></tr>`}</tbody></table></section>`;
}
const moreHtml = (xs: DocLine[], by: Map<string, ValueItem>) => (xs.length ? `<section class="w2 fs-more"><h3>함께 볼 자료</h3><p class="tip">표에 줄로 들어가지 않는 계산과 목록입니다.</p><table class="fs"><tbody>${xs.map((l) => lineHtml(l, [], by)).join("")}</tbody></table></section>` : "");

export function renderClosing(m: ClosingModel, v: SheetView = {}): string {
  const part = v.part ?? "tax", on = !!v.vals?.on, docs = closingDocs(m, v), words = m.st.year === m.todayYear ? undefined : (t: string) => yearWords(t, m.st.year),
    values = words ? (v.values ?? []).map((x) => ({ ...x, name: words(x.name), sys: words(x.sys), eff: words(x.eff), q: words(x.q) })) : v.values ?? [], by = new Map(values.map((x) => [x.key, x]));
  const bad = m.selfCheck.filter((c) => c.status !== "ok").length, warn = m.hasOpening ? "" : "초기이월 자료가 없어 재무상태(현금·매출채권·차입금·선납세금)와 신용평가 비율이 맞지 않습니다.";
  // 메뉴 옆 표시가 읽는 수 = 노란 줄 수(서류의 줄 + 표 아래 점검 줄)
  const checkNeed = bad > 0 || !!warn, needs = PARTS.reduce((n, [p]) => n + docNeeds(docs[p]).length, checkNeed ? 1 : 0);
  const years = qField({ key: "closingYear", label: "결산할 해", options: m.years.filter((y) => m.yearPicked || y !== m.st.year).map((y) => [String(y), `${y}년 결산`] as const), empty: m.yearPicked ? "자동으로 고르기" : `${m.st.year}년 결산`, value: m.yearPicked ? String(m.st.year) : null });
  // 고른 해는 저장돼 다음 해에도 남는다: 자동으로 고를 해와 다르면 알리고 한 번에 되돌린다(칸을 비워 저장, closing/ui.ts).
  const kept = m.yearPicked && m.autoYear !== null && m.autoYear !== m.st.year ? `<span class="year-kept">직접 고른 ${m.st.year}년입니다.</span><button type="button" class="btn" data-year-auto>${m.autoYear}년으로 되돌리기</button>` : "";
  const size = m.sme ? "중소기업으로 계산했습니다." : "일반 기업으로 계산했습니다(매출이 중소기업 기준을 넘거나 계열사라고 답함).";
  const foot = lowerTable([{ x: "cl-check", label: "결산 숫자 점검", nd: checkNeed, text: `${bad ? `${cnt(m.selfCheck.length)}가지 가운데 ${cnt(bad)}가지를 확인해야 합니다.` : `${cnt(m.selfCheck.length)}가지가 모두 맞습니다.`} ${size}`,
    body: `${selfCheckHtml(m)}${warn ? `<p class="tool-warn">${warn}</p>` : ""}<p class="meta">${size} 장부로 셀 수 있는 것만 반영한 추정값이라 신고 전에 세무사 확인이 필요합니다.</p>` }]);
  const title = (d: ClosingDoc) => `<div data-part-head="${d.part}"${on || d.part !== part ? " hidden" : ""}><h2>${esc(d.say)}</h2><p>${say(d.sub)}</p></div>`;
  const side = `<div class="seg menu-seg" role="group" aria-label="보는 화면"><a class="seg-btn" href="#closing/${part}" data-side="docs"${on ? "" : ' aria-current="true"'}>결과와 계산</a><a class="seg-btn" href="#closing/vals" data-side="vals"${on ? ' aria-current="true"' : ""}>정한 값</a></div>`;
  const pick = PARTS.map(([p]) => { const n = docNeeds(docs[p]).length; return `<button type="button" data-part="${p}" aria-pressed="${p === part}"${n ? ` title="확인할 것 ${cnt(n)}가지"` : ""}>${esc(docs[p].name)}${n ? `<span class="nd-n">${cnt(n)}</span>` : ""}</button>`; }).join("");
  const miss = values.filter((x) => x.need).length;
  return `<div class="closing" data-needs="${needs}" data-year="${m.st.year}"><section class="doc-sec sheet-box" id="${SHEET_ID}" data-fit-root>
<header><div class="cs-t">${PARTS.map(([p]) => title(docs[p])).join("")}<div data-part-head="vals"${on ? "" : " hidden"}><h2>결산·세금에 쓰는 정한 값</h2><p>${sayHtml(`고르면 바로 저장합니다. 결산·세금 계산이 쓰는 값은 모두 여기에 있습니다.${miss ? `\n답하지 않은 값이 ${cnt(miss)}개 있습니다.` : ""}`)}</p></div></div>
<div class="cs-go no-print"><form class="closing-form cs-pick year">${kept}${years}</form>${side}</div></header>
<div data-docs${on ? " hidden" : ""}><nav class="docs no-print" aria-label="서류 고르기">${pick}</nav>${PARTS.map(([p]) => `<div data-part-body="${p}"${p === part ? "" : " hidden"}><div class="sheets">${docs[p].panes.map((x) => paneHtml(x, by)).join("")}${moreHtml(docs[p].more, by)}</div><!--/${p}--></div>`).join("")}${foot}</div>
<div data-vals${on ? "" : " hidden"}><div class="vl-tools no-print">${valuesTools()}</div>${valuesHtml(values, { warnings: m.shareholderWarnings, words, ...v.vals })}</div></section></div>`;
}

// ───────── 움직임 ─────────

/** 고른 서류 이름이 보이게(휴대폰에서는 이름 줄이 옆으로 길다). */
export function showPick(root: ParentNode): void {
  const nav = root.querySelector<HTMLElement>("nav.docs"), on = nav?.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (nav && on) nav.scrollLeft += on.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - on.offsetWidth) / 2;
}
/** 서류 하나, 또는 「정한 값」을 보인다. */
export function showPart(root: ParentNode, to: Part | "vals"): void {
  const vals = to === "vals", all = <T extends HTMLElement>(q: string) => Array.from(root.querySelectorAll<T>(q));
  all("[data-docs]").forEach((e) => { e.hidden = vals; });
  all("[data-vals]").forEach((e) => { e.hidden = !vals; });
  all("[data-part-head]").forEach((e) => { e.hidden = e.dataset.partHead !== to; });
  all("[data-side]").forEach((e) => { if ((e.dataset.side === "vals") === vals) e.setAttribute("aria-current", "true"); else e.removeAttribute("aria-current"); });
  if (vals) return;
  all("[data-part-body]").forEach((e) => { e.hidden = e.dataset.partBody !== to; });
  all("button[data-part]").forEach((e) => e.setAttribute("aria-pressed", String(e.dataset.part === to)));
  all<HTMLAnchorElement>('[data-side="docs"]').forEach((e) => { e.href = `#closing/${to}`; });
  showPick(root);
}
const headName = (h: Element) => (h as HTMLElement).dataset.sec || shortTitle(h.textContent!.trim());
/** 서류 안에서 이름으로 찾아갈 수 있는 곳: 줄 이름과 그 안의 제목(같은 이름은 앞의 것). 찾기 상자와 주소가 함께 쓴다. */
export function placesIn(root: ParentNode, part: Part): { name: string; el: HTMLElement }[] {
  const body = root.querySelector(`[data-part-body="${part}"]`), seen = new Set<string>();
  const all = body ? [".fs > tbody > tr:not(.xr) > td:first-child", "[data-tab]", "h3, h4[data-sec]"].flatMap((q) => Array.from(body.querySelectorAll<HTMLElement>(q))) : [];
  const nameOf = (el: HTMLElement) => (el.matches("td") ? (el.querySelector(".cs-b")?.textContent ?? el.firstChild?.textContent ?? "").trim() : el.dataset.tab ?? (el.parentElement?.closest(".sheets > section") === el.parentElement ? el.firstChild!.textContent!.trim() : headName(el)));
  return all.map((el) => ({ name: nameOf(el), el })).filter((x) => x.name && !seen.has(x.name) && seen.add(x.name));
}
/** #closing/<서류>/<id 또는 이름> → 그 줄과 작은 탭을 편다. 찾았으면 그 칸. */
export function openPlace(root: ParentNode, part: Part, name: string): HTMLElement | null {
  const body = root.querySelector<HTMLElement>(`[data-part-body="${part}"]`);
  const to = body?.querySelector<HTMLElement>(`#${CSS.escape(name)}, tr[data-x="${CSS.escape(name)}"]`) ?? placesIn(root, part).find((x) => x.name === name)?.el ?? null;
  if (!to) return null;
  const row = to.closest<HTMLElement>("tr[data-x]");
  revealInSheet(row ? (row.nextElementSibling!.firstElementChild as HTMLElement) : to);
  stabReveal(to);
  return row ?? (to.offsetParent === null ? (to.closest<HTMLElement>("tr.xr")?.previousElementSibling as HTMLElement | null) : to) ?? to;   // 줄 이름과 같아 감춘 제목이면 그 줄로
}

// 표 한 장 화면의 인쇄. 손익·세금 네 화면은 단추로 고르는 창(시안 승인 2026-12-28): 지금 보는 것만·골라서·전부를 종이 모양으로 미리 보고 인쇄한다. 항목마다 새 장에서 시작한다.
// 숫자를 다시 셈하거나 표를 따로 만들지 않는다: 화면에 그려진 표(결산 서류 .fs · 표 한 장 .csh)의 줄을 그대로 읽어 종이로 옮긴다. 짧은 뜻·확인할 것·펼친 내역은 화면에만 있다.
// 표 읽기는 readTable.ts(엑셀 받기와 같은 것). 자금·프로젝트·거래처·할 일 화면의 「인쇄」 단추와 브라우저의 인쇄(Ctrl+P)는 보이는 표를 바로 같은 종이로 낸다(layScreen, 2026-12-29).
// 종이 모양은 styles/18-print-sheet.css, 인쇄는 closing/printsheet.ts 한 길.
import { cnt } from "./calc/money";
import { laySheet, printSheet } from "./closing/printsheet";
import { PARTS } from "./closing/view";
import { SHEET_ID as COST } from "./costs/sheet";
import { escapeHtmlValue as esc } from "./escape";
import { nameOf, readScreen, readSheet, readTable, type PaperDoc, type PaperTable } from "./readTable";
import { SHEET_ID as WATCH } from "./watch/sheet";

// ───────── 고를 것 ─────────

export interface PrintItem { id: string; name: string }
export const GROUPS: readonly { name: string; items: readonly PrintItem[] }[] = [
  { name: "손익", items: [{ id: "pl", name: "월별 손익" }, { id: "cost", name: "비용표" }] },
  { name: "결산·세금", items: PARTS.map(([id, name]) => ({ id, name })) },
  { name: "살핌", items: [{ id: "watch", name: "경영 살핌" }] },
];
const ITEMS = GROUPS.flatMap((g) => g.items);
export const ALL_IDS: readonly string[] = ITEMS.map((i) => i.id);
export const presetOf = (picked: readonly string[], now: string): "one" | "all" | null =>
  picked.length === ALL_IDS.length ? "all" : picked.length === 1 && picked[0] === now ? "one" : null;

// ───────── 종이 ─────────

const td = (v: string, x: boolean, none: string) => `<td class="${x ? "x" : "n"}">${esc(v || none)}</td>`;
export const paperTable = (t: PaperTable): string =>
  `<table><thead><tr><th>${esc(t.first ?? "")}</th>${t.cols.map((c) => `<th class="${c.x ? "x" : "n"}">${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => !r.cells.length ? `<tr><td colspan="${t.cols.length + 1}">${esc(r.name)}</td></tr>` :
    `<tr${r.kind ? ` class="${r.kind}"` : ""}><td>${esc(r.name)}</td>${t.cols.map((c, i) => td(r.cells[i] ?? "", c.x, t.blank ? "" : "—")).join("")}</tr>`).join("")}</tbody></table>`;

/** 숫자 칸이 여섯을 넘거나, 글 칸이 셋을 넘거나(이름 칸까지 넷), 숫자 다섯에 글까지 있으면 세로 종이에서 금액이 붙거나 글이 잘린다. */
const isWide = (t: PaperTable) => { const x = t.cols.filter((c) => c.x).length, n = t.cols.length - x; return n > 6 || x >= 3 || (n >= 5 && x > 0); };
/** 항목 하나의 종이(아직 쪽으로 나누기 전. 쪽 번호 자리는 미리 채워 두어야 본문 높이가 나중에 줄지 않는다). date = 「2026-12-28」. */
export function sheetHtml(d: PaperDoc, date: string): string {
  const wide = d.tables.some(isWide), many = d.tables.length > 1;
  return `<article class="paper-a4${wide ? " paper-wide" : ""}"><h1>${esc(d.name)}</h1><div class="paper-info"><span>${date} 기준${d.note ? `, ${esc(d.note)}` : ""}</span><span>${d.tables.some((t) => t.unit) ? "단위: 원" : ""}</span></div>
<div class="paper-body">${d.tables.map((t) => `<section>${many ? `<h2>${esc(t.title)}</h2>` : ""}${paperTable(t)}</section>`).join("")}</div>
<footer><span>${d.est ? "세무사 확인 전 예상 금액" : ""}</span><span data-page>1 / 1쪽</span></footer></article>`;
}

// ───────── 화면의 항목 읽기 ─────────

function readDoc(closing: ParentNode, item: PrintItem): PaperDoc | null {
  const xs = Array.from(closing.querySelectorAll<HTMLElement>(`[data-part-body="${item.id}"] > .sheets > section:not(.fs-more)`));
  const tables = xs.flatMap((s) => { const t = s.querySelector<HTMLTableElement>("table.fs"), h = s.querySelector("h3"); return t && h ? [readTable(t, nameOf(h), !!h.querySelector("small"), "")] : []; });
  // 결산할 해는 기준일의 해와 다를 수 있다(1~5월에 고르는 작년 결산). 화면은 위의 고르기에 해가 있지만 종이에는 없어 따로 적는다.
  const year = closing.querySelector<HTMLElement>("[data-year]")!.dataset.year;
  return tables.length ? { name: item.name, est: item.id !== "law", note: `${year}년 결산`, tables } : null;
}

export interface PrintHost {
  /** 지금 보는 항목. */ now(): string;
  /** 「2026-12-28」 */ today(): string;
  /** 월별 손익 표(월간 보고와 같은 모델로 그린 것). 아직 계산 전이면 null. */ pl(): HTMLElement | null;
}
function read(item: PrintItem, host: PrintHost): PaperDoc | null {
  if (item.id === "pl") { const b = host.pl(); return b && readSheet(b, item.name, true, false); }
  if (item.id === "cost" || item.id === "watch") { const b = document.getElementById(item.id === "cost" ? COST : WATCH); return b && readSheet(b, item.name, false, item.id === "watch"); }
  return readDoc(document.getElementById("closing")!, item);
}

// ───────── 쪽 나누기 ─────────

/** 한 장을 넘는 서류를 다음 장으로 잇는다. 표가 새 장 하나에 다 들어가면 통째로 넘기고, 아니면 줄에서 끊어 머리줄을 다시 적는다. */
function paginate(box: HTMLElement): void {
  for (let page = box.querySelector<HTMLElement>(".paper-a4"); page; page = page.nextElementSibling as HTMLElement | null) {
    const body = page.querySelector<HTMLElement>(".paper-body")!, end = () => body.getBoundingClientRect().bottom - 1;
    const over = Array.from(body.children).find((s) => s.getBoundingClientRect().bottom > end());
    if (!over) continue;
    const next = page.cloneNode(true) as HTMLElement, to = next.querySelector<HTMLElement>(".paper-body")!;
    to.replaceChildren();
    const rest: Element[] = [];
    for (let s = over.nextElementSibling; s; s = s.nextElementSibling) rest.push(s);
    const fits = over.getBoundingClientRect().height <= body.getBoundingClientRect().height, rows = Array.from(over.querySelectorAll("tbody > tr")), at = rows.findIndex((r) => r.getBoundingClientRect().bottom > end());
    if (over.previousElementSibling && (fits || at < 3)) to.append(over);
    else if (at > 0) {
      const cont = over.cloneNode(true) as HTMLElement, h = cont.querySelector("h2");
      if (h) h.textContent += " (이어서)";
      const tail = cont.querySelector("tbody")!;
      tail.replaceChildren(...rows.slice(at));
      // 줄을 떼면 칸 너비가 다시 나뉘어 남은 줄이 더 길어질 수 있다: 이 장에 들어갈 때까지 끝줄을 더 넘긴다.
      for (let i = at - 1; i > 0 && over.getBoundingClientRect().bottom > end(); i--) tail.prepend(rows[i]!);
      to.append(cont);
    } else if (!rest.length) continue;   // 한 줄이 한 장보다 큰 일은 없다. 끝없이 돌지 않게 그대로 둔다.
    to.append(...rest);
    page.after(next);
  }
  const all = box.querySelectorAll<HTMLElement>("[data-page]");
  all.forEach((e, i) => { e.textContent = `${cnt(i + 1)} / ${cnt(all.length)}쪽`; });
}

// ───────── 창 ─────────

export function openPrintPick(host: PrintHost): void {
  const now = host.now(), docs = new Map(ITEMS.map((i) => [i.id, read(i, host)])), able = ALL_IDS.filter((id) => docs.get(id));
  let picked = able.filter((id) => id === now);
  const dlg = document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "pp-dialog" }));
  dlg.setAttribute("aria-label", "인쇄");
  dlg.innerHTML = `<header class="pp-head"><h2>인쇄</h2><button type="button" class="btn" data-pp-close>닫기</button><button type="button" class="btn primary" data-pp-go></button></header>
<div class="pp-pick"><div class="seg" role="group" aria-label="빠른 고르기"><button type="button" class="seg-btn" data-pp-set="one">지금 보는 것만</button><button type="button" class="seg-btn" data-pp-set="all">전부</button></div>
${GROUPS.map((g) => `<fieldset><legend>${g.name}</legend>${g.items.map((i) => `<label><input type="checkbox" value="${i.id}"${docs.get(i.id) ? "" : " disabled"}> ${i.name}${docs.get(i.id) ? "" : `<small>아직 계산 전</small>`}</label>`).join("")}</fieldset>`).join("")}</div>
<div class="pp-view" tabindex="0" aria-label="종이 미리보기"></div>`;
  const view = dlg.querySelector<HTMLElement>(".pp-view")!, go = dlg.querySelector<HTMLButtonElement>("[data-pp-go]")!;
  const draw = () => {
    view.innerHTML = able.filter((id) => picked.includes(id)).map((id) => sheetHtml(docs.get(id)!, host.today())).join("") || "<p>인쇄할 항목을 골라 주세요.</p>";
    paginate(view);
    // 처음 보이는 글자의 글꼴은 그린 뒤에 받는다. 받고 나면 줄바꿈이 달라져 종이를 넘을 수 있으니 다시 나눈다.
    if (document.fonts.status === "loading") void document.fonts.ready.then(() => { if (dlg.open) draw(); });
    const n = view.querySelectorAll(".paper-a4").length, on = picked.length === able.length ? "all" : presetOf(picked, now);
    go.textContent = `${cnt(n)}장 인쇄하기`; go.disabled = !n;
    dlg.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((c) => { c.checked = picked.includes(c.value); });
    dlg.querySelectorAll<HTMLElement>("[data-pp-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ppSet === on)));
  };
  dlg.addEventListener("change", (e) => { const c = e.target as HTMLInputElement; picked = c.checked ? [...picked, c.value] : picked.filter((x) => x !== c.value); draw(); });
  dlg.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, set = t.closest<HTMLElement>("[data-pp-set]")?.dataset.ppSet;
    if (set) { picked = set === "all" ? [...able] : able.filter((id) => id === now); draw(); }
    else if (t.closest("[data-pp-close]")) dlg.close();
    else if (t.closest("[data-pp-go]")) printSheet(view.innerHTML);
  });
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();   // 보인 뒤에야 줄 높이를 잴 수 있다
  draw();
}

// ───────── 브라우저의 인쇄(Ctrl+P) ─────────

/** 지금 보는 화면이 표 한 장이면 종이 모양으로 깔아 둔다(예전에는 화면 틀이 그대로 인쇄돼 까닭 칸이 잘렸다). 보고서·업무일지처럼 제 종이가 있는 화면은 건드리지 않는다.
 *  host = 손익·세금 네 화면일 때만: 인쇄 단추의 「지금 보는 것만」과 같은 종이. name = 화면 이름(shell.ts labelOf). */
export function layScreen(name: string, date: string, host: PrintHost | null): void {
  const open = document.querySelector<HTMLElement>(".pp-dialog[open] .pp-view");
  if (document.body.classList.contains("print-sheet-on") || (document.querySelector("dialog[open]") && !open)) return;
  if (open) { laySheet(open.innerHTML); return; }
  const item = host && ITEMS.find((i) => i.id === host.now()), doc = item ? read(item, host) : readScreen(name);
  if (doc) paginate(laySheet(sheetHtml(doc, date)));
}

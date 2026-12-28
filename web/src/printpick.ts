// 손익·세금 네 화면의 인쇄(시안 승인 2026-12-28): 지금 보는 것만·골라서·전부를 종이 모양으로 미리 보고 인쇄한다. 항목마다 새 장에서 시작한다.
// 숫자를 다시 셈하거나 표를 따로 만들지 않는다: 화면에 그려진 표(결산 서류 .fs · 표 한 장 .csh)의 줄을 그대로 읽어 종이로 옮긴다. 짧은 뜻·확인할 것·펼친 내역은 화면에만 있다.
// 종이 모양은 styles/18-print-sheet.css, 인쇄는 closing/printsheet.ts 한 길.
import { cnt } from "./calc/money";
import { printSheet } from "./closing/printsheet";
import { PARTS } from "./closing/view";
import { SHEET_ID as COST } from "./costs/sheet";
import { escapeHtmlValue as esc } from "./escape";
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

/** 줄 종류: h 굵은 이름 · d 딸린 줄 · t 중간 합계 · f 마지막 합계. */
type Kind = "" | "h" | "d" | "t" | "f";
/** x = 글 칸(숫자가 아님) */
export interface PaperTable { title: string; unit: boolean; first?: string; cols: { name: string; x: boolean }[]; rows: { name: string; kind: Kind; cells: string[] }[] }
/** est = 예상한 세금이 든 서류, note = 무엇으로 거른 표인지, 결산은 몇 년 결산인지. */
export interface PaperDoc { name: string; est: boolean; note?: string; tables: PaperTable[] }

const td = (v: string, x: boolean) => `<td class="${x ? "x" : "n"}">${esc(v || "—")}</td>`;
export const paperTable = (t: PaperTable): string =>
  `<table><thead><tr><th>${esc(t.first ?? "")}</th>${t.cols.map((c) => `<th class="${c.x ? "x" : "n"}">${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => !r.cells.length ? `<tr><td colspan="${t.cols.length + 1}">${esc(r.name)}</td></tr>` :
    `<tr${r.kind ? ` class="${r.kind}"` : ""}><td>${esc(r.name)}</td>${t.cols.map((c, i) => td(r.cells[i] ?? "", c.x)).join("")}</tr>`).join("")}</tbody></table>`;

/** 숫자 칸이 이보다 많으면 세로 종이에서 금액이 붙어 읽기 어렵다. */
const WIDE = 6;
/** 항목 하나의 종이(아직 쪽으로 나누기 전. 쪽 번호 자리는 미리 채워 두어야 본문 높이가 나중에 줄지 않는다). date = 「2026-12-28」. */
export function sheetHtml(d: PaperDoc, date: string): string {
  const wide = d.tables.some((t) => t.cols.filter((c) => !c.x).length > WIDE), many = d.tables.length > 1;
  return `<article class="paper-a4${wide ? " paper-wide" : ""}"><h1>${esc(d.name)}</h1><div class="paper-info"><span>${date} 기준${d.note ? `, ${esc(d.note)}` : ""}</span><span>${d.tables.some((t) => t.unit) ? "단위: 원" : ""}</span></div>
<div class="paper-body">${d.tables.map((t) => `<section>${many ? `<h2>${esc(t.title)}</h2>` : ""}${paperTable(t)}</section>`).join("")}</div>
<footer><span>${d.est ? "세무사 확인 전 예상 금액" : ""}</span><span data-page>1 / 1쪽</span></footer></article>`;
}

// ───────── 화면의 표 읽기 ─────────

const flat = (t: string) => t.replace(/\s+/g, " ").trim();
/** 칸의 글. 화면에서 한 줄씩 나눈 칸(.ln, 세율 구간)은 종이에서도 한 줄씩. */
const textOf = (e: Element | null | undefined): string => { const ln = Array.from(e?.querySelectorAll(".ln") ?? []); return ln.length ? ln.map((l) => flat(l.textContent ?? "")).join("\n") : flat(e?.textContent ?? ""); };
/** 이름 칸: 단추나 첫 글만(아래 짧은 뜻과 코드는 화면에만). */
function nameOf(cell: Element): string {
  const c = cell.cloneNode(true) as Element;
  c.querySelectorAll("small").forEach((s) => s.remove());
  return textOf(c);
}
/** 칸 이름과 그 옆 작은 글(「지금까지 1~11월」)은 사이를 띄운다. */
const headOf = (h: Element) => Array.from(h.childNodes, (n) => (n.textContent ?? "").trim()).filter(Boolean).join(" ");
function kindOf(tr: Element): Kind {
  for (const k of ["h", "d", "t", "f"] as const) if (tr.classList.contains(`fs-${k}`)) return k;
  return tr.matches(".sum, .ft-gh") ? "t" : tr.classList.contains("kid") ? "d" : "";
}
/** skip = 종이에 옮기지 않는 칸. 찾기로 거른 줄(ft-off)과 펼친 내역(xr)은 빼고, 접어 둔 묶음과 휴대폰에서 아직 안 편 줄은 넣는다. */
function readTable(table: HTMLTableElement, title: string, unit: boolean, skip: string): PaperTable {
  const heads = Array.from(table.tHead?.rows[0]?.cells ?? []), keep = heads.map((h, i) => (i > 0 && !(skip && h.matches(skip)) ? i : 0)).filter(Boolean);
  const rows = [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])].flatMap((b) => Array.from(b.rows)).filter((r) => !r.matches(".xr, .ft-off") && r.cells.length === heads.length);
  return {
    title, unit, first: heads[0] ? nameOf(heads[0]) : "",
    cols: keep.map((i) => ({ name: headOf(heads[i]!), x: !heads[i]!.matches(".n") })),
    // 줄이 없으면 화면에 적힌 안내 한 줄을 그대로 옮긴다
    rows: !rows.length && table.tBodies[0]?.rows[0] ? [{ name: textOf(table.tBodies[0].rows[0]), kind: "", cells: [] }] : rows.map((r) => ({ name: nameOf(r.cells[0]!), kind: kindOf(r), cells: keep.map((i) => textOf(r.cells[i])) })),
  };
}
const shown = (box: ParentNode, q: string) => Array.from(box.querySelectorAll<HTMLElement>(q)).filter((e) => { const p = e.closest<HTMLElement>("[data-span-pane]"); return !p || !p.hidden; });
/** 표 한 장(.sheet-box)에서 지금 고른 보기의 표. 고른 팀과 찾은 말도 적는다(적지 않으면 일부 금액을 전체로 읽는다). */
function readSheet(box: HTMLElement, item: PrintItem): PaperDoc | null {
  const table = (shown(box, "table.csh") as HTMLTableElement[]).find((t) => !t.matches(".csh-l"));
  if (!table) return null;
  const dept = shown(box, 'select[data-k="dept"]')[0] as HTMLSelectElement | undefined, find = shown(box, '.ft-find input')[0] as HTMLInputElement | undefined;
  const notes = [textOf(shown(box, ".cs-t h2")[0]), dept && dept.value !== "*" ? `${textOf(dept.selectedOptions[0])}만` : "", find?.value.trim() ? `「${find.value.trim()}」으로 찾은 줄만` : ""].filter(Boolean);
  const watch = item.id === "watch";
  return { name: item.name, est: item.id === "pl", note: notes.join(", "), tables: [readTable(table, item.name, !watch, watch ? "" : ".wy")] };
}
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
  if (item.id === "pl") { const b = host.pl(); return b && readSheet(b, item); }
  if (item.id === "cost" || item.id === "watch") { const b = document.getElementById(item.id === "cost" ? COST : WATCH); return b && readSheet(b, item); }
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

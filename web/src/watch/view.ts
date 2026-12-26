// 경영 살핌(8번째 메뉴, 2026-12-17 사용자 시안 「섞기」): 왼쪽 = 항목 요약 목록(시안 B), 오른쪽 = 고른 항목의 자세히 표 +
// 고른 줄의 「왜 늘었나」 원인 표(시안 C). 계산은 calc/watch.ts buildWatch 하나(이 파일은 그리기만, 새 합계를 만들지 않는다).
import { readWatchNotes, type NoteKind, type Watch, type WatchCol, type WatchDetail, type WatchNotes, type WatchRow, type WatchUnit } from "../calc/watch";
import { formKind, notesFormHtml, notesFromFields, notesProblems, readNotesFields, saveNotes, type NoteFields } from "./notesForm";
import { esc } from "../report/format";
import { refuseInput } from "../failNote";
import { amt, eok, pct, withUnit } from "../calc/money";
import { pageTable, partTabs, secTabs } from "../secTabs";

const tag = (f: string | null) => (f ? ` <span class="tag">${esc(f)}</span>` : "");

/** 단위별 꼴(모두 money.ts): 요약 목록의 원은 억·만(eok), 표 칸의 원은 원 단위(amt). %는 비율 값. */
export function unitText(v: number | null, unit: WatchUnit, where: "sum" | "cell"): string {
  if (unit === "원") return where === "sum" ? eok(v, "—") : amt(v, "—");
  if (unit === "%") return pct(v);
  return withUnit(v, unit, "—");
}
const cellText = (v: string | number | null, c: WatchCol) =>
  v === null ? "—" : typeof v === "string" || c.unit === null ? esc(String(v)) : unitText(v, c.unit, "cell");

/** 주의 표시 개수(메뉴 옆 「주의 N」). */
export const flagCount = (rows: readonly WatchRow[]) => rows.filter((r) => r.flag).length;

/** 왼쪽 요약 목록: 묶음(group) 머리줄 + 항목 줄. 줄을 누르면 #watch/<key>. */
export function listHtml(rows: readonly WatchRow[], sel: string | null): string {
  if (!rows.length) return `<p class="meta">위하고 분개장(올해·작년)을 수집하면 살필 항목이 나옵니다.</p>`;
  const groups = [...new Set(rows.map((r) => r.group))];
  const body = groups.map((g) => `<tr class="grp"><th colspan="4" scope="rowgroup">${esc(g)}</th></tr>` + rows.filter((r) => r.group === g).map((r) =>
    `<tr class="w-row pick${r.key === sel ? " is-sel" : ""}" data-w="${esc(r.key)}"><td class="c-name" title="${esc(r.label)}"><a href="#watch/${encodeURIComponent(r.key)}">${esc(r.label)}</a></td><td class="n">${unitText(r.now, r.unit, "sum")}</td><td class="n">${unitText(r.prev, r.unit, "sum")}</td><td class="w-f">${tag(r.flag)}</td></tr>`).join("")).join("");
  return `<table class="w-list"><thead><tr><th>항목</th><th class="n">지금</th><th class="n">작년</th><th><span class="vh">표시</span></th></tr></thead><tbody>${body}</tbody></table>`;
}

const partOf = (c: WatchCol) => (c.part ? ` data-part="${esc(c.part)}"` : c.unit === null ? "" : ' data-part=""');   // "" = 합계 칸(이름 칸은 늘 보여 묶음 없음)
// 휴대폰(600px 이하)은 공용 줄마다 쌓기(.ft-stack: 줄 data-ft-row, 칸 data-l) — 넓은 표의 이름 칸이 글자 하나 너비로 세로가 되지 않게.
const tableHtml = (cls: string, d: { cols: WatchCol[]; rows: WatchDetail["rows"] }, pick: string | null, pickable: boolean) =>
  `<div class="ft-stack"><table class="${cls}"><thead><tr>${d.cols.map((c) => `<th${c.unit === null ? "" : ' class="n"'}${partOf(c)}>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${d.rows.map((l) =>
    `<tr data-ft-row${pickable ? ` class="w-pick pick${l.key === pick ? " is-sel" : ""}" data-pick="${esc(l.key)}" tabindex="0"` : ""}>${l.cells.map((v, i) => {
      const c = d.cols[i]!;
      // 글 칸: 첫 칸은 줄 이름(칸 이름 없이, 주의 표시는 말줄임표에 잘리지 않게 이름 앞), 둘째부터는 휴대폰에서도 무슨 칸인지 보이게 칸 이름(data-l).
      return c.unit === null ? `<td class="c-name"${i === 0 ? ` title="${cellText(v, c)}"` : ` data-l="${esc(c.label)}"`}>${i === 0 && l.flag ? `${tag(l.flag)} ` : ""}${cellText(v, c)}</td>` : `<td class="n" data-l="${esc(c.label)}"${partOf(c)}>${cellText(v, c)}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>`;

/** 입력 표 상태: 종류마다 쓰던 값(draft)·저장 알림(msg) — 그 종류 표에만 붙는다(한 화면에 표가 여럿이어도 저마다). */
export type NoteFormState = Partial<Record<NoteKind, { draft?: NoteFields[]; msg?: string }>>;
/** 오른쪽 자세히: 고른 항목 표(줄을 누르면 그 줄의 원인 표), 원인 표(거래처·팀·프로젝트), 직접 넣는 칸(종류마다 입력 표), 계산 방법 한 줄(화면 전용). */
export function detailHtml(row: WatchRow | null, d: WatchDetail | null, pick: string | null, notes: WatchNotes | null = readWatchNotes(null), form: NoteFormState = {}): string {
  if (!row) return "";
  if (!d) return `<h2 class="w-h">${esc(row.label)}</h2><p class="meta">자세히 볼 자료가 없습니다.</p>`;
  const pickName = pick ? d.rows.find((l) => l.key === pick)?.cells[0] : null;
  const why = pick && d.why?.length
    // 거래처·팀·프로젝트별 표는 작은 탭 하나씩(secTabs, 긴 스크롤 없앰). 탭 이름은 「거래처별」처럼 by 에서.
    ? `<h3 class="w-h3">${esc(String(pickName ?? ""))} · ${esc(d.pickWhy?.title ?? "")}</h3><div class="w-why-box">${d.why.map((t) => `<section data-by="${esc(t.by)}">${t.rows.length ? tableHtml("w-why", t, null, false) : `<p class="meta">나눠 볼 줄이 없습니다.</p>`}</section>`).join("")}</div>`
    : d.pickWhy && d.rows.length ? `<p class="meta w-hint">${esc(d.pickWhy.hint)}</p>` : "";
  return `<h2 class="w-h">${esc(row.label)}</h2>${d.caution ? `<p class="meta">${esc(d.caution)}</p>` : ""}${d.rows.length ? tableHtml("w-detail", d, pick, !!d.pickWhy) : `<p class="meta">해당하는 줄이 없습니다.</p>`}${why}${(d.extra ?? []).map((t) => `<h3 class="w-h3">${esc(t.title)}</h3>${t.rows.length ? tableHtml("w-extra", t, null, false) : `<p class="meta">넣은 것이 없습니다.</p>`}`).join("")}${(d.notes ?? []).map((f) => notesFormHtml(f.kind, notes, { ...(f.options ? { options: f.options } : {}), ...form[f.kind] })).join("")}<details class="w-how meta"><summary>계산 방법</summary>${esc(d.how)}</details>`;
}

/** 경영 살핌 화면을 단다(메뉴 옆 「주의 N」은 main.ts 가 shell.badge 로). show(w) 로 계산 결과를 받고, 주소(#watch/<key>)와 고른 줄(pick)로 다시 그린다. */
/** 머리 줄 글: 「… · 2026-11-30 마감 기준」(기간 끝 달의 말일). */
export function periodText(p: { year: string; to: number }): string {
  const last = new Date(Date.UTC(Number(p.year), p.to, 0)).getUTCDate();
  return `한 줄에 한 항목 · 누르면 오른쪽에 자세히 · ${p.year}-${String(p.to).padStart(2, "0")}-${last} 마감 기준`;
}

/** save: 직접 넣은 칸 저장(저장소 쓰기·다시 계산은 main.ts 한 곳). 실패하면 던진다. */
export function mountWatch(root: HTMLElement, meta: HTMLElement, save: { write: <K extends NoteKind>(kind: K, list: WatchNotes[K]) => Promise<void>; refresh: () => Promise<unknown> }) {
  let w: Watch | null = null, pick: string | null = null, shownKey: string | null = null, notes: WatchNotes | null = readWatchNotes(null), saved: { kind: NoteKind; msg: string } | null = null;
  const keyOf = () => { const m = /^#watch\/([^/]+)/.exec(location.hash); return m ? decodeURIComponent(m[1]!) : null; };
  const draw = () => {
    const rows = w?.rows ?? [];
    const key = rows.some((r) => r.key === keyOf()) ? keyOf() : rows[0]?.key ?? null;
    if (key !== shownKey) { pick = null; shownKey = key; }
    const row = rows.find((r) => r.key === key) ?? null;
    const d = row && w ? w.detail(row.key, pick ?? undefined) : null;
    // 저장 안 한 입력은 다시 그려도 그대로(자료 수집이 끝나 다시 계산될 때 쓰던 글이 날아가지 않게) — 고치던 표마다 그 종류 표에,
    // 막 저장한 알림은 저장한 종류 표에(다른 표를 고치던 중이어도 함께).
    const form: NoteFormState = {};
    root.querySelectorAll<HTMLFormElement>("form[data-wn-form][data-dirty]").forEach((f) => { const k = formKind(f); if (k) form[k] = { draft: readNotesFields(f) }; });
    if (saved) form[saved.kind] = { ...form[saved.kind], msg: saved.msg };
    saved = null;
    root.innerHTML = `<div class="md-cols"><div class="w-left">${listHtml(rows, key)}</div><div class="w-right">${detailHtml(row, d, pick, notes, form)}</div></div>`;
    // 긴 표는 화면 높이에 맞춘 쪽으로(공용 pager). 다시 그려도 보던 쪽을 기억한다.
    pageTable(root.querySelector<HTMLTableElement>("table.w-list"), 15, { key: "w-list" });
    partTabs(root.querySelector<HTMLTableElement>("table.w-detail"), "w-part", "합계·작년");
    // 줄을 고르면 아래에 왜 늘었나 표가 붙으므로 자세히 표는 6줄씩(고른 줄이 든 쪽), 아니면 화면 높이만큼.
    pageTable(root.querySelector<HTMLTableElement>("table.w-detail"), pick ? 6 : 15, { key: `w-detail-${key ?? ""}`, fixed: !!pick });
    const box = root.querySelector<HTMLElement>(".w-why-box");
    secTabs(box, "w-why", (pick ? d?.why ?? [] : []).map((t) => ({ title: `${t.by}별`, start: `[data-by="${CSS.escape(t.by)}"]` })));
    root.querySelectorAll<HTMLTableElement>("table.w-why").forEach((t) => pageTable(t, 10));
  };
  const choose = (k: string) => { pick = pick === k ? null : k; draw(); root.querySelector<HTMLElement>(`tr[data-pick="${CSS.escape(k)}"]`)?.focus(); };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    // 직접 넣는 칸: 줄 더하기(빈 줄 틀)·지우기. 저장은 아래 submit 에서.
    if (t.closest("[data-wn-add]")) { const f = t.closest("form")!; f.dataset.dirty = ""; f.querySelector("tbody")!.insertAdjacentHTML("beforeend", f.querySelector<HTMLTemplateElement>("template[data-wn-template]")!.innerHTML); return; }
    if (t.closest("[data-wn-del]")) { const f = t.closest("form"); if (f) f.dataset.dirty = ""; t.closest("tr")?.remove(); return; }
    const tr = t.closest<HTMLElement>("tr.w-pick");
    if (tr?.dataset.pick) { choose(tr.dataset.pick); return; }
    const row = t.closest<HTMLElement>("tr.w-row");
    if (row?.dataset.w && !t.closest("a")) location.hash = `#watch/${encodeURIComponent(row.dataset.w)}`;
  });
  root.addEventListener("keydown", (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>("tr.w-pick");
    if (tr?.dataset.pick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(tr.dataset.pick); }
  });
  root.addEventListener("input", (e) => { const f = (e.target as HTMLElement).closest<HTMLFormElement>("form[data-wn-form]"); if (f) f.dataset.dirty = ""; });
  root.addEventListener("submit", async (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>("form[data-wn-form]");
    if (!f) return;
    e.preventDefault();
    const kind = formKind(f);
    if (!kind || !notes) return;
    const msg = f.querySelector<HTMLElement>("[data-wn-msg]")!, btn = f.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    // 못 읽는 칸은 버리지 않고 그 칸에 까닭을 띄운다(공용 refuseInput).
    const fields = readNotesFields(f), bad = notesProblems(kind, fields)[0];
    if (bad) { refuseInput(f.querySelectorAll("tbody tr[data-wn-row]")[bad.row]?.querySelector<HTMLInputElement>(`[name="${bad.field}"]`) ?? null, bad.why); return; }
    btn.disabled = true; msg.textContent = "저장하는 중…";
    // 쓰기가 끝난 뒤에만 「저장했습니다」로 두고 다시 계산한다(그 사이 다시 그려져도 dirty 라 넣던 값이 남음). 실패하면 넣던 값 그대로 알린다.
    // 이 종류만 바꿔 쓴다: 다른 종류는 저장 직전 값 그대로(main.ts writeNotesKind — 화면 값은 다시 계산 전이면 옛 것).
    const ok = await saveNotes(kind, notesFromFields(kind, fields), {
      ...save,
      done: () => {
        delete f.dataset.dirty; saved = { kind, msg: "저장했습니다." };
        // 쓰는 사이 다시 그려진 폼도, 넣은 값이 저장한 값 그대로면 dirty 를 푼다(더 고친 것이 있으면 남김).
        const cur = root.querySelector<HTMLFormElement>(`form[data-wn-form][data-wn-kind="${kind}"][data-dirty]`);
        if (cur && JSON.stringify(readNotesFields(cur)) === JSON.stringify(fields)) delete cur.dataset.dirty;
      },
      fail: () => { const m = f.isConnected ? msg : root.querySelector<HTMLElement>(`form[data-wn-kind="${kind}"] [data-wn-msg]`); if (m) m.textContent = "저장하지 못했습니다. 넣은 값은 그대로 있습니다."; },
    }).finally(() => { btn.disabled = false; });   // 다시 그려지지 않았어도(다시 계산이 건너뜀·실패) 단추가 멈춰 있지 않게
    if (ok && f.isConnected) { saved = null; msg.textContent = "저장했습니다."; }
  });
  addEventListener("hashchange", () => { if (/^#watch/.test(location.hash)) draw(); });
  return { show(next: Watch | null, per: { year: string; to: number }, n: WatchNotes | null) { w = next; notes = n; meta.textContent = periodText(per); draw(); } };
}

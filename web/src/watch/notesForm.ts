// 경영 살핌 › 직접 넣는 칸(정부지원금 조건·남은 연차·경품 계정·남은 상품권): 장부에 없는 값을 넣는 입력 표 하나의 틀.
// 칸 이름·꼴은 calc/watch.ts NOTE_SPECS 한 곳, 저장 꼴과 꼴 판정은 readWatchNotes·noteValue — 여기서는 입력 칸 값 ↔ 저장 꼴만 바꾼다.
// 입력 표 모양은 예정 출금 직접 입력·차입금 만기와 같은 .own-loans-t, 휴대폰은 공용 줄마다 쌓기 .ft-stack(새 모양을 만들지 않음).
import { sayHtml } from "../calc/how";
import { updateStored, type Backend } from "../localstore";
import { NOTE_SPECS, WATCH_NOTES, noteValue, readWatchNotes, type NoteField, type NoteKind, type WatchNotes } from "../calc/watch";
import { esc } from "../report/format";
import { withIds } from "../../../server/value-sync.mjs";

/** 입력 칸 한 줄의 값(칸 key → 입력 칸 글. 달 = "2026-03", 날 = "2027-02-28", 숫자 = "12.5", 브라우저 입력 칸 꼴). 저장한 줄은 줄 이름(id)도. */
export type NoteFields = Record<string, string>;
type Option = { value: string; label: string };

const fieldsOf = (kind: NoteKind): readonly NoteField[] => NOTE_SPECS[kind].fields;
const digits = (s: string) => s.replace(/-/g, "").trim();
/** 입력 칸 글 → 저장할 값(꼴 판정 전). 숫자 칸은 빈 칸이면 null, 숫자로 못 읽으면 NaN(noteValue 가 null 로). */
const rawOf = (f: NoteField, s: string): string | number | null =>
  f.type === "number" ? (s.trim() === "" ? null : Number(s.trim())) : f.type === "month" || f.type === "date" ? digits(s) : s.trim();

/** 입력 칸 값 → 그 종류의 저장 꼴 목록. 첫 칸이 빈 줄·달력에 없는 날은 readWatchNotes 가 거른다. */
export function notesFromFields<K extends NoteKind>(kind: K, rows: NoteFields[]): WatchNotes[K] {
  const fs = fieldsOf(kind);
  return readWatchNotes({ [kind]: rows.map((r) => ({ ...Object.fromEntries(fs.map((f) => [f.key, rawOf(f, r[f.key] ?? "")])), id: r.id })) })[kind];
}

/** 새로 적은 줄에 새 이름(id)을 붙인다. 빈 줄은 그대로. 내용을 이름으로 쓰는 것은 이름 없이 저장된 예전 줄뿐이다(value-sync.mjs withIds):
 *  새 줄까지 그러면 두 PC에서 같은 값을 넣은 두 줄이 한 줄이 되고, 한쪽이 고치면 다른 쪽 줄이 사라진다. */
export const idNotesFields = (kind: NoteKind, rows: NoteFields[]): NoteFields[] =>
  rows.map((r) => (r.id || !notesFromFields(kind, [r]).length ? r : { ...r, id: crypto.randomUUID() }));

// 달·날은 글 꼴도 본다(2026-3 같은 것). 숫자는 noteValue(0 이상 유한한 수) 하나로 — 브라우저가 받는 1e3·.5 도 그대로 받는다.
const FORM_WHY: Record<Exclude<NoteField["type"], "text" | "select">, { re?: RegExp; why: string }> = {
  month: { re: /^\d{4}-\d{2}$/, why: "2026-03 꼴로" },
  date: { re: /^\d{4}-\d{2}-\d{2}$/, why: "달력에 있는 날(2027-02-28 꼴)로" },
  number: { why: "0 이상 숫자로" },
};
/** 막을 칸: 아무것도 안 넣은 줄은 괜찮고, 다른 칸만 넣고 첫 칸이 비었거나 달·날·숫자 꼴이 틀리면 그 칸(저장하지 않고 까닭을 띄움). 꼴 판정은 noteValue 한 곳. */
export function notesProblems(kind: NoteKind, rows: NoteFields[]): { row: number; field: string; why: string }[] {
  const out: { row: number; field: string; why: string }[] = [], fs = fieldsOf(kind);
  rows.forEach((r, row) => {
    const v = (f: NoteField) => (r[f.key] ?? "").trim();
    if (!fs.some((f) => v(f))) return;
    if (!v(fs[0]!)) { out.push({ row, field: fs[0]!.key, why: `「${fs[0]!.label}」 칸을 넣어 주세요.` }); return; }
    const bad = fs.find((f) => {
      if (f.type === "text" || f.type === "select" || !v(f)) return false;
      const re = FORM_WHY[f.type].re, got = noteValue(f.type, rawOf(f, v(f)));
      return (re && !re.test(v(f))) || got === null || got === "";
    });
    if (bad && bad.type !== "text" && bad.type !== "select") out.push({ row, field: bad.key, why: `「${bad.label}」 칸은 ${FORM_WHY[bad.type].why} 넣어 주세요.` });
  });
  return out;
}

/** 저장 꼴 → 입력 칸 값. */
const toFields = (kind: NoteKind, n: WatchNotes): NoteFields[] => (withIds<object>(n[kind]) as unknown as (Record<string, string | number | null> & { id: string })[]).map((x) =>
  ({ ...Object.fromEntries(fieldsOf(kind).map((f) => {
    const v = x[f.key];
    if (v === null || v === undefined || v === "") return [f.key, ""];
    if (f.type === "month") return [f.key, `${String(v).slice(0, 4)}-${String(v).slice(4)}`];
    if (f.type === "date") return [f.key, `${String(v).slice(0, 4)}-${String(v).slice(4, 6)}-${String(v).slice(6)}`];
    return [f.key, String(v)];
  })), id: x.id }));

const INPUT_TYPE = { text: null, month: "month", date: "date", number: "number" } as const;
const cell = (f: NoteField, i: number, val: string, options: readonly Option[]) => {
  const cls = f.type === "text" || f.type === "select" ? ' class="c-name"' : "";
  const lab = i === 0 ? "" : ` data-l="${esc(f.label)}"`;
  if (f.type === "select") {
    const opts = [...options, ...(val && !options.some((o) => o.value === val) ? [{ value: val, label: `${val}(장부에 없음)` }] : [])];
    return `<td${cls}${lab}><select name="${esc(f.key)}" aria-label="${esc(f.label)}"><option value="">고르기</option>${opts.map((o) => `<option value="${esc(o.value)}"${o.value === val ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select></td>`;
  }
  const type = INPUT_TYPE[f.type];
  return `<td${cls}${lab}><input name="${esc(f.key)}"${type ? ` type="${type}"` : ' autocomplete="off"'}${f.type === "number" ? ' min="0" step="any" inputmode="decimal"' : ""}${f.ph ? ` placeholder="${esc(f.ph)}"` : ""} aria-label="${esc(f.label)}" value="${esc(val)}"></td>`;
};
const rowHtml = (kind: NoteKind, r: NoteFields | null, options: readonly Option[]) =>
  `<tr data-wn-row data-ft-row${r?.id ? ` data-wn-id="${esc(r.id)}"` : ""}>${fieldsOf(kind).map((f, i) => cell(f, i, r?.[f.key] ?? "", options)).join("")}<td class="act"><button type="button" class="btn sm" data-wn-del>지우기</button></td></tr>`;

/** 입력 표 하나(종류 kind). n = null 이면 저장된 값을 못 읽은 것: 빈 표로 저장해 지우지 않게 입력 표를 내지 않는다.
 *  msg = 막 저장했을 때 알림, options = 고르는 칸의 보기. 넣은 것이 없으면 빈 줄 하나. 적던 값은 data-hold 묶음째 지킨다(report/sheet.ts). */
export function notesFormHtml(kind: NoteKind, n: WatchNotes | null, o: { msg?: string; options?: readonly Option[] } = {}): string {
  if (!n) return `<p class="meta">${sayHtml(`저장된 값을 읽지 못해 고칠 수 없습니다. 새로고침한 뒤 다시 해 주세요.`)}</p>`;
  const rows = toFields(kind, n), options = o.options ?? [];
  return `<form class="w-notes-form" id="wn-${kind}" data-wn-form data-wn-kind="${kind}" data-hold="wn-${kind}" data-wn-was="${esc(JSON.stringify(withIds<object>(n[kind])))}">`
    + `<div class="ft-stack"><table class="own-loans-t"><thead><tr>${fieldsOf(kind).map((f) => `<th>${esc(f.label)}</th>`).join("")}<th><span class="vh">지우기</span></th></tr></thead><tbody>${(rows.length ? rows : [null]).map((r) => rowHtml(kind, r, options)).join("")}</tbody></table></div>`
    + `<template data-wn-template>${rowHtml(kind, null, options)}</template>`
    + `<p><button type="button" class="btn sm" data-wn-add>줄 더하기</button> <button type="submit" name="save" class="btn sm pri">저장</button> <span class="meta" data-wn-msg role="status">${esc(o.msg ?? "")}</span></p></form>`;
}

/** 화면의 입력 표 종류. */
export const formKind = (form: HTMLFormElement): NoteKind | null => {
  const k = form.dataset.wnKind;
  return k && k in NOTE_SPECS ? (k as NoteKind) : null;
};
/** 화면의 입력 표에서 입력 칸 값 그대로(꼴 바꾸기 전). */
export function readNotesFields(form: HTMLFormElement): NoteFields[] {
  const kind = formKind(form);
  if (!kind) return [];
  // 덜 넣은 달·날·숫자 칸은 브라우저가 빈 값으로 준다 → 「?」로 넘겨 notesProblems 가 그 칸을 막게 한다(말없이 빈 칸으로 저장하지 않음).
  const v = (tr: Element, k: string) => { const i = tr.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${k}"]`); return i instanceof HTMLInputElement && i.validity?.badInput ? "?" : i?.value ?? ""; };
  return Array.from(form.querySelectorAll<HTMLElement>("tbody tr[data-wn-row]")).map((tr) => ({ ...Object.fromEntries(fieldsOf(kind).map((f) => [f.key, v(tr, f.key)])), ...(tr.dataset.wnId ? { id: tr.dataset.wnId } : {}) }));
}

/** 이 입력 표에 저장본으로 보인 줄(고친 줄·지운 줄을 가리는 기준). 저장이 끝나면 저장한 줄로 바꾼다(markNotesSaved). */
export const shownNotes = <K extends NoteKind>(form: HTMLFormElement, kind: K): WatchNotes[K] => readWatchNotes({ [kind]: JSON.parse(form.dataset.wnWas ?? "[]") })[kind];
export const markNotesSaved = (form: HTMLFormElement, list: readonly object[]) => { form.dataset.wnWas = JSON.stringify(list); };
/** 새로 적은 줄의 이름을 입력 표에도 적는다: 저장한 뒤 다시 그리기 전에 또 저장해도 같은 줄로. */
export const markNoteIds = (form: HTMLFormElement, rows: NoteFields[]) => form.querySelectorAll<HTMLElement>("tbody tr[data-wn-row]").forEach((tr, i) => { const id = rows[i]?.id; if (id) tr.dataset.wnId = id; });

/** 한 종류의 고친 줄만 저장: 저장 직전 값(updateStored)에 고친 줄·더한 줄을 넣고 지운 줄을 뺀다. was = 입력 표에 보였던 줄.
 *  안 고친 줄은 저장 직전 값 그대로 — 화면을 연 뒤 다른 탭에서 더하거나 고친 줄을 옛 값으로 덮지 않는다. */
export async function writeNotesKind<K extends NoteKind>(backend: Backend, kind: K, list: WatchNotes[K], was: readonly object[] = []): Promise<void> {
  const now = withIds<object>(list), old = new Map(withIds(was).map((x) => [x.id, JSON.stringify(x)])), sent = new Set(now.map((x) => x.id));
  const put = new Map(now.filter((x) => old.get(x.id) !== JSON.stringify(x)).map((x) => [x.id, x]));
  await updateStored(backend, WATCH_NOTES, readWatchNotes, (cur) => {
    const have = withIds<object>(cur[kind]), ids = new Set(have.map((x) => x.id));
    return { ...cur, [kind]: [...have.filter((x) => sent.has(x.id) || !old.has(x.id)).map((x) => put.get(x.id) ?? x), ...[...put.values()].filter((x) => !ids.has(x.id))] };
  });
}
/** 저장 순서: 쓰기(write)가 끝난 뒤에만 「저장됨」(done)을 표시하고 다시 계산(refresh)한다.
 *  쓰기가 실패하면 fail 만 — 넣던 값(dirty)은 그대로 두고, 저장 전 값으로 다시 그리지 않는다. */
export async function saveNotes<K extends NoteKind>(kind: K, list: WatchNotes[K], was: readonly object[], o: { write: <J extends NoteKind>(kind: J, list: WatchNotes[J], was: readonly object[]) => Promise<void>; refresh: () => Promise<unknown>; done: () => void; fail: () => void }): Promise<boolean> {
  try { await o.write(kind, list, was); } catch { o.fail(); return false; }
  o.done();
  await o.refresh();
  return true;
}

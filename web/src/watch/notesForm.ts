// 경영 살핌 › 직접 넣는 칸(정부지원금 조건·남은 연차·경품 계정·남은 상품권): 장부에 없는 값을 넣는 입력 표 하나의 틀.
// 칸 이름·꼴은 calc/watch.ts NOTE_SPECS 한 곳, 저장 꼴과 꼴 판정은 readWatchNotes·noteValue — 여기서는 입력 칸 값 ↔ 저장 꼴만 바꾼다.
// 입력 표 모양은 예정 출금 직접 입력·차입금 만기와 같은 .own-loans-t, 휴대폰은 공용 줄마다 쌓기 .ft-stack(새 모양을 만들지 않음).
import { updateStored, type Backend } from "../localstore";
import { NOTE_SPECS, WATCH_NOTES, noteValue, readWatchNotes, type NoteField, type NoteKind, type WatchNotes } from "../calc/watch";
import { esc } from "../report/format";

/** 입력 칸 한 줄의 값(칸 key → 입력 칸 글. 달 = "2026-03", 날 = "2027-02-28", 숫자 = "12.5", 브라우저 입력 칸 꼴). */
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
  return readWatchNotes({ [kind]: rows.map((r) => Object.fromEntries(fs.map((f) => [f.key, rawOf(f, r[f.key] ?? "")]))) })[kind];
}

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
const toFields = (kind: NoteKind, n: WatchNotes): NoteFields[] => (n[kind] as unknown as Record<string, string | number | null>[]).map((x) =>
  Object.fromEntries(fieldsOf(kind).map((f) => {
    const v = x[f.key];
    if (v === null || v === undefined || v === "") return [f.key, ""];
    if (f.type === "month") return [f.key, `${String(v).slice(0, 4)}-${String(v).slice(4)}`];
    if (f.type === "date") return [f.key, `${String(v).slice(0, 4)}-${String(v).slice(4, 6)}-${String(v).slice(6)}`];
    return [f.key, String(v)];
  })));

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
  `<tr data-wn-row data-ft-row>${fieldsOf(kind).map((f, i) => cell(f, i, r?.[f.key] ?? "", options)).join("")}<td class="act"><button type="button" class="btn sm" data-wn-del>지우기</button></td></tr>`;

/** 입력 표 하나(종류 kind). n = null 이면 저장된 값을 못 읽은 것: 빈 표로 저장해 지우지 않게 입력 표를 내지 않는다.
 *  draft = 다시 그리기 전 저장 안 한 입력(그대로 되살림), msg = 막 저장했을 때 알림(펼쳐 둠), options = 고르는 칸의 보기. 넣은 것이 없으면 빈 줄 하나를 펼쳐 둔다. */
export function notesFormHtml(kind: NoteKind, n: WatchNotes | null, o: { draft?: NoteFields[]; msg?: string; options?: readonly Option[] } = {}): string {
  if (!n) return `<p class="meta w-notes">저장된 값을 읽지 못해 고칠 수 없습니다. 새로고침한 뒤 다시 해 주세요.</p>`;
  const rows = o.draft ?? toFields(kind, n), options = o.options ?? [];
  const open = !n[kind].length || !!o.draft || !!o.msg;
  return `<details class="w-notes"${open ? " open" : ""}><summary>${esc(NOTE_SPECS[kind].summary)}</summary><form class="w-notes-form" data-wn-form data-wn-kind="${kind}"${o.draft ? " data-dirty" : ""}>`
    + `<div class="ft-stack"><table class="own-loans-t"><thead><tr>${fieldsOf(kind).map((f) => `<th>${esc(f.label)}</th>`).join("")}<th><span class="vh">지우기</span></th></tr></thead><tbody>${(rows.length ? rows : [null]).map((r) => rowHtml(kind, r, options)).join("")}</tbody></table></div>`
    + `<template data-wn-template>${rowHtml(kind, null, options)}</template>`
    + `<p><button type="button" class="btn sm" data-wn-add>줄 더하기</button> <button type="submit" class="btn sm pri">저장</button> <span class="meta" data-wn-msg role="status">${esc(o.msg ?? "")}</span></p></form></details>`;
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
  return Array.from(form.querySelectorAll("tbody tr[data-wn-row]")).map((tr) => Object.fromEntries(fieldsOf(kind).map((f) => [f.key, v(tr, f.key)])));
}

/** 저장 순서: 쓰기(write)가 끝난 뒤에만 「저장됨」(done)을 표시하고 다시 계산(refresh)한다.
 *  쓰기가 실패하면 fail 만 — 넣던 값(dirty)은 그대로 두고, 저장 전 값으로 다시 그리지 않는다. */
/** 한 종류만 저장: 저장 직전 값(updateStored)에 그 종류만 바꿔 쓴다. 화면이 들고 있던 값은 다시 계산 전이면 옛 것이라 합치는 기준으로 쓰지 않는다. */
export async function writeNotesKind<K extends NoteKind>(backend: Backend, kind: K, list: WatchNotes[K]): Promise<void> {
  await updateStored(backend, WATCH_NOTES, readWatchNotes, (cur) => ({ ...cur, [kind]: list }));
}
export async function saveNotes<K extends NoteKind>(kind: K, list: WatchNotes[K], o: { write: <J extends NoteKind>(kind: J, list: WatchNotes[J]) => Promise<void>; refresh: () => Promise<unknown>; done: () => void; fail: () => void }): Promise<boolean> {
  try { await o.write(kind, list); } catch { o.fail(); return false; }
  o.done();
  await o.refresh();
  return true;
}

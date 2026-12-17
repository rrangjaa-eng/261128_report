// 경영 살핌 › 정부지원금: 장부에 없는 조건(받기 시작한 달·고용 유지 기한·조건 글)을 직접 넣는 칸.
// 저장 꼴과 꼴 검사는 calc/watch.ts(WATCH_NOTES·readWatchNotes) 한 곳 — 여기서는 입력 칸 값 ↔ 저장 꼴만 바꾼다.
// 입력 표 모양은 예정 출금 직접 입력·차입금 만기와 같은 .own-loans-t, 휴대폰은 공용 줄마다 쌓기 .ft-stack(새 모양을 만들지 않음).
import { readWatchNotes, type WatchNotes } from "../calc/watch";
import { esc } from "../report/format";

/** 입력 칸 한 줄의 값(달 = "2026-03", 날 = "2027-02-28", 브라우저 입력 칸 꼴). */
export interface NoteFields { name: string; start: string; until: string; terms: string }

/** 입력 칸 값 → 저장 꼴(YYYYMM·YYYYMMDD). 이름 없는 줄·달력에 없는 날은 readWatchNotes 가 거른다. */
export function notesFromFields(rows: NoteFields[]): WatchNotes {
  const digits = (s: string) => s.replace(/-/g, "").trim();
  return readWatchNotes({ subsidy: rows.map((r) => ({ name: r.name, start: digits(r.start), until: digits(r.until), terms: r.terms.trim() })) });
}

/** 막을 칸: 아무것도 안 넣은 줄은 괜찮고, 다른 칸만 넣고 이름이 없거나 달·날 꼴이 틀리면 그 칸(저장하지 않고 까닭을 띄움). 꼴 판정은 readWatchNotes 한 곳. */
export function notesProblems(rows: NoteFields[]): { row: number; field: keyof NoteFields; why: string }[] {
  const out: { row: number; field: keyof NoteFields; why: string }[] = [];
  rows.forEach((r, row) => {
    if (![r.name, r.start, r.until, r.terms].some((x) => x.trim())) return;
    if (!r.name.trim()) { out.push({ row, field: "name", why: "지원금 이름을 넣어 주세요." }); return; }
    const n = notesFromFields([r]).subsidy[0]!;
    if (r.start.trim() && (!/^\d{4}-\d{2}$/.test(r.start.trim()) || !n.start)) out.push({ row, field: "start", why: "받기 시작한 달을 2026-03 꼴로 넣어 주세요." });
    else if (r.until.trim() && (!/^\d{4}-\d{2}-\d{2}$/.test(r.until.trim()) || !n.until)) out.push({ row, field: "until", why: "유지 기한을 달력에 있는 날(2027-02-28 꼴)로 넣어 주세요." });
  });
  return out;
}

/** 저장 꼴 → 입력 칸 값. */
const fieldsOf = (n: WatchNotes): NoteFields[] => n.subsidy.map((x) => ({
  name: x.name, terms: x.terms,
  start: x.start ? `${x.start.slice(0, 4)}-${x.start.slice(4)}` : "",
  until: x.until ? `${x.until.slice(0, 4)}-${x.until.slice(4, 6)}-${x.until.slice(6)}` : "",
}));

const rowHtml = (f: NoteFields | null) =>
  `<tr data-wn-row data-ft-row><td class="c-name" data-l="지원금"><input name="name" autocomplete="off" placeholder="예: 청년 일자리 지원" aria-label="지원금 이름" value="${esc(f?.name ?? "")}"></td>`
  + `<td data-l="받기 시작"><input name="start" type="month" aria-label="받기 시작한 달" value="${esc(f?.start ?? "")}"></td>`
  + `<td data-l="유지 기한"><input name="until" type="date" aria-label="고용 유지 기한" value="${esc(f?.until ?? "")}"></td>`
  + `<td class="c-name" data-l="조건"><input name="terms" autocomplete="off" placeholder="예: 6개월 고용 유지" aria-label="조건" value="${esc(f?.terms ?? "")}"></td>`
  + `<td class="act"><button type="button" class="btn sm" data-wn-del>지우기</button></td></tr>`;

/** 입력 표. n = null 이면 저장된 조건을 못 읽은 것: 빈 표로 저장해 지우지 않게 입력 표를 내지 않는다.
 *  draft = 다시 그리기 전 저장 안 한 입력(그대로 되살림), msg = 막 저장했을 때 알림(펼쳐 둠). 넣은 것이 없으면 빈 줄 하나를 펼쳐 둔다. */
export function notesFormHtml(n: WatchNotes | null, o: { draft?: NoteFields[]; msg?: string } = {}): string {
  if (!n) return `<p class="meta w-notes">저장된 지원금 조건을 읽지 못해 고칠 수 없습니다. 새로고침한 뒤 다시 해 주세요.</p>`;
  const rows = o.draft ?? fieldsOf(n);
  const open = !n.subsidy.length || !!o.draft || !!o.msg;
  return `<details class="w-notes"${open ? " open" : ""}><summary>지원금 조건 넣기·고치기</summary><form class="w-notes-form" data-wn-form${o.draft ? " data-dirty" : ""}>`
    + `<div class="ft-stack"><table class="own-loans-t"><thead><tr><th>지원금</th><th>받기 시작</th><th>유지 기한</th><th>조건</th><th><span class="vh">지우기</span></th></tr></thead><tbody>${(rows.length ? rows : [null]).map(rowHtml).join("")}</tbody></table></div>`
    + `<template data-wn-template>${rowHtml(null)}</template>`
    + `<p><button type="button" class="btn sm" data-wn-add>줄 더하기</button> <button type="submit" class="btn sm pri">저장</button> <span class="meta" data-wn-msg role="status">${esc(o.msg ?? "")}</span></p></form></details>`;
}

/** 화면의 입력 표에서 입력 칸 값 그대로(꼴 바꾸기 전). */
export function readNotesFields(form: HTMLFormElement): NoteFields[] {
  // 덜 넣은 달·날 칸은 브라우저가 빈 값으로 준다 → 「?」로 넘겨 notesProblems 가 그 칸을 막게 한다(말없이 빈 칸으로 저장하지 않음).
  const v = (tr: Element, k: string) => { const i = tr.querySelector<HTMLInputElement>(`input[name="${k}"]`); return i?.validity?.badInput ? "?" : i?.value ?? ""; };
  return Array.from(form.querySelectorAll("tbody tr[data-wn-row]")).map((tr) => ({ name: v(tr, "name"), start: v(tr, "start"), until: v(tr, "until"), terms: v(tr, "terms") }));
}

/** 저장 순서: 쓰기(write)가 끝난 뒤에만 「저장됨」(done)을 표시하고 다시 계산(refresh)한다.
 *  쓰기가 실패하면 fail 만 — 넣던 값(dirty)은 그대로 두고, 저장 전 값으로 다시 그리지 않는다. */
export async function saveNotes(n: WatchNotes, o: { write: (n: WatchNotes) => Promise<void>; refresh: () => Promise<unknown>; done: () => void; fail: () => void }): Promise<boolean> {
  try { await o.write(n); } catch { o.fail(); return false; }
  o.done();
  await o.refresh();
  return true;
}

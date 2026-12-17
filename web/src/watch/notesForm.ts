// 경영 살핌 › 정부지원금: 장부에 없는 조건(받기 시작한 달·고용 유지 기한·조건 글)을 직접 넣는 칸.
// 저장 꼴과 꼴 검사는 calc/watch.ts(WATCH_NOTES·readWatchNotes) 한 곳 — 여기서는 입력 칸 값 ↔ 저장 꼴만 바꾼다.
// 입력 표 모양은 예정 출금 직접 입력·차입금 만기와 같은 .own-loans-t, 휴대폰은 공용 줄마다 쌓기 .ft-stack(새 모양을 만들지 않음).
import { readWatchNotes, type SubsidyNote, type WatchNotes } from "../calc/watch";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** 입력 칸 한 줄의 값(달 = "2026-03", 날 = "2027-02-28", 브라우저 입력 칸 꼴). */
export interface NoteFields { name: string; start: string; until: string; terms: string }

/** 입력 칸 값 → 저장 꼴(YYYYMM·YYYYMMDD). 이름 없는 줄·달력에 없는 날은 readWatchNotes 가 거른다. */
export function notesFromFields(rows: NoteFields[]): WatchNotes {
  const digits = (s: string) => s.replace(/-/g, "").trim();
  return readWatchNotes({ subsidy: rows.map((r) => ({ name: r.name, start: digits(r.start), until: digits(r.until), terms: r.terms.trim() })) });
}

const rowHtml = (n: SubsidyNote | null) => {
  const ym = n?.start ? `${n.start.slice(0, 4)}-${n.start.slice(4)}` : "";
  const d = n?.until ? `${n.until.slice(0, 4)}-${n.until.slice(4, 6)}-${n.until.slice(6)}` : "";
  return `<tr data-wn-row data-ft-row><td class="c-name" data-l="지원금"><input name="name" autocomplete="off" placeholder="예: 청년 일자리 지원" aria-label="지원금 이름" value="${esc(n?.name ?? "")}"></td>`
    + `<td data-l="받기 시작"><input name="start" type="month" aria-label="받기 시작한 달" value="${ym}"></td>`
    + `<td data-l="유지 기한"><input name="until" type="date" aria-label="고용 유지 기한" value="${d}"></td>`
    + `<td class="c-name" data-l="조건"><input name="terms" autocomplete="off" placeholder="예: 6개월 고용 유지" aria-label="조건" value="${esc(n?.terms ?? "")}"></td>`
    + `<td class="act"><button type="button" class="btn sm" data-wn-del>지우기</button></td></tr>`;
};

/** 입력 표(넣은 것이 없으면 빈 줄 하나를 펼쳐 둠). 저장하면 경영 살핌만 다시 계산한다. */
export function notesFormHtml(n: WatchNotes): string {
  const rows = (n.subsidy.length ? n.subsidy : [null]).map(rowHtml).join("");
  return `<details class="w-notes"${n.subsidy.length ? "" : " open"}><summary>지원금 조건 넣기·고치기</summary><form class="w-notes-form" data-wn-form>`
    + `<div class="ft-stack"><table class="own-loans-t"><thead><tr><th>지원금</th><th>받기 시작</th><th>유지 기한</th><th>조건</th><th><span class="vh">지우기</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
    + `<template data-wn-template>${rowHtml(null)}</template>`
    + `<p><button type="button" class="btn sm" data-wn-add>줄 더하기</button> <button type="submit" class="btn sm pri">저장</button> <span class="meta" data-wn-msg></span></p></form></details>`;
}

/** 화면의 입력 표에서 값 읽기. */
export function readNotesForm(form: HTMLFormElement): WatchNotes {
  const v = (tr: Element, k: string) => tr.querySelector<HTMLInputElement>(`input[name="${k}"]`)?.value ?? "";
  return notesFromFields(Array.from(form.querySelectorAll("tbody tr[data-wn-row]")).map((tr) => ({ name: v(tr, "name"), start: v(tr, "start"), until: v(tr, "until"), terms: v(tr, "terms") })));
}

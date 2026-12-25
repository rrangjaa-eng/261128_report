// 업무 보고 탭의 「업무 시간」 화면(본인용, 인쇄 안 됨): 주간·월간의 업무 종류별 건수와 시간(사용자 2026-12-25).
import { esc } from "../report/format";
import { cnt } from "../calc/money";
import { addDays, md, periodOf } from "./aggregate";
import type { Ledger } from "./ledger";
import type { Entry, ReportKind, Worklog } from "./model";
import { opt } from "./uiParts";
import { hoursText, timeTable, type TimeRow } from "./worktime";
import { guessType, WORK_TYPES } from "./worktype";

/** 하나도 못 잰 종류는 0분이 아니라 모름(—). */
const minText = (r: TimeRow | undefined) => (!r ? "—" : !r.min && r.unknown === r.count && !r.vouchers ? "—" : hoursText(r.min));
const countText = (r: TimeRow) => [r.count ? `${cnt(r.count)}건` : "", r.vouchers ? `전표 ${cnt(r.vouchers)}건` : ""].filter(Boolean).join(" · ") || "—";

export function timeHtml(wl: Worklog, lg: Ledger | null, kind: ReportKind, start: string, end: string, picked: string | null): string {
  const t = timeTable(wl, lg, start, end);
  if (!t.rows.length) return `<section class="block no-print"><p class="rv-empty">이 기간 기록이 없습니다.</p></section>`;
  const before = periodOf(kind, addDays(start, -1)), prev = timeTable(wl, lg, before.start, before.end), was = kind === "week" ? "지난주" : "지난달";
  const old = new Map(prev.rows.map((r) => [r.type, r]));
  const cur = t.rows.find((r) => r.type === picked) ?? t.rows[0]!;
  const rows = t.rows.map((r) => `<tr${r === cur ? ' class="is-sel"' : ""}><td><button type="button" class="link-btn" data-ttype="${esc(r.type)}" aria-pressed="${r === cur}">${esc(r.type)}</button></td><td class="n">${countText(r)}</td><td class="n"><b>${minText(r)}</b></td><td class="n">${minText(old.get(r.type))}</td></tr>`);
  const lines = cur.lines.map((l) => `<tr><td class="d">${md(l.entry.date)}</td><td>${esc(l.entry.text)}</td><td class="n" title="${l.why}">${l.min === null ? "—" : hoursText(l.min)}${l.why === "직접 고침" ? " (고침)" : ""}</td><td><button type="button" class="link-btn" data-tfix="${esc(l.entry.id)}">고치기</button></td></tr>`);
  return `<section class="wl-cols wl-time no-print">
<div><div class="block-head"><h2>업무 종류별 시간</h2><span class="count">합계 ${hoursText(t.min)}</span></div>
<table class="wl-ttype"><thead><tr><th>업무 종류</th><th class="n">건수</th><th class="n">시간</th><th class="n">${was}</th></tr></thead><tbody>${rows.join("")}</tbody>
<tfoot><tr><td>합계</td><td class="n">${cnt(t.count + t.vouchers)}건</td><td class="n">${hoursText(t.min)}</td><td class="n">${hoursText(prev.min)}</td></tr>${t.apart || prev.apart ? `<tr><td>업무별로 나누지 않은 시간</td><td class="n"></td><td class="n">${hoursText(t.apart)}</td><td class="n">${hoursText(prev.apart)}</td></tr>` : ""}</tfoot></table>
<p class="note">앞 기록부터 이번 기록까지를 이번 업무의 시간으로 셉니다. 할 일을 끝낸 기록이 앞 기록과 1시간 넘게 떨어지면 합계에만 넣습니다.${t.unknown ? ` 시각으로 알 수 없는 ${cnt(t.unknown)}건은 건수에만 들어갑니다.` : ""}</p></div>
<div><div class="block-head"><h2>${esc(cur.type)}</h2><span class="count">${countText(cur)}</span></div>
${lines.length ? `<table class="wl-tlines"><thead><tr><th>날짜</th><th>한 일</th><th class="n">시간</th><th></th></tr></thead><tbody>${lines.join("")}</tbody></table>` : `<p class="note">전표 입력 시각으로만 센 시간입니다. 전표 목록은 「하루 흐름」에 있습니다.</p>`}</div>
</section>`;
}

/** 고치기 창: 종류와 시간. 시간을 비우면 찍힌 시각으로 센다. */
export function timeFixHtml(wl: Worklog, e: Entry): string {
  const g = guessType(e, wl), m = e.minutes;
  return `<h2>업무 종류·시간 고치기</h2><p>${md(e.date)} ${esc(e.text)}</p>
<label class="ed-field">업무 종류<select name="type">${WORK_TYPES.map((x) => opt(x, x, x === g.type)).join("")}</select></label><p class="meta">시스템이 정한 까닭: ${esc(g.why)}. 바꾸면 같은 표현의 일지가 모두 함께 바뀝니다.</p>
<fieldset class="ed-field"><legend>걸린 시간</legend><input name="h" type="number" min="0" max="24" inputmode="numeric" value="${m === undefined ? "" : Math.floor(m / 60)}" aria-label="시간">시간 <input name="m" type="number" min="0" max="59" inputmode="numeric" value="${m === undefined ? "" : m % 60}" aria-label="분">분</fieldset><p class="meta">비우면 찍힌 시각으로 계산합니다.</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn" formnovalidate>취소</button></div>`;
}

export function minutesOf(h: string, m: string): number | null {
  if (!h.trim() && !m.trim()) return null;
  const n = Math.round((Number(h) || 0) * 60 + (Number(m) || 0));
  return Math.min(24 * 60, Math.max(0, n));
}

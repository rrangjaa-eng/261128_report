// 하루 흐름(사용자 2026-11-30 「이 업무 보고로 일일 업무 흐름」 → 본인용 화면만, 대표 보고서에는 넣지 않음).
// 시각이 남는 기록만 시간순으로: 장부 전표 입력(분개장 입력 일시, 한 시간 단위로 묶음) · 할 일 등록·완료(누른 시각) ·
// 일지(적은 시각) · 사이트 기록(이체 파일·대표 보고 인쇄 등). 누르지 않은 일(통화·회의·확인만 한 것)은 잡히지 않는다.
import type { Worklog } from "./model";
import { SRC_ORDER, type Ledger } from "./ledger";
import { esc } from "../report/format";
import { grid, item } from "../report/docs";
import { dot } from "./aggregate";

export interface FlowItem { time: string; kind: "전표" | "할 일 등록" | "할 일 완료" | "일부 처리" | "일지" | "사이트"; text: string; n?: number }
const kst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** ISO 시각 → 서울 [YYYY-MM-DD, HH:MM]. */
export function seoul(iso: string): [string, string] {
  const p = Object.fromEntries(kst.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return [`${p.year}-${p.month}-${p.day}`, `${p.hour}:${p.minute}`];
}

export function dayFlow(wl: Worklog, lg: Ledger | null, day: string) {
  const items: FlowItem[] = [];
  const at = (iso: string | undefined) => (iso ? seoul(iso) : null);
  // 장부 전표: 시(hour)별로 한 줄 — 첫·마지막 입력 시각, 건수, 출처별.
  if (lg) {
    const by = new Map<string, { t: string[]; src: Map<string, number> }>();
    for (const v of lg.vouchers) {
      if (v.inserted !== day || !v.time) continue;
      const h = v.time.slice(0, 2), x = by.get(h) ?? { t: [] as string[], src: new Map<string, number>() };
      x.t.push(v.time); x.src.set(v.src ?? "기타", (x.src.get(v.src ?? "기타") ?? 0) + 1); by.set(h, x);
    }
    for (const x of by.values()) {
      x.t.sort();
      const t0 = x.t[0]!, t1 = x.t.at(-1)!;
      items.push({ time: t0, kind: "전표", n: x.t.length, text: `장부 전표 ${x.t.length}건 입력${t1 !== t0 ? `(${t0}~${t1})` : ""} · ${SRC_ORDER.filter((k) => x.src.get(k)).map((k) => `${k} ${x.src.get(k)}`).join(" · ")}` });
    }
  }
  const entryIds = new Set<string>();
  for (const t of wl.todos) {
    if (t.deleted) continue;
    const c = at(t.createdAt);
    if (c && c[0] === day && !t.fromRoutine) items.push({ time: c[1], kind: "할 일 등록", text: t.title });
    const d = at(t.doneAt);
    if (d && d[0] === day) { items.push({ time: d[1], kind: "할 일 완료", text: t.title }); if (t.entryId) entryIds.add(t.entryId); }
    for (const p of t.parts ?? []) entryIds.add(p.entryId);
  }
  for (const e of wl.entries) {
    if (e.deleted) continue;
    const c = at(e.createdAt);
    if (!c || c[0] !== day) continue;
    // 할 일 완료로 생긴 일지는 완료 줄과 같은 일이라 따로 적지 않는다. 일부 처리는 그 일지로 보인다.
    const part = wl.todos.some((t) => t.parts?.some((p) => p.entryId === e.id));
    if (entryIds.has(e.id) && !part) continue;
    items.push({ time: c[1], kind: part ? "일부 처리" : "일지", text: e.text + (e.date !== day ? ` (${e.date} 일)` : "") });
  }
  for (const ev of wl.events ?? []) { const c = at(ev.at); if (c && c[0] === day) items.push({ time: c[1], kind: "사이트", text: ev.label }); }
  items.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  // 이날 일한 날로 적었지만 다른 날 적은 일지(시각 모름).
  const later = wl.entries.filter((e) => !e.deleted && e.date === day && at(e.createdAt)?.[0] !== day && !entryIds.has(e.id)).map((e) => e.text);
  const hours = new Map<string, number>();
  for (const x of items) hours.set(x.time.slice(0, 2), (hours.get(x.time.slice(0, 2)) ?? 0) + (x.n ?? 1));
  return { items, later, first: items[0]?.time ?? null, last: items.at(-1)?.time ?? null,
    vouchers: items.filter((x) => x.kind === "전표").reduce((a, x) => a + (x.n ?? 0), 0),
    done: items.filter((x) => x.kind === "할 일 완료").length, hours: [...hours].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

// ───────── 인쇄 문서(사용자 2026-11-30 「인쇄해서 대표에게 전달할 수도」) ─────────
// 업무 성과 보고와 같은 결재 양식: 결재란 · 제목 · 문서 정보 · 요지 · 1. 2. · 괘선 표 · 끝. 흑백.

const nf = (v: number) => v.toLocaleString("ko-KR");
const WD = "일월화수목금토";
export function flowHtml(wl: Worklog, lg: Ledger | null, day: string, today: string): string {
  const f = dayFlow(wl, lg, day);
  const wd = WD[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const gist = grid(["구분", "내용", "건수|n"], [
    `<tr><td class="q">업무 시간대</td><td class="a">${f.first ? `첫 기록 ${f.first} · 마지막 기록 ${f.last}` : "시각이 남은 기록 없음"}</td><td class="n">${nf(f.items.length)}건</td></tr>`,
    `<tr><td class="q">장부 전표 입력</td><td class="a">${f.vouchers ? "분개장 입력 일시 기준" : "없음"}</td><td class="n">${nf(f.vouchers)}건</td></tr>`,
    `<tr><td class="q">할 일 완료</td><td class="a">${f.items.filter((x) => x.kind === "할 일 완료").map((x) => esc(x.text)).slice(0, 3).join("<br>") || "없음"}</td><td class="n">${nf(f.done)}건</td></tr>`,
    `<tr><td class="q">일지·사이트 기록</td><td class="a">일지 ${f.items.filter((x) => x.kind === "일지" || x.kind === "일부 처리").length}건 · 사이트 ${f.items.filter((x) => x.kind === "사이트").length}건</td><td class="n">${nf(f.items.filter((x) => x.kind === "일지" || x.kind === "일부 처리" || x.kind === "사이트").length)}건</td></tr>`,
  ], "", false);
  const body: string[] = [];
  let no = 0;
  if (f.hours.length) body.push(item(++no, "시간대별 처리", grid(["시간대", "처리 건수|n"], f.hours.map(([h, n]) => `<tr><td>${h}시</td><td class="n">${nf(n)}건</td></tr>`), "", false)
    + `<p class="note">처리 건수 = 장부 전표 입력 건수 + 할 일·일지·사이트 기록 건수.</p>`));
  if (f.items.length) body.push(item(++no, "업무 흐름", grid(["시각", "구분", "내용"], f.items.map((x) => `<tr><td class="d">${x.time}</td><td>${x.kind}</td><td>${esc(x.text)}</td></tr>`), "", false)));
  if (f.later.length) body.push(item(++no, "이날 한 일(나중에 적어 시각 없음)", grid(["내용"], f.later.map((t) => `<tr><td>${esc(t)}</td></tr>`), "", false)));
  if (!body.length) body.push(item(++no, "기록 없음", `<p class="plain">이날 시각이 남은 기록이 없습니다.</p>`));
  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  return `<article class="doc kdoc wl-doc">
<div class="kdoc-top">${approve}</div>
<h1 class="kdoc-title">일일 업무 흐름</h1>
<table class="kdoc-info">
<tr><th>문서번호</th><td>업무-${day.slice(2).replace(/-/g, "")}-D</td><th>작성일</th><td>${dot(today)}</td></tr>
<tr><th>수신</th><td>대표이사</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>대상 일자</th><td colspan="3">${dot(day)} (${wd})${day === today ? ` ${seoul(new Date().toISOString())[1]} 기준` : ""}</td></tr>
</table>
<section class="gist-sec"><h2>요지</h2>${gist}<p class="note">시각이 남는 기록만 셉니다: 분개장 입력 일시, 할 일 등록·완료를 누른 시각, 일지를 적은 시각, 사이트 기록(이체 파일·보고 인쇄 등). 통화·회의·확인만 한 일은 들어가지 않습니다.</p></section>
${body.join("\n")}
<p class="end-only">끝.</p>
</article>`;
}

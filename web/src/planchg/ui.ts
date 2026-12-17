// 자금 현황 › 「자금계획 변동」(사용자 승인 시안3 2026-12-04): 지금 조회하는 자금계획의 줄마다 처음 기록된 예정일·금액과 지금을 견준다.
// 견줄 계획은 고르지 않는다(사용자 「견줄 계획을 확정하지 말고」). 줄을 누르면 그 줄이 바뀐 기록이 오른쪽 서랍에 열린다.
// 줄 기록은 서버 /api/planlog(server/planlog.mjs). 계산은 calc/planchanges.ts.
import type { Captures } from "../localstore";
import type { CheckFixes } from "../calc/fixes";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { normalizeJournal } from "../calc/journal";
import { mondayOf, nowPlan, planChanges, seoulDay, type ChangeRow, type PlanLog } from "../calc/planchanges";
import { ftAttrs, ftMount, ftSort, ftWrap, type FtState } from "../report/filterTable";
import { shortDate, weekdayOf } from "../calc/util";
import { amt, cnt } from "../calc/money";

const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dirText = (d: ChangeRow["dir"]) => (d === "in" ? "입금" : d === "out" ? "출금" : "모름");
/** 짧은 날짜 MM/DD(요일). 오늘(서울)의 해와 다른 해면 YYYY/MM/DD(해를 넘긴 변경이 헷갈리지 않게, 연도 넘어갈 때 점검 #32). */
const fmtFor = (refYear: number) => ({
  dWd: (d: string | null) => (d ? `${shortDate(d, refYear)}(${WD[weekdayOf(d)]})` : "—"),
  md: (d: string) => shortDate(d, refYear),
});
type Fmt = ReturnType<typeof fmtFor>;
const korDay = (d: string) => `${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일`;

export type LogFetch = () => Promise<{ log: PlanLog | null; error?: string }>;

/** 서버에서 줄 기록을 받는다. 한 번에 다 못 채웠으면(more) 몇 번 더 부른다(서버는 한 번에 4초 안쪽만 채운다 — 처음 채울 때 백업 200여 개면 10번 남짓). */
export const fetchPlanLog: LogFetch = async () => {
  try {
    for (let i = 0; i < 20; i++) {
      const r = await fetch("/api/planlog", { headers: { accept: "application/json" } });
      if (!r.ok) return { log: null, error: r.status === 503 ? "이 사이트에는 줄 기록 저장 칸이 없습니다" : `행 기록을 받지 못했습니다(${r.status})` };
      const j = await r.json();
      if (!j.more) return { log: j.log as PlanLog, ...(j.warn ? { error: String(j.warn) } : {}) };   // 끝까지 못 채웠으면 채운 데까지 + 알림
    }
    return { log: null, error: "행 기록을 아직 채우는 중입니다. 잠시 뒤 다시 엽니다" };
  } catch { return { log: null, error: "행 기록을 받지 못했습니다(연결)" }; }
};

export function renderPlanChanges(rows: ChangeRow[], ctx: { nowAt: string; from: string | null; today: string }): string {
  const f = fmtFor(+ctx.today.slice(0, 4)), { dWd, md } = f;
  const changed = rows.filter((r) => r.kind.endsWith("바뀜")), added = rows.filter((r) => r.kind === "새로 생김"), gone = rows.filter((r) => r.kind === "없어짐");
  const goneN = (k: string) => gone.filter((r) => r.gone === k).length;
  const goneSub = (["입출금됨", "아직 안 나감", "취소 추정", "모름"] as const).filter((k) => goneN(k)).map((k) => `${k === "모름" ? "미확인" : k} ${goneN(k)}`).join(" · ");
  const mon = mondayOf(ctx.today), ym = ctx.today.slice(0, 6);
  const when = (r: ChangeRow) => [r.lastDay >= mon ? "week" : "", r.lastDay.slice(0, 6) === ym ? "month" : ""].filter(Boolean);
  const nk = (k: string) => rows.filter((r) => (k === "date" ? r.kind.startsWith("일자") : k === "amt" ? r.kind.includes("금액") : false)).length;
  const head = `<p class="pchg-sum">지금 계획(${esc(korDay(seoulDay(ctx.nowAt)))} 모음)에서 <b>처음 본 값과 달라진 행 ${changed.length}</b> · 신규 ${added.length} · 없어짐 ${gone.length}${goneSub ? ` <span class="meta">(${esc(goneSub)})</span>` : ""}<br><span class="meta">행마다 처음 기록된 예정일·금액과 지금을 비교 · 같은 행은 원전표 번호로 따라감 · 기록은 ${ctx.from ? esc(md(seoulDay(ctx.from))) : "—"}부터 · 행을 누르면 바뀐 기록</span></p>`;
  if (!rows.length) return `<div class="pchg">${head}<p class="meta">처음 기록과 달라진 행이 없습니다.</p></div>`;
  const tr = rows.map((r) => {
    const k = [r.kind.startsWith("일자") ? "date" : "", r.kind.includes("금액") ? "amt" : "", r.kind === "새로 생김" ? "new" : "", r.kind === "없어짐" ? "gone" : ""].filter(Boolean);
    const id = `pchg-${r.key}`;
    return `<tr class="pchg-row"${ftAttrs({ k, g: when(r).join(" "), q: `${r.trade} ${r.tradeCode} ${r.key}`, s: { last: r.lastDay, times: r.times, first: r.firstAmt, now: r.nowAmt } })} data-proof="${esc(id)}" tabindex="0">`
      + `<td class="pc-kind" data-l="바뀐 것">${esc(r.kind)}${r.gone ? ` <span class="meta">· ${esc(r.gone)}</span>` : ""}</td>`
      + `<td class="pc-io" data-l="구분">${dirText(r.dir)}</td>`
      + `<td class="pc-trade" data-l="거래처" title="${esc(r.trade)}">${esc(r.trade || r.tradeCode)}</td>`
      + `<td class="pc-d" data-l="처음 예정일">${esc(dWd(r.firstDate))}</td><td class="pc-d" data-l="지금 예정일">${esc(dWd(r.nowDate))}</td>`
      + `<td class="n pc-d" data-l="처음 금액">${amt(r.firstAmt)}</td><td class="n pc-d" data-l="지금 금액">${amt(r.nowAmt)}</td>`
      + `<td class="meta pc-note" data-l="차이·사유">${esc(r.note)}</td>`
      + `<td class="n pc-d" data-l="바뀐 횟수">${r.times > 0 && r.kind !== "없어짐" ? `${cnt(r.times)}번` : ""}</td>`
      + `<td class="pc-d" data-l="마지막 바뀐 날">${esc(md(r.lastDay))}</td></tr>`;
  }).join("");
  const table = `<table class="pchg-tbl"><thead><tr><th class="pc-kind">바뀐 것</th><th class="pc-io">구분</th><th class="pc-trade">거래처</th><th class="pc-d">처음 예정일</th><th class="pc-d">지금 예정일</th><th class="n pc-d">${ftSort("처음 금액", "first")}</th><th class="n pc-d">${ftSort("지금 금액", "now")}</th><th>차이·사유</th><th class="n pc-d">${ftSort("바뀐 횟수", "times")}</th><th class="pc-d">${ftSort("마지막 바뀐 날", "last")}</th></tr></thead><tbody>${tr}</tbody></table>`;
  const wk = rows.filter((r) => r.lastDay >= mon).length, mn = rows.filter((r) => r.lastDay.slice(0, 6) === ym).length;
  const ft = ftWrap("pchg", {
    chips: [{ k: "all", label: "전체", n: rows.length }, { k: "date", label: "일자 변경", n: nk("date") }, { k: "amt", label: "금액 변경", n: nk("amt") }, { k: "new", label: "신규", n: added.length }, { k: "gone", label: "삭제됨", n: gone.length }],
    chips2: { label: "마지막 바뀐 때", chips: [{ k: "week", label: "이번 주", n: wk }, { k: "month", label: "당월", n: mn }, { k: "", label: "전부", n: rows.length }] },
    sort: ["last", -1], find: "거래처·코드", limit: 200, stack: true,
  }, table);
  return `<div class="pchg">${head}${ft}${rows.map((r) => tpl(r, f)).join("")}</div>`;
}

/** 줄 하나의 바뀐 기록(근거 서랍에 열림). */
function tpl(r: ChangeRow, { dWd, md }: Fmt): string {
  const body = r.steps.map((s, i) => `<tr><td>${i === r.steps.length - 1 || s.d === null ? `<b>${esc(dWd(seoulDay(s.at)))}</b>` : esc(dWd(seoulDay(s.at)))}</td><td>${esc(dWd(s.d))}</td><td class="n">${amt(s.a)}</td><td${i ? "" : ' class="meta"'}>${esc(s.note)}</td></tr>`).join("");
  const sum = r.kind === "없어짐" ? `${esc(r.gone ?? "")} · ${esc(r.note)}` : r.kind === "새로 생김" ? `처음 본 날 ${esc(md(r.lastDay))}${r.times ? ` · 그 뒤 ${cnt(r.times)}번 바뀜` : ""}` : `처음 예정보다 <b>${esc(r.note)}</b> · ${cnt(r.times)}번 변경`;
  return `<template class="proof-t" data-key="${esc(`pchg-${r.key}`)}" data-title="${esc(`${r.trade || r.tradeCode} · ${dirText(r.dir)}`)}">`
    + `<dl class="proof-dl"><dt>바뀐 것</dt><dd>${esc(r.kind)}${r.gone ? ` · ${esc(r.gone)}` : ""}</dd><dt>원전표</dt><dd>${esc(r.key)}</dd><dt>거래처코드</dt><dd>${esc(r.tradeCode)}</dd></dl>`
    + `<table><thead><tr><th>받은 날</th><th>예정일</th><th class="n">금액</th><th>바뀐 것</th></tr></thead><tbody>${body}</tbody></table>`
    + `<p class="pchg-hsum">${sum}</p><p class="meta">사용한 자료: 모을 때마다 남긴 자금계획 행 기록(지우지 않음, 예정일·금액이 바뀐 때만 남김) · 같은 행은 원전표 번호로 짝지음${r.kind === "없어짐" ? " · 없어진 사유는 분개장(같은 거래처코드·같은 금액의 예금 입출금, 원전표)으로 구분" : ""}</p></template>`;
}

export function mountPlanChanges(el: HTMLElement, o: { today: () => string; fetchLog?: LogFetch }) {
  const states = new Map<string, FtState>();
  const ft = ftMount(el, states);
  let cached: { log: PlanLog | null; error?: string; t: number } | null = null;
  let seq = 0;
  return {
    async show(all: Captures, fixes: CheckFixes | null, change?: string) {
      const my = ++seq;
      // 모은 자료가 바뀌면 서버가 기록을 새로 채웠을 수 있으니 다시 받는다. 그 밖에는 받은 것을 쓴다.
      if (!cached || change === "data" || Date.now() - cached.t > 5 * 60_000) {
        if (!cached) el.innerHTML = `<p class="meta">자금계획 행 기록을 받는 중…</p>`;
        const r = await (o.fetchLog ?? fetchPlanLog)();
        if (my !== seq) return;
        cached = { ...r, t: Date.now() };
      }
      const now = nowPlan(all);
      if (!cached.log) { el.innerHTML = `<div class="pchg"><p class="meta">${esc(cached.error ?? "행 기록이 없습니다")}</p></div>`; return; }
      if (!now.at) { el.innerHTML = `<div class="pchg"><p class="meta">이 브라우저에 위하고 자금계획 자료가 없습니다. 자료 수집에서 모은 뒤 봅니다.</p></div>`; return; }
      const inp = inputsFromCaptures(all, fixes);
      const journal = [...normalizeJournal(inp.journalRows).lines, ...(inp.prevJournalRows ? normalizeJournal(inp.prevJournalRows).lines : [])];
      const rows = planChanges(cached.log, now, journal);
      el.innerHTML = (cached.error ? `<p class="meta">${esc(cached.error)}</p>` : "") + renderPlanChanges(rows, { nowAt: now.at, from: cached.log.from, today: o.today() });
      ft.applyAll();
    },
  };
}

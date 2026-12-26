// 자금 › 「자금계획 변동」(사용자 2026-12-04, 새 배치 2026-12-26): 줄 기록(/api/planlog, server/planlog.mjs)을 받아 화면을 그린다. 계산은 calc/planchanges.ts, 화면은 sheet.ts.
import { escapeValue as esc } from "../escape";
import type { Captures } from "../localstore";
import type { CheckFixes } from "../calc/fixes";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { normalizeJournal } from "../calc/journal";
import { nowPlan, type PlanLog } from "../calc/planchanges";
import { ftMount, type FtState } from "../report/filterTable";
import { mountSheet } from "../report/sheet";
import { renderPlanChanges, SHEET_ID, type PlanCtx, type WeekNow } from "./sheet";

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

export function mountPlanChanges(el: HTMLElement, o: { today: () => string; /** 지금 낼 주간 보고 모델(지난 보고 숫자까지). */ week: () => WeekNow; fetchLog?: LogFetch }) {
  const ft = ftMount(el, new Map<string, FtState>());
  let cached: { log: PlanLog | null; error?: string; t: number } | null = null, ctx: PlanCtx | null = null;
  let seq = 0;
  const sheet = mountSheet(el, SHEET_ID, "chgSpan", () => (ctx ? renderPlanChanges(ctx, o.week(), cached?.error) : ""));
  const say = (t: string) => { ctx = null; el.innerHTML = `<p class="meta">${esc(t)}</p>`; };
  return {
    async show(all: Captures, fixes: CheckFixes | null, change?: string) {
      const my = ++seq;
      // 모은 자료가 바뀌면 서버가 기록을 새로 채웠을 수 있으니 다시 받는다. 그 밖에는 받은 것을 쓴다.
      if (!cached || change === "data" || Date.now() - cached.t > 5 * 60_000) {
        if (!cached) say("자금계획 행 기록을 받는 중…");
        const r = await (o.fetchLog ?? fetchPlanLog)();
        if (my !== seq) return;
        cached = { ...r, t: Date.now() };
      }
      const now = nowPlan(all);
      if (!cached.log) return say(cached.error ?? "행 기록이 없습니다");
      if (!now.at) return say("이 브라우저에 위하고 자금계획 자료가 없습니다. 자료 수집에서 모은 뒤 봅니다.");
      const inp = inputsFromCaptures(all, fixes);
      const journal = [...normalizeJournal(inp.journalRows).lines, ...(inp.prevJournalRows ? normalizeJournal(inp.prevJournalRows).lines : [])];
      ctx = { log: cached.log, now, journal, today: o.today() };
      const back = sheet.hold();
      el.innerHTML = sheet.fresh();
      back();
      ft.applyAll();
    },
    /** 보고 모델(지난 보고·금요일 출금 체크·고친 값)만 바뀐 때. */
    redraw() { if (ctx) { sheet.redraw(); ft.applyAll(); } },
  };
}

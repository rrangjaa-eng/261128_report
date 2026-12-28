// 자금 › 「자금계획 변동」(사용자 2026-12-04, 새 배치 2026-12-26): 줄 기록(log.ts)을 받아 화면을 그린다. 계산은 calc/planchanges.ts, 화면은 sheet.ts.
import { say } from "../calc/how";
import { escapeValue as esc } from "../escape";
import type { Captures } from "../localstore";
import type { CheckFixes } from "../calc/fixes";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { normalizeJournal } from "../calc/journal";
import { nowPlan } from "../calc/planchanges";
import { ftMount, type FtState } from "../report/filterTable";
import { mountSheet } from "../report/sheet";
import type { PlanLogRead, PlanLogSource } from "./log";
import { renderPlanChanges, SHEET_ID, type PlanCtx, type WeekNow } from "./sheet";

export function mountPlanChanges(el: HTMLElement, o: { today: () => string; /** 지금 낼 주간 보고 모델(지난 보고 숫자까지). */ week: () => WeekNow; log: PlanLogSource }) {
  const ft = ftMount(el, new Map<string, FtState>());
  let cached: PlanLogRead | null = null, ctx: PlanCtx | null = null;
  let seq = 0;
  const sheet = mountSheet(el, SHEET_ID, "chgSpan", () => (ctx ? renderPlanChanges(ctx, o.week(), cached?.error) : ""));
  const only = (t: string) => { ctx = null; el.innerHTML = `<p class="meta">${say(t)}</p>`; };
  let last: [Captures, CheckFixes | null] | null = null;
  const page = {
    async show(all: Captures, fixes: CheckFixes | null) {
      const my = ++seq;
      last = [all, fixes];
      if (!o.log.has()) only("자금계획 행 기록을 받는 중…");
      const r = await o.log.get();
      if (my !== seq) return;
      cached = r;
      const now = nowPlan(all);
      if (!cached.log) return only(cached.error ?? "행 기록이 없습니다");
      if (!now.at) return only("이 브라우저에 위하고 자금계획 자료가 없습니다. 자료 수집에서 모은 뒤 봅니다.");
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
  o.log.onRenew(() => { if (last) void page.show(...last); });
  return page;
}

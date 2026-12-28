// 서버의 자금계획 줄 기록(/api/planlog, server/planlog.mjs)을 받는 한 곳. 「자금계획 변동」과 업무일지의 자금계획 등록이 한 번 받은 것을 함께 쓴다.
import type { PlanLog } from "../calc/planchanges";

export interface PlanLogRead { log: PlanLog | null; error?: string }
export type LogFetch = () => Promise<PlanLogRead>;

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

export interface PlanLogSource { /** 받은 지 5분이 안 됐으면 그것을, fresh 거나 앞서 못 받았으면(끝까지 못 채운 것 포함) 새로 받는다. 받는 중이면 그것을 함께 기다린다. */ get(fresh?: boolean): Promise<PlanLogRead>; /** 한 번이라도 받았나. */ has(): boolean }
export function planLogSource(fetchLog: LogFetch = fetchPlanLog): PlanLogSource {
  let got: { r: PlanLogRead; t: number } | null = null, wait: Promise<PlanLogRead> | null = null;
  return {
    has: () => !!got,
    get(fresh = false) {
      if (got && !got.r.error && !fresh && Date.now() - got.t <= 5 * 60_000) return Promise.resolve(got.r);
      return (wait ??= fetchLog().then((r) => { got = { r, t: Date.now() }; return r; }).finally(() => { wait = null; }));
    },
  };
}

// 서버의 자금계획 줄 기록(/api/planlog, server/planlog.mjs)을 받는 한 곳. 「자금계획 변동」과 업무일지의 자금계획 등록이 한 번 받은 것을 함께 쓴다.
import { askWith, whyFailed } from "../askServer";
import type { PlanLog } from "../calc/planchanges";

export interface PlanLogRead { log: PlanLog | null; error?: string }
export type LogFetch = () => Promise<PlanLogRead>;

/** 서버에서 줄 기록을 받는다. 한 번에 다 못 채웠으면(more) 몇 번 더 부른다(서버는 한 번에 4초 안쪽만 채운다 — 처음 채울 때 백업 200여 개면 10번 남짓). */
export const fetchPlanLog: LogFetch = async () => {
  try {
    for (let i = 0; i < 20; i++) {
      const r = await askWith(60_000)("/api/planlog", { headers: { accept: "application/json" } });
      if (!r.ok) return { log: null, error: r.status === 503 ? "이 사이트에는 줄 기록 저장 칸이 없습니다" : `행 기록을 받지 못했습니다(${r.status})` };
      const j = await r.json();
      if (!j.more) return { log: j.log as PlanLog, ...(j.warn ? { error: String(j.warn) } : {}) };   // 끝까지 못 채웠으면 채운 데까지 + 알림
    }
    return { log: null, error: "행 기록을 아직 채우는 중입니다. 잠시 뒤 다시 엽니다" };
  } catch (e) { return { log: null, error: `행 기록을 받지 못했습니다(${whyFailed(e)})` }; }
};

/** 서버는 백업을 저장할 때 기록을 채운다. 그래서 언제 다시 받을지도 여기 한 곳에서 정하고, 화면은 get 만 부른다. */
export interface PlanLogSource {
  /** 받은 지 5분이 안 됐으면 그것을, 앞서 못 받았으면(끝까지 못 채운 것 포함) 새로 받는다. 받는 중이면 그것을 함께 기다린다. */
  get(): Promise<PlanLogRead>;
  /** 한 번이라도 받았나. */
  has(): boolean;
  /** 자료가 바뀜: 받은 것·받는 중인 것을 버린다. 뒤이어 다시 그리는 화면이 새로 받는다. */
  expire(): void;
  /** 서버가 기록을 새로 채움(클라우드 저장이 끝남): 버리고, 듣고 있는 화면에 알린다. */
  renew(): void;
  onRenew(f: () => void): void;
}
export function planLogSource(fetchLog: LogFetch = fetchPlanLog): PlanLogSource {
  let got: { r: PlanLogRead; t: number } | null = null, wait: Promise<PlanLogRead> | null = null, latest: Promise<PlanLogRead> | null = null, had = false;
  const heard: (() => void)[] = [];
  const get = (): Promise<PlanLogRead> => {
    if (got && !got.r.error && Date.now() - got.t <= 5 * 60_000) return Promise.resolve(got.r);
    if (wait) return wait;
    // 받는 사이 버려졌으면(expire) 옛 답을 쓰지 않고 그 뒤에 새로 물은 것을 함께 기다린다(없으면 새로 받는다).
    const mine: Promise<PlanLogRead> = fetchLog().then((r) => {
      if (wait !== mine) return latest && latest !== mine ? latest : get();
      got = { r, t: Date.now() }; had = true; wait = null;
      return r;
    }, (e) => { if (wait === mine) wait = null; throw e; });
    return (latest = wait = mine);
  };
  const expire = () => { got = wait = null; };
  return { get, has: () => had, expire, renew() { expire(); for (const f of heard) f(); }, onRenew(f) { heard.push(f); } };
}

// 서버에 못 보낸 것을 저절로 다시 보내는 한 곳(클라우드 저장·업무일지, 2026-12-29).
// 인터넷이 다시 이어지면 바로, 창으로 돌아오면 방금(30초 안) 해 본 것이 아닐 때 바로, 아니면 30초·1분·2분·4분·5분으로 늘려 다시 해 본다.
const FIRST = 30_000, LONGEST = 5 * 60_000;
export interface KeepTrying { tick(): Promise<void>; now(): Promise<void>; back(): Promise<void>; start(): void }

/** due = 못 보낸 것이 남았고 지금 보내도 되는가. run 의 실패는 보내는 쪽이 화면에 알린다. */
export function keepTrying(o: { due: () => boolean; run: () => Promise<unknown>; now?: () => number }): KeepTrying {
  const clock = o.now ?? Date.now;
  let busy = false, wait = FIRST, next: number | null = null, last = -Infinity;
  const go = async () => {
    if (busy) return;
    busy = true; last = clock();
    try { await o.run(); } catch (e) { console.error("다시 보내기", e); }
    finally { busy = false; }
    next = clock() + (wait = Math.min(wait * (next === null ? 1 : 2), LONGEST));
  };
  return {
    async tick() {
      if (!o.due()) { next = null; wait = FIRST; return; }
      if (next === null) { next = clock() + wait; return; }
      if (clock() >= next) await go();
    },
    async now() { if (o.due()) await go(); },
    async back() { if (clock() - last >= FIRST) await this.now(); },
    start() {
      setInterval(() => { void this.tick(); }, 10_000);
      addEventListener("online", () => { void this.now(); });
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void this.back(); });
    },
  };
}

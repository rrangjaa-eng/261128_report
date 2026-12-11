// 확장 자료가 바뀌면 열린 화면을 저절로 다시 계산한다(제안서 2차 5-2 1번, 2026-12-11).
// 확장(0.11.14부터)은 자료를 쓸 때마다 번호를 고친다. 사이트는 화면이 보이는 동안 몇 초마다, 그리고 창으로 돌아올 때 그 번호만 묻고,
// 바뀌었으면 자료를 다시 받아 모든 화면을 다시 계산한다(다른 탭에서 시작한 수집·평소 조회로 저장된 자료·수집 도중 끝난 단계).
// 옛 확장은 번호를 주지 않으므로(null) 아무것도 하지 않는다.
export interface LiveSync { prime(): Promise<void>; check(): Promise<void>; start(everyMs?: number): void }

export function makeLiveSync(o: { askRev: () => Promise<number | null>; onChange: () => Promise<unknown>; visible: () => boolean }): LiveSync {
  let last: number | null = null, busy = false;
  const read = async () => { try { return await o.askRev(); } catch { return null; } };
  return {
    async prime() { last = await read(); },
    async check() {
      if (busy || !o.visible()) return;
      busy = true;
      try {
        const rev = await read();
        if (rev === null) return;
        if (last === null) { last = rev; return; }
        if (rev === last) return;
        last = rev;
        await o.onChange();
      } finally { busy = false; }
    },
    start(everyMs = 3000) {
      setInterval(() => { void this.check(); }, everyMs);
      document.addEventListener("visibilitychange", () => { void this.check(); });
      addEventListener("focus", () => { void this.check(); });
    },
  };
}

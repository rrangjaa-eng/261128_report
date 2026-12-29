// 확장 자료가 바뀌면 열린 화면을 저절로 다시 계산한다(제안서 2차 5-2 1번, 2026-12-11).
// 확장(0.11.14부터)은 자료를 쓸 때마다 번호를 고친다. 사이트는 화면이 보이는 동안 몇 초마다, 그리고 창으로 돌아올 때 그 번호만 묻고,
// 바뀌었으면 자료를 다시 받아 모든 화면을 다시 계산한다(다른 탭에서 한 수집·직접 열어 본 지급 요청서).
// 수집 중에는(hold) 미룬다: 단계마다 다시 계산·버킷 저장을 하면 반쯤 모은 자료가 기록으로 여러 번 남는다. 수집이 끝나면 한 번 반영한다.
// 옛 확장은 번호를 주지 않으므로(null) 아무것도 하지 않는다.
export interface LiveSync { prime(): Promise<void>; check(): Promise<void>; start(everyMs?: number): void }

export function makeLiveSync(o: { askRev: () => Promise<number | null>; onChange: () => Promise<unknown>; visible: () => boolean; hold?: () => Promise<boolean>; now?: () => number }): LiveSync {
  let last: number | null = null, busy = false;
  // 반영이 실패하면 다음 시도까지 6·12·24·48·60초로 늘려 기다린다(실패한 채 3초마다 다시 그리지 않게, 코덱스 검토 다 묶음 리뷰). 성공하면 처음으로.
  let fails = 0, waitUntil = 0;
  const now = o.now ?? (() => Date.now());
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
        if (o.hold && (await o.hold().catch(() => false))) return;   // 번호를 그대로 두어 끝난 뒤 다시 본다
        // 반영이 끝난 뒤에만 번호를 확정한다. 실패(false·오류)면 다음 확인에서 다시 받는다(코덱스 검토 화면 틀 H06).
        if (fails && now() < waitUntil) return;
        const done = await o.onChange().then((v) => v !== false, () => false);
        if (done) { last = rev; fails = 0; waitUntil = 0; }
        else { fails++; waitUntil = now() + Math.min(3000 * 2 ** fails, 60000); }
      } finally { busy = false; }
    },
    start(everyMs = 3000) {
      setInterval(() => { void this.check(); }, everyMs);
      document.addEventListener("visibilitychange", () => { void this.check(); });
      addEventListener("focus", () => { void this.check(); });
    },
  };
}

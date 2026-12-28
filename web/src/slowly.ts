// 긴 계산을 나눠 돌리는 한 곳(사용자 2026-12-28 「메뉴를 눌러도 한참 걸려서 넘어간다」).
// 계산이 이어지는 동안 브라우저는 누름을 받지 못한다. 계산을 function* 로 적어 묶음마다 yield 하면,
// 뒤에서 돌릴 때는 묶음 사이에 쉬어 누름과 그리기를 먼저 하게 하고(slowly), 값이 급할 때는 쉬지 않고 끝낸다(now). 계산식은 한 벌이다.

const SLICE = 30;   // 이만큼(ms) 이어 돌았으면 쉰다

/** 밀린 누름·그리기를 먼저 하게 한 번 비켜 준다. */
export function breathe(): Promise<void> {
  // setTimeout 은 거듭 부르면 4ms 씩 늦어지고 안 보이는 탭에서는 1초까지 늦어진다.
  return new Promise((done) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); done(); };
    c.port2.postMessage(0);
  });
}
/** 오래 이어 돌았을 때만 쉬는 함수. */
export function pacer(): () => Promise<void> {
  let from = performance.now();
  return async () => { if (performance.now() - from >= SLICE) { await breathe(); from = performance.now(); } };
}

export interface Job<T> {
  /** 남은 것을 쉬지 않고 끝낸다. 이미 끝났으면 그 결과. */
  now(): T;
  /** 쉬어 가며 끝낸다. 그사이 now 를 부르면 이어서 끝낸 결과를 함께 받는다. */
  slowly(): Promise<T>;
  /** 쉬어 가며 끝내기만 한다. 오류는 여기서 던지지 않고, 결과를 쓰는 now 가 던진다. */
  settle(): Promise<void>;
  /** 다 셌는지. */
  done(): boolean;
}
export function job<T>(parts: Generator<void, T, void>): Job<T> {
  let end: { value: T } | { error: unknown } | null = null;
  const step = () => { try { const r = parts.next(); if (r.done) end = { value: r.value }; } catch (error) { end = { error }; } };
  const result = (): T => { if ("error" in end!) throw end.error; return end!.value; };
  const slowly = async () => { const rest = pacer(); while (!end) { step(); if (!end) await rest(); } return result(); };
  return {
    now() { while (!end) step(); return result(); },
    slowly,
    async settle() { try { await slowly(); } catch { /* now 가 다시 던진다 */ } },
    done: () => end !== null,
  };
}

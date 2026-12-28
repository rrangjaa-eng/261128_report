// 화면 검사의 시계. 검사하는 날의 서울 낮 12시에 시작한 것으로 옮겨, 검사가 도는 사이 자정을 넘지 않게 한다.
// 가짜 자료(이 프로세스)와 화면(브라우저)이 같은 시계를 본다: server.mjs 가 맨 먼저 켜고(clock-on.mjs), fakeApi 가 화면에도 넣는다.

/** 지금(ms) → 같은 서울 날 낮 12시까지 옮길 만큼(ms). */
export const noonOffset = (ms) => { const day = 86400e3, kst = ms + 9 * 3600e3; return Math.floor(kst / day) * day + day / 2 - kst; };

/** Date 의 「지금」만 옮긴다. 브라우저에도 글로 넘어가므로 바깥 것을 쓰지 않는다. g.__clock.offset 을 더하면 날짜가 넘어간 것처럼 볼 수 있다. */
export function installClock(offset, g = globalThis) {
  if (g.__clock) return;
  const Real = g.Date, clock = g.__clock = { offset }, now = () => Real.now() + clock.offset;
  g.Date = new Proxy(Real, {
    construct: (t, a, n) => Reflect.construct(t, a.length ? a : [now()], n),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === "now" ? now : Reflect.get(t, k)),
  });
}

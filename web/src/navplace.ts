// 보던 자리(스크롤)를 기억하는 한 곳. 화면 안 「돌아가기」, 브라우저의 뒤로·앞으로, 새로고침이 모두 여기 적힌 자리로 돌아간다.
// 방문(history 한 칸)마다 이름을 붙여 적는다: 같은 주소라도 새로 누르고 들어온 것은 맨 위부터, 되돌아온 것은 보던 자리부터.
const KEY = "navPlace";
export const MAX_PLACES = 60;
/** 화면이 다 그려질 때까지 기다리는 시간. 새로고침하면 자료를 읽고 표를 만드는 동안 표가 짧다. */
const WAIT_MS = 10_000, STEP_MS = 60;

export function keepPlace(m: Readonly<Record<string, number>>, id: string, y: number): Record<string, number> {
  const { [id]: _, ...rest } = m, next = y > 0 ? { ...rest, [id]: Math.round(y) } : rest;
  return Object.fromEntries(Object.entries(next).slice(-MAX_PLACES));
}
export const reached = (b: { scrollHeight: number; clientHeight: number }, y: number): boolean => b.scrollHeight - b.clientHeight >= y - 1;

/** 사용자가 직접 움직인 것인가. 새로고침·뒤로 가기 단축키(F5, Ctrl+R, Alt+←)와 누르고만 있는 키는 아니다: 가려던 자리를 지우면 그 자리를 잃는다. */
export function movesOn(e: Event): boolean {
  if (e.type !== "keydown") return true;
  const k = e as KeyboardEvent;
  if (/^(F\d+|Control|Alt|Meta|Shift)$/.test(k.key) || k.altKey) return false;
  return !(k.ctrlKey || k.metaKey) || /^(Home|End|Arrow)/.test(k.key);
}

export interface Places {
  /** 지금 화면을 떠나기 전에(다른 화면을 그리기 전에). */
  leave(): void;
  /** 지금 방문이 앞서 본 방문으로 되돌아온 것인가(새 화면을 그리기 전에). */
  seen(): boolean;
  /** 새 화면을 그린 뒤. 되돌아온 방문이면 보던 자리로 간다. */
  arrive(): void;
  /** 이 자리로 간다. 표가 짧으면 맨 아래까지 가서 길어지기를 기다리고, 그사이 직접 움직이면 그만둔다. */
  go(y: number): void;
  /** 지금 화면의 스크롤한 자리. */
  now(): number;
}
/** boxOf = 지금 화면의 스크롤 칸(없거나 구르지 않으면 쪽 전체가 구른다). */
export function mountPlaces(boxOf: () => HTMLElement | null): Places {
  const read = (): Record<string, number> => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } };
  const write = (m: Record<string, number>) => { try { sessionStorage.setItem(KEY, JSON.stringify(m)); } catch { /* 못 적으면 맨 위부터 볼 뿐이다 */ } };
  const idOf = (): string | null => { const v = (history.state as { navAt?: unknown } | null)?.navAt; return typeof v === "string" ? v : null; };
  let cur: string | null = null, timer = 0, aim = 0;   // aim: 표가 길어지기를 기다리는 동안 가려는 자리
  history.scrollRestoration = "manual";   // 브라우저가 따로 옮기면 두 자리가 다툰다
  const scrolls = (b: HTMLElement | null): b is HTMLElement => !!b && b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY);
  const stop = () => { clearInterval(timer); timer = aim = 0; };
  for (const ev of ["wheel", "touchmove", "keydown", "pointerdown"]) addEventListener(ev, (e) => { if (movesOn(e)) stop(); }, { passive: true, capture: true });
  const now = () => { const b = boxOf(); return scrolls(b) ? b.scrollTop : scrollY; };
  const save = () => { if (cur) write(keepPlace(read(), cur, aim || now())); };
  addEventListener("pagehide", save);
  function go(y: number) {
    stop();
    if (y <= 0) return;
    aim = y;
    const until = Date.now() + WAIT_MS;
    const step = () => {
      const b = boxOf(), box = scrolls(b) ? b : null;
      // 아직(또는 자료가 줄어 이제는) 짧으면 갈 수 있는 맨 아래로 가고, 길어지는 대로 이어 간다
      if (box) { box.scrollTop = y; box.dataset.y = String(box.scrollTop); } else scrollTo(0, y);
      if (reached(box ?? document.documentElement, y) || Date.now() > until) stop();
    };
    timer = window.setInterval(step, STEP_MS);
  }
  return {
    now, go,
    seen: () => idOf() !== null,
    leave: () => { save(); stop(); },
    arrive() {
      const seen = idOf();
      cur = seen ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      if (seen) go(read()[seen] ?? 0); else history.replaceState({ navAt: cur }, "");
    },
  };
}

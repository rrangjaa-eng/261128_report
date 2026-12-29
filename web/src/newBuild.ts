// 켜 둔 창보다 새 판이 올라갔는지 본다(2026-12-29). 서버가 /api/me 로 지금 판(index.html 이 부르는 첫 스크립트 이름)을 주고, 이 창이 연 것과 견준다.
// 저절로 새로고침하지 않는다: 적던 글을 지키고, 언제 바꿀지는 본인이 정한다.
export const isNewer = (mine: string, server: unknown): boolean => !!mine && typeof server === "string" && !!server && mine !== server;
/** 이 창이 연 판. */
export const myBuild = (): string => document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]')?.getAttribute("src") ?? "";

// 화면이 서버에 말을 거는 한 곳. 시간 제한·로그인 풀림·연결 끊김을 여기서 가려 쉬운 말로 알리고, 큰 글은 압축해 보낸다(2026-12-29).
// 예전: 부르는 곳마다 따로 불러, 로그인이 풀리거나 인터넷이 끊기면 「Failed to fetch」 같은 영어 글만 보였다.
const WAIT = 30_000;
/** 서버가 본문을 풀어 읽게 알리는 머리글(server/app.mjs readBody). */
export const GZIP_MARK = "x-report-gzip";
const BIG = 100_000;   // 이보다 긴 글만 압축(짧은 것은 줄어드는 양이 적다)
const LOGIN = "LoginError";

export async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
/** 이 시간까지 답을 기다리는 부르기(본문을 읽는 동안도 셈). raw 는 시험에서만 넣는다.
 *  X-Requested-With: 구글 로그인 확인(IAP)이 로그인이 풀렸을 때 로그인 화면으로 보내지 않고 401로 답하게 한다. */
export const askWith = (wait: number, raw: typeof fetch = (...a) => fetch(...a)): typeof fetch => async (u, i) => {
  const headers: Record<string, string> = { ...(i?.headers as Record<string, string>), "x-requested-with": "XMLHttpRequest" };
  let body = i?.body;
  if (typeof body === "string" && body.length > BIG) { body = await gzip(body); headers[GZIP_MARK] = "1"; }
  const r = await raw(u, { ...i, ...(body === undefined ? {} : { body }), credentials: "same-origin", headers, signal: AbortSignal.timeout(wait) });
  if (r.status === 401) throw Object.assign(new Error("로그인이 풀렸습니다. 이 화면을 새로고침해 다시 로그인하세요"), { name: LOGIN });
  return r;
};
export const askServer: typeof fetch = askWith(WAIT);

export const needsLogin = (e: unknown): boolean => (e as Error)?.name === LOGIN;
/** 화면에 보일 까닭(문장 끝 마침표 없이). */
export function whyFailed(e: unknown): string {
  const x = e as Error | undefined, m = String(x?.message ?? e);
  if (x?.name === "TimeoutError") return "오래 기다려도 답이 없습니다";
  if (x instanceof TypeError && /fetch|load failed|network/i.test(m)) return "서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요";
  return m;
}

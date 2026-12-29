// 서버의 답을 끝없이 기다리지 않게 하는 한 곳. 답이 안 오면 실패로 알려, 누른 단추가 멈춘 채로 남지 않게 한다(2026-12-29 이체 파일 검토).
const WAIT = 30_000;
/** 같은 부르기에 30초 제한을 더한다(본문을 읽는 동안도 셈). */
export const inTime = (fetchFn: typeof fetch): typeof fetch => (u, i) => fetchFn(u, { ...i, signal: AbortSignal.timeout(WAIT) });
/** 화면에 보일 까닭. */
export const whyFailed = (e: unknown): string => ((e as Error)?.name === "TimeoutError" ? "30초 동안 답이 없음" : String((e as Error)?.message ?? e));

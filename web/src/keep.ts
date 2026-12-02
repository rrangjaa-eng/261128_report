// 새로고침해도 고른 것(표 거르기·찾기·쪽, 작은 탭, 프로젝트 해)이 남게 이 탭의 sessionStorage 에 둔다(2026-12-02 점검 9).
// 저장을 못 해도(사생활 보호 창 등) 화면은 그대로 쓴다.
const P = "keep:";
export function keepGet<T>(key: string): T | undefined {
  try { const v = sessionStorage.getItem(P + key); return v == null ? undefined : (JSON.parse(v) as T); } catch { return undefined; }
}
export function keepSet(key: string, v: unknown): void {
  try { sessionStorage.setItem(P + key, JSON.stringify(v)); } catch { /* 저장 못 해도 괜찮음 */ }
}

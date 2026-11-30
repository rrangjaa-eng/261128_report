// 인트라넷 지급 요청 → 프로젝트. 확장 0.4.2부터 요청·프로젝트 줄에 pro_num(인트라넷 프로젝트 고유번호)이 붙는다.
// pro_num 으로 찾은 프로젝트의 [코드]가 먼저, pro_num 이 없거나 목록에 없을 때만 행사명 [코드]. 둘이 다르면 코드 없음 + 확인 필요.
import { projectCode, type RawRow } from "./journal";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function payProject(pay: RawRow, projects: { code: string; proNum: string }[] = []): { code: string | null; conflict: boolean } {
  const byPro = new Map(projects.filter((p) => p.proNum).map((p) => [p.proNum, p.code]));
  const fromName = projectCode(pay.행사명);
  const fromPro = byPro.get(str(pay.pro_num)) ?? null;
  if (fromPro && fromName && fromPro !== fromName) return { code: null, conflict: true };
  return { code: fromPro ?? fromName, conflict: false };
}

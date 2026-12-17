// 팀 목표(손익·프로젝트 › 팀 목표 칸, 사용자가 넣음) 읽기는 이 파일 한 곳(땜빵 조사 묶음 4, 2026-12-17).
//   예전엔 대표 보고(≤100)·예산(<100)·결산 팀 예산(≤100)·입력 칸이 범위를 따로 정했다.
/** 팀 id = "d" + 분개장 부서 코드(화면 id 로 쓸 수 있게 글자 정리). 목표 칸 이름 "<팀 id>"·"<팀 id>:rate" 의 열쇠. */
export const teamIdOf = (deptCode: string) => `d${deptCode}`.replace(/[^\w가-힣-]/g, "_");
/** 목표 수익률(%)로 쓸 수 있는 값: 0 이상 100 미만(100%면 원가가 0이라 예산·보고에 못 씀). */
export const isGoalRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100;
/** 부서 코드의 목표 수익률(%). 없거나 쓸 수 없는 값이면 null. */
export function goalRateOf(targets: Record<string, unknown> | undefined | null, deptCode: string): number | null {
  const v = targets?.[`${teamIdOf(deptCode)}:rate`];
  return isGoalRate(v) ? v : null;
}

// 팀 목표(프로젝트 › 팀 목표 칸, 사용자가 넣음) 읽기는 이 파일 한 곳(땜빵 조사 묶음 4, 2026-12-17).
//   예전엔 대표 보고(≤100)·예산(<100)·결산 팀 예산(≤100)·입력 칸이 범위를 따로 정했다.
import { putCells, updateStored, type Backend, type CellEdits } from "../localstore";

/** 저장 열쇠와 꼴: 해 → (칸 이름 → 값). */
export const TEAM_TARGETS = "teamTargets";
export type TeamTargets = Record<string, Record<string, number>>;
export const readTeamTargets = (v: unknown): TeamTargets => (v && typeof v === "object" && !Array.isArray(v) ? (v as TeamTargets) : {});
/** 그 해의 고친 칸만 저장 직전 값에 넣는다. 돌려준 값이 새 목표. 실패 알림은 updateStored. */
export const saveTeamGoals = (backend: Backend, year: string, edits: CellEdits<number>): Promise<TeamTargets> =>
  updateStored(backend, TEAM_TARGETS, readTeamTargets, (cur) => ({ ...cur, [year]: putCells(cur[year], edits) }));

/** 팀 id = "d" + 분개장 부서 코드(화면 id 로 쓸 수 있게 글자 정리). 목표 칸 이름 "<팀 id>"·"<팀 id>:rate" 의 열쇠. */
export const teamIdOf = (deptCode: string) => `d${deptCode}`.replace(/[^\w가-힣-]/g, "_");
/** 목표 수익률(%)로 쓸 수 있는 값: 0 이상 100 미만(100%면 원가가 0이라 예산·보고에 못 씀). */
export const isGoalRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100;
/** 부서 코드의 목표 수익률(%). 없거나 쓸 수 없는 값이면 null. */
export function goalRateOf(targets: Record<string, unknown> | undefined | null, deptCode: string): number | null {
  const v = targets?.[`${teamIdOf(deptCode)}:rate`];
  return isGoalRate(v) ? v : null;
}

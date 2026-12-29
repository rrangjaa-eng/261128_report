// 자료 수집이 끝난 뒤 화면에 남길 것을 정하는 한 곳(문제 분석 2026-12-29 8-1·8-10). 결과 기록은 확장(extension/src/runlog.js)이 하고 여기는 읽기만 한다.
// 전에는 확장 메모리와 이 화면의 변수에만 있어, 모으는 중에 새로고침하거나 크롬이 확장을 다시 시작하면 못 받은 자료도 달라진 것도 사라졌다.
import type { Captures } from "./localstore";
import type { RunStatus, RunStep } from "./view";

/** 단계 하나를 마지막으로 받아 본 결과. label 은 확장 0.11.47부터. */
export interface StepTry { at: string; state: string; note: string; label?: string }
export type LastTries = Record<string, StepTry>;
export interface Miss { label: string; at: string; state: string; note: string }

/** 묶음의 단계 가운데 마지막에 다 받지 못한 것. 그 뒤에 받은 자료(got = 묶음에서 가장 오래된 자료를 받은 때)가 있으면 뺀다. */
export function groupMiss(steps: readonly string[], last: LastTries | undefined, got: string): Miss[] {
  return steps.flatMap((id) => {
    const x = last?.[id];
    return !x || x.state === "끝" || (got && Date.parse(got) > Date.parse(x.at)) ? [] : [{ label: x.label ?? "", at: x.at, state: x.state, note: x.note }];
  });
}

const LEFT = ["못 함", "일부 못 함", "멈춤"];
/** 모으는 중이 아닐 때 위에 보일 것: 이 화면에서 방금 끝난 수집의 못 한 단계. 전에 끝난 것은 표의 그 줄에 적히므로(last 를 주는 확장) 되풀이하지 않는다. */
export const idleRun = (st: RunStatus, justEnded: boolean): RunStatus =>
  ({ ...st, steps: justEnded || !st.last ? st.steps.filter((s: RunStep) => LEFT.includes(s.state)) : [] });

/** 모으는 중이었는데 끝난 때도 단계도 없이 멈춰 있다 = 크롬이 확장을 다시 시작했다(결과를 남기지 않는 0.11.46까지). */
export const wasCut = (wasRunning: boolean, st: RunStatus): boolean => wasRunning && !st.running && !st.finishedAt && !st.steps.length;

/** 모으기 직전의 자료와 불일치. 늘 이 브라우저에 둔다: 매시간 자동 수집은 사이트를 열지 않은 동안에도 끝나므로, 마지막으로 본 자료를 두어야 견줄 수 있다. startedAt = 그 자료를 읽은 때. */
export const COLLECT_BEFORE = "collectBefore";
export interface Baseline { startedAt: string; before: Captures; fails: string[] }
export const baselineOf = (startedAt: string, before: Captures, fails: ReadonlySet<string>): Baseline => ({ startedAt, before, fails: [...fails] });
export function readBaseline(v: unknown): Baseline | null {
  const b = v as Partial<Baseline> | null;
  return b && typeof b.startedAt === "string" && !!b.before && typeof b.before === "object" && Array.isArray(b.fails) ? b as Baseline : null;
}
/** 직전 자료를 남긴 그 수집이 끝났나. 시각은 같은 컴퓨터(사이트와 확장)의 것이다. */
export const afterRun = (b: Baseline | null, st: RunStatus): boolean => !!b && !st.running && !!st.finishedAt && Date.parse(st.finishedAt) >= Date.parse(b.startedAt);
/** 두 자료의 조각이 모두 같은 때 받은 것인가(같으면 직전 자료를 다시 쓰지 않는다). */
export function sameParts(a: Captures, b: Captures): boolean {
  const sig = (c: Captures) => Object.entries(c).flatMap(([k, x]) => Object.entries(x.parts).map(([p, v]) => `${k}/${p}/${v.at}`)).sort().join("|");
  return sig(a) === sig(b);
}

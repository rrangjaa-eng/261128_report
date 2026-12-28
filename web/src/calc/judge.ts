// 판단 한 곳의 공통 꼴(판단 구조 2단계, 2026-12-25). 주제마다 대상 전체를 넣고, 대상 하나하나가 반드시 네 상태 중 하나와 까닭을 얻는다.
// 예전에는 조건에 안 맞는 대상을 목록에서 빼기만 해서, 뺐다는 사실이 어디에도 남지 않았다(빈틈 점검 26가지의 원인).
// 규칙은 주제의 계산 파일에 하나씩 있고(calc/unbilled·unplannedpay·minusbalance·prepaid·requestjudge·profitgap·advice, 첫 화면 입력은 homeJudge), 여기는 꼴과 보류만 정한다.
import { linesOf } from "./how";
import { heldBy, type Hold, type JudgeKind } from "./freshness";

/** 끝남 = 더 할 일 없음, 지켜보는 중 = 때가 되면 저절로 풀리거나 다시 판단함, 물어볼 것 = 사용자가 답할 것, 판단 못 함 = 자료가 모자라 결론을 못 냄. */
export const JUDGE_STATES = ["끝남", "지켜보는 중", "물어볼 것", "판단 못 함"] as const;
export type JudgeState = (typeof JUDGE_STATES)[number];
/** rule = 이 결론을 낸 규칙 이름(시험·집계용), why = 사람이 읽는 까닭. */
export interface Verdict { rule: string; state: JudgeState; why: string }
export interface Judgement extends Verdict { topic: string; target: string; name: string }

export const done = (rule: string, why: string): Verdict => ({ rule, state: "끝남", why });
export const watch = (rule: string, why: string): Verdict => ({ rule, state: "지켜보는 중", why });
export const ask = (rule: string, why: string): Verdict => ({ rule, state: "물어볼 것", why });
export const unsure = (rule: string, why: string): Verdict => ({ rule, state: "판단 못 함", why });

/** 시스템이 끝낸 것을 본인이 다시 열 때 확인함 칸에 금액 대신 적는 표시. */
export const REOPENED = "다시 엶";
/** 본인이 확인함(문제 없음)으로 내린 대상: 물어볼 것이었으면 끝남. 규칙 이름은 남겨 목록(점검 줄)이 같은 대상을 찾을 수 있게 한다. */
export const seenDone = (v: Verdict, seen: boolean): Verdict => (seen && v.state === "물어볼 것" ? done(v.rule, "확인함으로 내렸습니다.") : v);

/** 기대는 자료가 보류면 결론을 내지 않는다. 보류가 아니면 null. */
export function heldVerdict(kind: JudgeKind, holds: readonly Hold[]): Verdict | null {
  const h = heldBy(kind, holds);
  return h.length ? unsure("held", linesOf(...h.map((x) => x.why))) : null;
}

/** 주제 하나의 판단: 넣은 대상 수 = 나온 판단 수. fn 은 결론을 비울 수 없다(Verdict 를 꼭 돌려줌). */
export function judgeAll<T>(topic: string, targets: readonly T[], id: (t: T) => { target: string; name: string }, fn: (t: T) => Verdict, held: Verdict | null = null): Judgement[] {
  return targets.map((t) => ({ topic, ...id(t), ...(held ?? fn(t)) }));
}

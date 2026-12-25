// 자료를 판단에 써도 되는지 한 곳(2026-12-25 판단 구조 1단계, 사용자 카드 「7일」).
// 자료가 7일 넘게 오래됐거나 일부만 받았으면 그 자료에 기대는 판단은 하지 않고(보류) 까닭을 알린다. 「없음」과 「모름」은 다르다.
// 대표 보고 막기(report/gate.ts)·첫 화면 판단(calc/advice.ts·homeJudge.ts)·점검(report/checkEvidence.ts)이 모두 이 판정을 쓴다.
import type { Captures } from "../localstore";
import { dataParts, receivedAt } from "../profile";
import { daysBetween, seoulDayOf } from "./util";

/** 자료가 이만큼(날) 넘게 오래되면 쓰지 않는다. 예전 프로그램 '위험_자료경과일' 기본값과 같다. */
export const STALE_DAYS = 7;

/** 점검이 자료 자체를 보는 것이면(오래됨·빠진 행) 그 자료와 까닭. 보류 줄이 같은 말을 이미 하면 또 묻지 않는다(sameAsHold). */
export type HoldOf = Pick<Hold, "id" | "state">;
export const SAME_AS_HOLD = "그 자료의 판단 보류 줄과 같은 말입니다.";
/** 어긋난 점검이 자료 보류 줄과 같은 말인지: 점검 문장(calc/advice.ts)과 점검 줄(homeJudge.ts)이 함께 쓴다. */
export const sameAsHold = (c: { status: string; holdOf?: HoldOf }, holds: readonly Hold[]): boolean =>
  c.status === "fail" && !!c.holdOf && holds.some((h) => h.id === c.holdOf!.id && h.state === c.holdOf!.state);
export type SourceId = "book" | "plan" | "requests" | "projects";
export interface Hold { id: SourceId; name: string; state: "없음" | "모름" | "오래됨" | "일부"; why: string;
  /** 이 자료 때문에 보류한 점검 수와 그 안의 처리할 건수(report/checkEvidence.ts holdChecks 가 센다). */ checks?: number; rows?: number }
export interface AgeInput {
  /** 오늘 YYYYMMDD(서울). */
  today: string;
  /** 분개장은 마지막 전표일(장부일), 나머지는 받은 날. YYYYMMDD, 없으면 null, 날짜를 모르면 "". */
  book: string | null; plan: string | null; requests: string | null; projects: string | null;
  /** 원본보다 적게 받은 자료. */
  partial?: readonly SourceId[];
}

const NAMES: Record<SourceId, string> = { book: "분개장", plan: "자금계획", requests: "지급 요청", projects: "인트라넷 프로젝트" };
const SCREEN: Record<SourceId, string> = { book: "위하고 분개장", plan: "위하고 자금계획", requests: "인트라넷 지급 요청", projects: "인트라넷 프로젝트" };
const IDS: readonly SourceId[] = ["book", "plan", "requests", "projects"];
const ymd = (s: string) => s.replace(/\D/g, "").slice(0, 8);
const md = (d: string) => `${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일`;
/** 받침이 있으면 앞 글자, 없으면 뒤 글자. */
const josa = (s: string, a: string, b: string) => ((s.charCodeAt(s.length - 1) - 0xac00) % 28 ? a : b);

/** 자료를 받은 날(YYYYMMDD, 가장 늦게 받은 조각의 서울 날짜). 받은 자료 조각이 없으면 null, 날짜를 모르면 "". */
export function receivedOn(c: Captures, source: string): string | null {
  if (!dataParts(c[source]).length) return null;
  const d = ymd(seoulDayOf(receivedAt(c[source])));
  return d.length === 8 ? d : "";
}

/** 판단에 쓰지 않을 자료와 까닭. 자금계획·분개장은 없어도 보류, 지급 요청·프로젝트는 받은 적이 없으면 견줄 것이 없어 대상이 아니다. */
export function sourceHolds(x: AgeInput): Hold[] {
  return IDS.flatMap((id): Hold[] => {
    const d = x[id] === null ? null : ymd(x[id]), name = NAMES[id], hold = (state: Hold["state"], why: string) => [{ id, name, state, why }];
    if (d === null) return id === "requests" || id === "projects" ? [] : hold("없음", `${name}${josa(name, "이", "가")} 없습니다. ${SCREEN[id]}${josa(name, "을", "를")} 모으세요.`);
    if (d.length !== 8) return hold("모름", `${name}${josa(name, "을", "를")} 언제 받았는지 알 수 없습니다. ${SCREEN[id]}${josa(name, "을", "를")} 다시 모으세요.`);
    const days = daysBetween(d, x.today);
    if (days > STALE_DAYS) return hold("오래됨", id === "book" ? `분개장 마지막 날(${md(d)})이 오늘보다 ${days}일 앞입니다. 위하고 분개장을 다시 모으세요.`
      : `${name}${josa(name, "을", "를")} 받은 지 ${days}일 지났습니다(${md(d)}). 다시 모으세요.`);
    if (x.partial?.includes(id)) return hold("일부", `${name}에 빠진 행이 있습니다(일부만 받음). ${SCREEN[id]}${josa(name, "을", "를")} 다시 모으세요.`);
    return [];
  });
}

/** 판단마다 기대는 자료. 하나라도 보류면 그 판단을 하지 않는다. */
const NEEDS = {
  "cash-low": ["book", "plan", "requests"],
  suspense: ["book", "plan", "requests"],
  aging: ["book"],
  dup: ["book"],
  "unplanned-payables": ["book", "plan"],
  "unplanned-requests": ["book", "plan", "requests"],
  minus: ["book"],
  prepaid: ["book", "projects"],
  invoice: ["book", "projects"],
  gap: ["book", "projects", "requests"],
  loan: ["book"],
} as const satisfies Record<string, readonly SourceId[]>;
export type JudgeKind = keyof typeof NEEDS;

export const heldFor = (needs: readonly SourceId[], holds: readonly Hold[]): Hold[] => holds.filter((h) => needs.includes(h.id));
/** 잔액이 모자란다는 경고는 자료 일부가 빠졌다고 끄지 않는다. 결론을 내되 일부가 빠진 값이라고 적는다(partFor). */
const WARNS: ReadonlySet<JudgeKind> = new Set<JudgeKind>(["cash-low"]);
const stops = (kind: JudgeKind, h: Hold) => !(h.state === "일부" && WARNS.has(kind));
export const heldBy = (kind: JudgeKind, holds: readonly Hold[]): Hold[] => heldFor(NEEDS[kind], holds).filter((h) => stops(kind, h));
/** 보류하지 않지만 일부가 빠진 채 쓴 자료. */
export const partFor = (kind: JudgeKind, holds: readonly Hold[]): Hold[] => heldFor(NEEDS[kind], holds).filter((h) => !stops(kind, h));

export const KIND_NAMES: Record<JudgeKind, string> = {
  "cash-low": "잔액 부족", suspense: "가수금 상환", aging: "오래된 미수", dup: "중복 전표", "unplanned-payables": "계획에 없는 미지급", minus: "마이너스로 남은 채무", prepaid: "오래된 선급금",
  "unplanned-requests": "계획에 없는 지급 요청", invoice: "계산서 미발행", gap: "프로젝트 차이", loan: "차입금 만기",
};
/** 이 자료가 보류되면 하지 않는 판단 이름. */
export const heldNames = (h: Hold): string[] => (Object.keys(NEEDS) as JudgeKind[]).filter((k) => heldBy(k, [h]).length).map((k) => KIND_NAMES[k]);

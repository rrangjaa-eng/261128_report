// 역할 다섯과 한 줄 이름표(사용자 2026-12-25 「대표가 이 업무일지를 본다고 생각하고 직원의 역할이 잘 보일 수 있도록」).
// 역할은 업무 종류(worktype.ts)에서 정해진다: 따로 저장하지 않으므로 종류를 고치면 역할도 함께 바뀐다.
// 이름표 「무엇을 했나」·「왜 시작했나」는 적어 둔 값 → 전에 고친 같은 표현 → 글의 단어 순서로 읽고, 모르면 비워 둔다(지어내지 않음).
import { phraseKey } from "./area";
import { madeKind } from "./drafts";
import { looseEvents } from "./events";
import type { Detail, Entry, Role, Trigger, Worklog } from "./model";
import { forReport } from "./model";
import { EVENT_TYPE, guessType, type WorkType } from "./worktype";

export const DUTIES = ["회계·세무", "자금", "인사·급여", "구매·카드", "총무"] as const;
export type Duty = (typeof DUTIES)[number];
/** 담당 업무: 업무 보고 첫 장의 「업무 총괄」 표에 적는 글(사용자 승인 시안 2026-12-25). */
export const DUTY_SCOPE: Record<Duty, string> = {
  "회계·세무": "전표 입력, 계산서 발행·증빙 확인, 프로젝트 수익 확인, 세금 신고", 자금: "지급요청 확인·이체, 입금·미수 확인, 자금 보고", "인사·급여": "급여·4대보험, 입퇴사 서류, 채용, 지원금",
  "구매·카드": "법인카드 증빙, 구매, 임대·계약", 총무: "사무실·차량·보험, 서류 발급, 교육",
};
export const DUTY_OF: Record<WorkType, Duty> = {
  "매출 세금계산서 발행": "회계·세무", "매입 계산서·증빙 확인": "회계·세무", "전표 입력·장부 정리": "회계·세무", "프로젝트 수익 확인": "회계·세무", "세금 신고": "회계·세무", "사업·기타소득 확인증": "회계·세무", 연말정산: "회계·세무",
  "지급요청 확인·지급": "자금", "입금·미수 확인": "자금", "은행·대출·예금": "자금", "자금계획·대표 보고": "자금",
  "급여·4대보험·퇴직연금": "인사·급여", "입퇴사 서류·증명서": "인사·급여", 채용: "인사·급여", "정부 지원금 신청": "인사·급여",
  "법인카드 내역·영수증 정리": "구매·카드", "카드 결제·반출 지원": "구매·카드", "구매·대관·계약": "구매·카드",
  "사무실·차량·보험": "총무", "회사 서류 발급·제출": "총무", "내부 절차·교육·안내": "총무", 회의: "총무", "그 밖의 업무": "총무",
};

type Target = Pick<Entry, "text"> & Partial<Pick<Entry, "drafts" | "detail">>;
type Learnt = Pick<Worklog, "typeLearn" | "roleLearn" | "triggerLearn">;
export const dutyOf = (e: Target, wl: Learnt): Duty => DUTY_OF[guessType(e, wl).type];

const ACTS: [Role, RegExp][] = [
  ["최종 승인", /승인(?!\s?(?:요청|대기|전))/g],
  ["제안", /제안/g],
  ["조율", /(?<!결재\s?|지급\s?)요청(?!\s?(?:건|으로|에|받|을 받))|안내|문의(?!에)|회신|공지|협의|조율|독려/g],
  ["검토", /확인(?!증|서)|점검|검토|대조|비교/g],
  ["직접 처리", /발행|입력|작성|제출|신청|이체|송금|지급(?!\s?요청)|등록|정리|처리|발급|수정|구매|주문|결제|발송|전달|신고(?!서)|보고했|지정|보관|예약|해지|갱신|수령|계산(?!서)|출금|고침|상신/g],
];
/** 무엇을 했나. 글에서는 마지막에 나온 동작(우리말은 끝에 한 일이 온다). */
export function guessRole(e: Target, wl: Learnt): { role: Role | null; why: string } {
  if (e.detail?.role) return { role: e.detail.role, why: "적어 둔 값" };
  const learnt = wl.roleLearn?.[phraseKey(e.text)];
  if (learnt) return { role: learnt.role, why: "전에 고친 같은 표현" };
  const made = madeKind(e);
  if (made) return { role: made === "전표" || made === "자금계획 등록" ? "직접 처리" : made === "프로젝트 수익 확인" ? "검토" : "최종 승인", why: "전표·승인 기록" };
  let best: { role: Role; at: number; word: string } | null = null;
  for (const [role, re] of ACTS) for (const m of e.text.matchAll(re)) if (!best || m.index > best.at) best = { role, at: m.index, word: m[0] };
  return best ? { role: best.role, why: `「${best.word}」` } : { role: null, why: "맞는 단어 없음" };
}
const WHYS: [Trigger, RegExp][] = [
  ["대표 지시", /대표(?:님)?(?:의|이|께서)?\s?(?:지시|요청(?!\s?(?:드|했|하))|문의(?!\s?(?:드|했|하)))/],
  ["다른 부서 요청", /(?:팀|팀장|부서|직원|담당자)(?:의|이|에서)?\s?(?:요청|문의|부탁)(?!\s?(?:드|했|하))/],
  ["스스로", /발견|찾아내|찾아\s|이상을 확인/],
];
/** 왜 시작했나. 내가 남에게 부탁한 것(「○○팀에 요청했다」)은 요청받은 일로 보지 않는다. */
export function guessTrigger(e: Target, wl: Learnt): { trigger: Trigger | null; why: string } {
  if (e.detail?.trigger) return { trigger: e.detail.trigger, why: "적어 둔 값" };
  const learnt = wl.triggerLearn?.[phraseKey(e.text)];
  if (learnt) return { trigger: learnt.trigger, why: "전에 고친 같은 표현" };
  for (const [trigger, re] of WHYS) { const m = re.exec(e.text); if (m) return { trigger, why: `「${m[0].trim()}」` }; }
  return { trigger: null, why: "맞는 단어 없음" };
}

/** 고치면 그 일지에 적고, 같은 표현도 기억한다. null = 비움. */
function setLabel<K extends "role" | "trigger">(wl: Worklog, id: string, k: K, v: Detail[K] | null, now: string): Worklog {
  return { ...wl, entries: wl.entries.map((x) => {
    if (x.id !== id) return x;
    const { [k]: _old, ...rest } = x.detail ?? {};
    const detail: Detail = v ? { ...rest, [k]: v } : rest;
    const { detail: _d, ...e } = x;
    return { ...e, ...(Object.keys(detail).length ? { detail } : {}), updatedAt: now };
  }) };
}
export function setRole(wl: Worklog, id: string, role: Role | null, now: string): Worklog {
  const key = phraseKey(wl.entries.find((x) => x.id === id)?.text ?? ""), next = setLabel(wl, id, "role", role, now);
  return key ? { ...next, roleLearn: { ...(wl.roleLearn ?? {}), [key]: { role, at: now } } } : next;
}
export function setTrigger(wl: Worklog, id: string, trigger: Trigger | null, now: string): Worklog {
  const key = phraseKey(wl.entries.find((x) => x.id === id)?.text ?? ""), next = setLabel(wl, id, "trigger", trigger, now);
  return key ? { ...next, triggerLearn: { ...(wl.triggerLearn ?? {}), [key]: { trigger, at: now } } } : next;
}

/** 업무 보고 첫 장의 처리 내역에 먼저 쓸 일지(업무 구분 → 일지 id). 비우면 시스템이 고른다. */
export type DutyPicks = Partial<Record<Duty, string[]>>;
/** 역할별 건수(한 주 화면): 그 기간 일지 + 일지로 옮기지 않은 처리 기록. */
export function dutyCounts(wl0: Worklog, start: string, end: string): Map<Duty, number> {
  const wl = forReport(wl0), n = new Map<Duty, number>(DUTIES.map((d) => [d, 0])), add = (d: Duty) => n.set(d, n.get(d)! + 1);
  for (const e of wl.entries) if (!e.deleted && e.date >= start && e.date <= end) add(dutyOf(e, wl));
  for (const ev of looseEvents(wl, start, end)) add(DUTY_OF[EVENT_TYPE[ev.type]]);
  return n;
}

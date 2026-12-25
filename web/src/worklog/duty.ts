// 역할 다섯과 한 줄 이름표(사용자 2026-12-25 「대표가 이 업무일지를 본다고 생각하고 직원의 역할이 잘 보일 수 있도록」).
// 역할은 업무 종류(worktype.ts)에서 정해진다: 따로 저장하지 않으므로 종류를 고치면 역할도 함께 바뀐다.
// 이름표 「무엇을 했나」·「왜 시작했나」는 적어 둔 값 → 전에 고친 같은 표현 → 글의 단어 순서로 읽고, 모르면 비워 둔다(지어내지 않음).
import { phraseKey } from "./area";
import type { Detail, Entry, Role, SiteEvent, SiteEventType, Trigger, Worklog } from "./model";
import { entryOrder, evDismissed, forReport, TRIGGER_NAME } from "./model";
import { guessType, type WorkType } from "./worktype";

export const DUTIES = ["회계·세무", "자금", "인사·급여", "구매·카드", "총무"] as const;
export type Duty = (typeof DUTIES)[number];
/** 하는 까닭: 늘 하는 일도 작아 보이지 않게 역할마다 한 번만 적는다. */
export const DUTY_WHY: Record<Duty, string> = {
  "회계·세무": "회사 숫자를 정확히 맞춥니다", 자금: "줄 것은 주고 받을 것은 받습니다", "인사·급여": "급여, 채용, 지원금을 챙깁니다",
  "구매·카드": "필요한 것을 제때, 규정대로 삽니다", 총무: "사무실과 서류, 교육을 관리합니다",
};
export const DUTY_OF: Record<WorkType, Duty> = {
  "매출 세금계산서 발행": "회계·세무", "매입 계산서·증빙 확인": "회계·세무", "전표 입력·장부 정리": "회계·세무", "세금 신고": "회계·세무", "사업·기타소득 확인증": "회계·세무", 연말정산: "회계·세무",
  "지급요청 확인·지급": "자금", "입금·미수 확인": "자금", "은행·대출·예금": "자금", "자금계획·대표 보고": "자금",
  "급여·4대보험·퇴직연금": "인사·급여", "입퇴사 서류·증명서": "인사·급여", 채용: "인사·급여", "정부 지원금 신청": "인사·급여",
  "법인카드 내역·영수증 정리": "구매·카드", "카드 결제·반출 지원": "구매·카드", "구매·대관·계약": "구매·카드",
  "사무실·차량·보험": "총무", "회사 서류 발급·제출": "총무", "내부 절차·교육·안내": "총무", 회의: "총무", "그 밖의 업무": "총무",
};
const EVENT_DUTY: Record<SiteEventType, Duty> = { "이체 파일": "자금", "대표 보고 인쇄": "자금", "경영관리 보고 인쇄": "자금", "대표 보고 고침": "자금", "자료 수집": "회계·세무" };

type Target = Pick<Entry, "text"> & Partial<Pick<Entry, "drafts" | "detail">>;
type Learnt = Pick<Worklog, "typeLearn" | "roleLearn" | "triggerLearn">;
export const dutyOf = (e: Target, wl: Learnt): Duty => DUTY_OF[guessType(e, wl).type];

const ACTS: [Role, RegExp][] = [
  ["최종 승인", /승인(?!\s?(?:요청|대기|전))/g],
  ["제안", /제안/g],
  ["조율", /(?<!결재\s?)요청(?!\s?(?:건|으로|에|받|을 받))|안내|문의(?!에)|회신|공지|협의|조율|독려/g],
  ["검토", /확인(?!증|서)|점검|검토|대조|비교/g],
  ["직접 처리", /발행|입력|작성|제출|신청|이체|송금|지급(?!\s?요청)|등록|정리|처리|발급|수정|구매|주문|결제|발송|전달|신고(?!서)|보고했|지정|보관|예약|해지|갱신|수령|계산(?!서)|출금|고침|상신/g],
];
/** 무엇을 했나. 글에서는 마지막에 나온 동작(우리말은 끝에 한 일이 온다). */
export function guessRole(e: Target, wl: Learnt): { role: Role | null; why: string } {
  if (e.detail?.role) return { role: e.detail.role, why: "적어 둔 값" };
  const learnt = wl.roleLearn?.[phraseKey(e.text)];
  if (learnt) return { role: learnt.role, why: "전에 고친 같은 표현" };
  const made = e.drafts?.find((d) => d.made)?.id;
  if (made) return { role: made.startsWith("초안|전표|") ? "직접 처리" : "최종 승인", why: "전표·승인 기록" };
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

// ───────── 역할별 요약: 화면(업무 보고 탭)과 인쇄본(대표용 첫 장)이 이것 하나로 센다 ─────────
export type DutyPicks = Partial<Record<Duty, string[]>>;
export interface DutyNote { entry: Entry; tag: string; text: string }
export interface DutyRow { duty: Duty; why: string; count: number; entries: Entry[]; notes: DutyNote[] }

/** 일지로 옮기지 않았고 「안 씀」도 아닌 처리 기록(이체·대표 보고 작성 등). 이미 일지가 된 것은 일지로 센다. */
export function looseEvents(wl: Worklog, start: string, end: string): SiteEvent[] {
  const used = new Set(wl.entries.filter((e) => !e.deleted).map((e) => e.fromEvent).filter(Boolean));
  return (wl.events ?? []).filter((ev) => ev.date >= start && ev.date <= end && !used.has(ev.id) && !evDismissed(wl, ev.id));
}
const RANK: Record<Trigger, number> = { 스스로: 0, "대표 지시": 1, "다른 부서 요청": 2 };
const PARTS: [string, (d: Detail) => string | undefined][] = [["까닭", (d) => d.problem], ["조치", (d) => d.action], ["결과", (d) => d.result]];
/** 한 일 + 적어 둔 칸만. 안 적은 칸은 말하지 않는다. */
function noteText(e: Entry): string {
  const xs = PARTS.map(([n, f]) => { const v = e.detail && f(e.detail)?.trim(); return v ? `${n}: ${v}` : ""; }).filter(Boolean);
  return [e.text.trim(), ...xs].map((x) => x.replace(/[.\s]+$/, "")).join(". ");
}
const richness = (e: Entry) => PARTS.filter(([, f]) => e.detail && f(e.detail)?.trim()).length + (e.detail?.impact ? 1 : 0);

export function dutySummary(wl0: Worklog, start: string, end: string, picks: DutyPicks = {}): DutyRow[] {
  const wl = forReport(wl0), evs = looseEvents(wl, start, end);
  const by = new Map<Duty, Entry[]>(DUTIES.map((d) => [d, []]));
  for (const e of wl.entries) if (!e.deleted && e.date >= start && e.date <= end) by.get(dutyOf(e, wl))!.push(e);
  return DUTIES.map((duty) => {
    const entries = by.get(duty)!.sort(entryOrder);
    const label = (e: Entry) => { const t = guessTrigger(e, wl).trigger; return { e, t, rank: t ? RANK[t] : 3 }; };
    const own = (picks[duty] ?? []).flatMap((id) => entries.filter((e) => e.id === id));
    const auto = () => entries.map(label).sort((a, b) => a.rank - b.rank || richness(b.e) - richness(a.e) || entryOrder(b.e, a.e)).slice(0, 1).map((x) => x.e);
    const notes = (own.length ? own.slice(0, 2) : auto()).map((e): DutyNote => { const { t } = label(e); return { entry: e, tag: t ? TRIGGER_NAME[t] : "", text: noteText(e) }; });
    return { duty, why: DUTY_WHY[duty], count: entries.length + evs.filter((ev) => EVENT_DUTY[ev.type] === duty).length, entries, notes };
  });
}

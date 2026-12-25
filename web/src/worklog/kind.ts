// 업무 구분(정기·요청 이슈 대응·개선)을 사이트가 정한다(사용자 2026-12-25 「시스템이 판단하게 해」). 성과로 세는지는 이 구분과 결과로 정해진다.
// 외부 AI 없이 규칙으로만. 까닭(why)을 화면에 보이고, 한 번 고치면 그 표현을 기억한다(분야 area.ts 와 같은 방식).
// 규칙은 2026년 실제 일지 1,000건에 대어 보고 다듬었다. 「다른 부서 요청」은 대부분 평소 일이라 신호로 쓰지 않는다.
import { phraseKey } from "./area";
import { entryKind, type Entry, type WorkKind, type Worklog } from "./model";

export interface KindGuess { kind: WorkKind; why: string }

/** 일하는 방법을 새로 정하거나 바꿈. 거래처·개인에게 방법을 알려 준 것(「결제 방법 안내」)은 아니다. */
const IMPROVE = /개선|자동화|매뉴얼|일원화|표준화|의무화|전사(?:에)?\s?공지|필수\s?기재|규(?:칙|정)\s?제정|(?:절차|양식|서식|기준|방식|규정|체계|프로세스)\S{0,2}\s*(?:추가|신설|마련|변경|바꾸|바꿨|바꿔|개편|정비|통일|만들|도입|수립)|양식대로\s*(?:요청|제출|작성)하(?:게|도록)/;
/** 잘못된 것·평소와 다른 것을 찾거나 바로잡음. 되풀이하는 일이라도 이 말이 있으면 이슈. 「계정정보」의 「정정」은 아니다. */
const ISSUE = /오류|잘못|이중|중복|누락|불일치|오입금|오지급|오발행|과다|초과\s?(?:지급|청구)|분쟁|보류|반려|(?<!계)정정|맞지 않|차액|평소와 다른|결제 실패|거래\s?거절|승인\s?거절|입금자\s?(?:모름|불명|미상)|계좌\s?변경|수정\s?(?:세금)?\s?계산서|(?:취소|수정)\s?(?:후|하고|해서)?\s?(?:재?발행|발급)|(?<!기)재발행/;
/** 드물면 이슈, 여러 날 되풀이하면 평소 일. */
const MAYBE = /미지급|미수금|미수취|미결제|미발행|미신고|지원금|장려금|보조금|환급|환불|재계산|해지|연체|체납|독촉/;
const REPEAT_DAYS = 3;

/** 글의 머리말(「_」·「(」·「:」 앞, 숫자·기호 뺌). 「미수금_○○상사」처럼 같은 일을 묶는 말. */
const headOf = (t: string) => phraseKey(t.split(/[_(:：]/)[0]).replace(/ /g, "");
const daysCache = new WeakMap<readonly Entry[], Map<string, Set<string>>>();
function daysOf(entries: readonly Entry[], text: string): number {
  let m = daysCache.get(entries);
  if (!m) {
    m = new Map();
    for (const e of entries) if (!e.deleted) { const h = headOf(e.text), s = m.get(h); if (s) s.add(e.date); else m.set(h, new Set([e.date])); }
    daysCache.set(entries, m);
  }
  const h = headOf(text);
  return h ? m.get(h)?.size ?? 0 : 0;
}

type Target = Pick<Entry, "text"> & Partial<Pick<Entry, "caseId" | "detail" | "drafts">>;
export function guessKind(e: Target, wl: Pick<Worklog, "entries" | "cases" | "routines" | "kindLearn">): KindGuess {
  const c = e.caseId ? wl.cases.find((x) => x.id === e.caseId && !x.deleted) : null;
  if (c) return { kind: entryKind({ caseId: c.id }, c), why: `사안 「${c.title}」` };
  const key = phraseKey(e.text), learnt = key ? wl.kindLearn?.[key] : undefined;
  if (learnt) return { kind: learnt.kind, why: "전에 고친 같은 표현" };
  if (e.drafts?.length) return { kind: "정기", why: "전표·승인 기록" };
  if ((wl.routines ?? []).some((r) => !r.deleted && phraseKey(r.title) === key)) return { kind: "정기", why: "반복 업무" };
  if (e.detail?.impact) return { kind: e.detail.impact.type === "시간·다시 작업을 줄임" ? "개선" : "이슈", why: "효과를 적음" };
  if (e.detail?.problem?.trim()) return { kind: "이슈", why: "발견한 문제를 적음" };
  const said = (re: RegExp) => re.exec(e.text)?.[0].trim();
  const imp = said(IMPROVE); if (imp) return { kind: "개선", why: `「${imp}」` };
  const iss = said(ISSUE); if (iss) return { kind: "이슈", why: `「${iss}」` };
  const n = daysOf(wl.entries, e.text); if (n >= REPEAT_DAYS) return { kind: "정기", why: `같은 일을 ${n}일 적음` };
  const may = said(MAYBE); if (may) return { kind: "이슈", why: `「${may}」` };
  return { kind: "정기", why: "평소 하는 일" };
}

/** 일지 하나의 구분을 사이트가 정한다(까닭을 남김). */
export function autoKind(wl: Worklog, entryId: string): Worklog {
  return { ...wl, entries: wl.entries.map((e) => { if (e.id !== entryId) return e; const g = guessKind(e, wl); return { ...e, kind: g.kind, kindWhy: g.why }; }) };
}
/** 고친 구분을 기억한다(같은 표현이 다시 나오면 그 구분). */
export function learnKind(wl: Worklog, text: string, kind: WorkKind, now: string): Worklog {
  const key = phraseKey(text);
  if (!key || wl.kindLearn?.[key]?.kind === kind) return wl;
  return { ...wl, kindLearn: { ...(wl.kindLearn ?? {}), [key]: { kind, at: now } } };
}
/** 구분 고치기(일지 하나): 직접 고른 것으로 바꾸고 표현을 기억한다. */
export function setKind(wl: Worklog, entryId: string, kind: WorkKind, now: string): Worklog {
  const e = wl.entries.find((x) => x.id === entryId);
  if (!e) return wl;
  const { kindWhy: _w, ...rest } = e;
  return learnKind({ ...wl, entries: wl.entries.map((x) => (x.id === entryId ? { ...rest, kind, updatedAt: now } : x)) }, e.text, kind, now);
}

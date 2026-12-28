// 일지에 적힌 것 한 곳: 지난 일지에서 찾을 때와 줄을 펼칠 때 같은 것을 본다(다르면 「찾았는데 안 보이는」 줄이 생긴다).
import { withUnit } from "../calc/money";
import { hasWords } from "../find";
import { mailLabel, type Entry, type Worklog } from "./model";
import type { PickProject } from "./projpick";
import { nextTodosOf } from "./thread";
import { guessType } from "./worktype";

/** 접은 줄에 보이는 프로젝트 이름. 목록에 없는 번호는 번호 그대로. */
export const projectText = (e: Entry, ps: readonly PickProject[]): string => (e.project ? ps.find((p) => p.id === e.project)?.name || e.project : "");
/** 접은 줄에 안 보이고 펼치면 보이는 것: 이름과 글. 빈 것은 뺀다. */
export function foldedFacts(e: Entry, ps: readonly PickProject[]): [string, string][] {
  const d = e.detail ?? {}, ev = (d.evidence ?? []).map((x) => [...new Set([x.label, x.mail ? mailLabel(x.mail) : ""]), x.mail?.gist].filter(Boolean).join(" ")).join(", ");
  return ([["처리 내용", d.action], ["대상", d.scope], ["문제", d.problem], ["까닭", d.cause], ["근거", ev], ["프로젝트 번호", e.project && projectText(e, ps) !== e.project ? e.project : ""]] as const).flatMap(([k, v]) => (v?.trim() ? [[k, v.trim()] as [string, string]] : []));
}
const shownText = (e: Entry, wl: Worklog, ps: readonly PickProject[]): string =>
  [e.text, ...e.qty.map((q) => `${q.item} ${withUnit(q.amount, q.unit)}`), e.redo ? "재작업" : "", e.detail?.result ?? "", guessType(e, wl).type, projectText(e, ps), e.areaCheck ? "분야 확인 필요" : "", ...nextTodosOf(wl, e.id).map((t) => t.title)].join(" ");
/** 찾는 말의 낱말이 이 일지에 모두 있나. */
export const entryHas = (e: Entry, wl: Worklog, ps: readonly PickProject[], words: readonly string[]): boolean =>
  !words.length || hasWords([shownText(e, wl, ps), ...foldedFacts(e, ps).map(([, v]) => v)].join(" "), words);
/** 접은 줄에 안 보이는 낱말을 찾은 곳(접은 줄에 덧붙여 보임). 모두 보이면 빈 목록. */
export function foundIn(e: Entry, wl: Worklog, ps: readonly PickProject[], words: readonly string[]): [string, string][] {
  const shown = shownText(e, wl, ps), miss = words.filter((w) => !hasWords(shown, [w]));
  return miss.length ? foldedFacts(e, ps).filter(([, v]) => miss.some((w) => hasWords(v, [w]))) : [];
}

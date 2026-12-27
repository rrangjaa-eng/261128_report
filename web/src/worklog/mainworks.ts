// 월간·연간 업무 보고의 「주요 업무」 고르는 차례(사용자 2026-12-27 「주요 업무를 1페이지로」). A4 첫 쪽이 찰 때까지(몇 건인지는 pagefit.ts 가 줄 높이로 정한다).
// 까닭(문제·시작한 까닭)·조치·결과를 많이 적은 업무 먼저. 시작 계기(자체 수행 등)만 있는 것은 까닭으로 치지 않는다.
// 업무 구분마다 하나씩 돌아가며. 제목이 같은 업무(달마다 되풀이한 일)는 하나만 앞에, 나머지는 뒤에. 적은 것이 없는 업무는 맨 뒤.
import { DUTIES, dutyOf, type Duty } from "./duty";
import type { Entry, Worklog } from "./model";

/** 한 쪽에 들어갈 수 있는 가장 많은 수(모두 한 줄일 때). 싣는 수는 paper.ts mainRows 가 정한다. */
export const MAIN_MAX = 34;
/** before = 이 기간 앞에 적은 같은 업무의 일지(이 기간에 적은 것이 없으면 구분을 여기서 읽는다, 처리 현황 표와 같음). */
export interface MainWork { title: string; entries: Entry[]; before?: Entry[] }
export const mainDuty = (w: MainWork, wl: Worklog): Duty => dutyOf(w.entries[0] ?? w.before?.[0] ?? { text: w.title }, wl);
const has = (es: Entry[], ...ks: ("problem" | "cause" | "action" | "result")[]) => es.some((e) => ks.some((k) => e.detail?.[k]?.trim()));
/** 까닭·조치·결과 가운데 적은 것의 수. */
export const told = ({ entries: es }: MainWork) => Number(has(es, "problem", "cause")) + Number(has(es, "action")) + Number(has(es, "result"));

export function mainOrder<T extends MainWork>(ws: T[], wl: Worklog): T[] {
  const xs = ws.map((w) => ({ w, n: told(w) })).sort((a, b) => b.n - a.n || b.w.entries.length - a.w.entries.length), turn = new Map<string, number>(), seen = new Set<string>();
  return xs.map((x) => { const d = mainDuty(x.w, wl), again = seen.has(x.w.title), k = `${d}${x.n > 0}${again}`; seen.add(x.w.title); const i = turn.get(k) ?? 0; turn.set(k, i + 1); return { ...x, d, i, again }; })
    .sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || Number(a.again) - Number(b.again) || a.i - b.i || b.n - a.n || DUTIES.indexOf(a.d) - DUTIES.indexOf(b.d)).map((x) => x.w);
}

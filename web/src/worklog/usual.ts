// 「늘 하던 일」과 「드문 일」을 가리는 곳(사용자 2026-12-28 「기존의 업무들과 계속 유사한 업무들은 고르지 말고 평소 업무보다 드문 업무가 있으면 그것도 고르게 해」).
// 거래처·사람 이름만 다른 일도 같은 일로 센다: 글에서 낱말 둘(「세금계산서·발행」)을 짝지어, 앞 한 해 동안 그 짝이 나온 날을 센다. 붙여 쓴 제목도 세게 띄어쓰기를 빼고 찾는다.
// 기간 끝까지 적은 일지만 본다: 지난 보고가 나중에 적은 일지 때문에 바뀌지 않는다. 외부 AI 없이 규칙으로만. 2026년 실제 일지 1,000건에 대어 보고 다듬었다.
import { addDays } from "./aggregate";
import { phraseKey } from "./area";
import { entryOrder, type Entry, type Worklog } from "./model";
import { threadKeys } from "./thread";
import { guessType } from "./worktype";

/** days = 비슷한 일을 적은 날 수(자신 포함), months = 그 달 수, words = 비슷하다고 본 낱말, key = 비슷한 일끼리 같은 열쇠. */
export interface Usual { days: number; months: number; words: string[]; key: string; repeat: boolean; rare: boolean }

const TAIL = /(?:했다|하고|하여|해서|했고|됐다|하도록|하게|한|할|된|에게|에서|으로|까지|부터|이라고|라고|을|를|은|는|이|가|에|의|로|과|와|도|용|별|건|분)$/;
/** 어느 일에나 붙는 말: 이것끼리의 짝은 비슷하다는 근거가 되지 않는다. */
const COMMON = new Set("직원 대표 관련 요청 확인 회신 안내 전달 문의 처리 완료 보고 제출 작성 정리 자료 내역 서류 일정 예정 여부 방법 추가 담당 거래처 답했다 검토 공유 업체 필요 접수 진행 등록 보냈다 받아 알렸다 행사 프로젝트".split(" "));
/** 낱말로 볼 만큼 자주 나온 날 수. 이보다 적은 말(처음 나온 거래처 이름 등)은 짝에 쓰지 않는다. */
const WORD_DAYS = 3, RARE_DAYS = 2, HISTORY_MONTHS = 3, HISTORY_DAYS = 20;
/** 기록한 날 스무 날에 하루보다 자주 나오는 말은 평소 하는 일의 말로 본다. */
const OFTEN = 0.05;
/** 이름에 주기가 적힌 일(「주간 보고」): 몇 번 적었는지와 상관없이 늘 하는 일. */
export const EVERY = /주간|월간|매주|매월|매달/;
/** 주·달·분기마다 돌아오는 일. */
const CYCLE = /(?<!\d)\d{1,2}월(?!\s?\d)|주간|월간|매주|매월|매달|분기|정기(?!예금|적금)/;

const tidy = (t: string) => phraseKey(t.replace(/\[[^\]]*\]/g, " "));
const wordsIn = (t: string) => [...new Set(tidy(t).split(" ").map((x) => { const y = x.replace(TAIL, ""); return y.length >= 2 ? y : x; }).filter((x) => x.length >= 2))];

/** by = 낱말마다 그 낱말이 든 일지, job = 무슨 일인지 말하는 낱말, unit = 일지가 든 줄기(여러 날 이어서 한 일은 하나로 센다), said = 눈여겨볼 말이 든 일지, done = 이미 센 글, text = 제목과 적은 문제(눈여겨볼 말은 문제 칸에도 적으므로 거기서도 찾는다). */
interface Book { todos: Log["todos"]; by: Map<string, Set<number>>; job: Set<string>; flat: string[]; text: string[]; date: string[]; unit: string[]; months: number; days: number; said: Map<RegExp, Set<number>>; done: Map<string, Usual> }
type Log = Pick<Worklog, "entries" | "todos">;
/** 무슨 일인지 말하는 낱말(업무 종류를 정하는 말). 거래처 이름끼리(「○○·행사」)는 비슷한 일이 아니므로 짝에는 하나는 있어야 한다. */
const isJob = (w: string) => !COMMON.has(w) && guessType({ text: w }, {}).type !== "그 밖의 업무";
const books = new WeakMap<readonly Entry[], Map<string, Book>>();
/** 기간 끝(end)까지 한 해의 일지에서 낱말마다 그 낱말이 든 일지. */
function bookOf(wl: Log, end: string): Book {
  let m = books.get(wl.entries);
  if (!m) books.set(wl.entries, m = new Map());
  const had = m.get(end);
  if (had && had.todos === wl.todos) return had;
  const es = wl.entries.filter((e) => !e.deleted && e.date <= end && e.date > addDays(end, -366)).sort(entryOrder), flat = es.map((e) => tidy(e.text).replace(/ /g, "")), days = new Map<string, Set<string>>();
  for (const e of es) for (const w of wordsIn(e.text)) { const s = days.get(w); if (s) s.add(e.date); else days.set(w, new Set([e.date])); }
  const by = new Map([...days].filter(([, d]) => d.size >= WORD_DAYS).map(([w]) => [w, new Set(flat.flatMap((t, i) => (t.includes(w) ? [i] : [])))] as const)), keys = threadKeys({ entries: es, todos: wl.todos });
  const b: Book = { todos: wl.todos, by, job: new Set([...by.keys()].filter(isJob)), said: new Map(), done: new Map(), flat, text: es.map((e) => `${e.text} ${e.detail?.problem ?? ""}`), date: es.map((e) => e.date), unit: es.map((e) => keys.get(e.id)!), months: new Set(es.map((e) => e.date.slice(0, 7))).size, days: new Set(es.map((e) => e.date)).size };
  m.set(end, b);
  return b;
}

/** must = 눈여겨볼 말(오류·정정, 지원금 등): 있으면 그런 말이 함께 든 일끼리만 비슷하다고 본다(늘 하던 발행이라도 이중 발행을 찾은 것은 드문 일). */
export function usualOf(text: string, wl: Log, end: string, must?: RegExp): Usual {
  const b = bookOf(wl, end), k = `${must?.source ?? ""}|${text}`, had = b.done.get(k);
  if (had) return had;
  const t = tidy(text).replace(/ /g, ""), ws = [...b.by.keys()].filter((w) => t.includes(w) && !must?.test(w));
  /** 줄기마다 처음 적은 날 하나로 센다(b 는 날짜순). */
  const count = (ids: Iterable<number>) => { const first = new Map<string, string>(); for (const i of [...ids].sort((x, y) => x - y)) if (!first.has(b.unit[i]!)) first.set(b.unit[i]!, b.date[i]!); const ds = new Set(first.values()); return { days: ds.size, months: new Set([...ds].map((d) => d.slice(0, 7))).size }; };
  let mine: Set<number> | undefined;
  if (must && !(mine = b.said.get(must))) b.said.set(must, mine = new Set(b.text.flatMap((x, i) => (must.test(x) ? [i] : []))));
  const jobs = ws.filter((w) => b.job.has(w)), both = (x: string, y: Set<number>) => count([...b.by.get(x)!].filter((i) => y.has(i)));
  // 업무 종류를 모르는 글(「계약서 검토」)은 흔하지 않은 말에서 짝을 찾는다.
  const heads = jobs.length ? jobs : ws.filter((w) => !COMMON.has(w)), own = wordsIn(text).filter((w) => !COMMON.has(w));
  /** 어느 일에나 붙는 말과의 짝(「지급·확인」)이나 업무 종류를 모르는 짝은, 남는 낱말이 하나(거래처 이름)까지일 때만 비슷하다고 본다. */
  const near = (x: string, y: string) => (jobs.length > 0 && !COMMON.has(y)) || own.filter((w) => !w.includes(x) && !w.includes(y)).length <= 1;
  const pairs = mine ? heads.map((w) => ({ words: [must!.source.slice(0, 8), w], ...both(w, mine!) }))
    : heads.flatMap((x) => ws.filter((y) => !x.includes(y) && !y.includes(x) && near(x, y)).map((y) => ({ words: [x, y].sort(), ...both(x, b.by.get(y)!) })));
  const same = count(b.flat.flatMap((x, i) => (x === t ? [i] : [])));   // 글이 꼭 같은 일
  if (same.days > 1) pairs.push({ words: [t], ...same });
  const top = pairs.sort((x, y) => y.days - x.days || y.months - x.months)[0] ?? { words: [], days: 1, months: 1 };
  // 달마다 하는 셈(기록한 달의 절반 이상, 또는 달 수만큼의 날)이면 늘 하던 일.
  const repeat = top.months >= Math.max(4, b.months / 2) || top.days >= Math.max(5, b.months);
  // 드문 일: 비슷한 일이 거의 없고, 든 낱말도 자주 하는 일(지급·결제·계산서)의 말이 아니며, 「10월 정산」처럼 때마다 돌아오는 일이 아니다.
  const often = heads.some((w) => count(b.by.get(w)!).days > b.days * OFTEN);
  const out: Usual = { ...top, key: top.days > 1 ? top.words.join("·") : t, repeat, rare: !repeat && !often && !CYCLE.test(text) && top.days <= RARE_DAYS && b.months >= HISTORY_MONTHS && b.days >= HISTORY_DAYS };
  b.done.set(k, out);
  return out;
}
/** 두 글이 같은 일을 다르게 적은 것인가: 짧은 글의 낱말이 셋에 둘보다 많이 긴 글에 들었다. */
export function alike(a: string, b: string): boolean {
  const x = wordsIn(a), y = wordsIn(b), [s, l] = x.length <= y.length ? [x, b] : [y, a], t = tidy(l).replace(/ /g, "");
  return s.length > 1 && s.filter((w) => t.includes(w)).length * 3 > s.length * 2;
}

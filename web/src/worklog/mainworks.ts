// 월간·연간 업무 보고의 「주요 업무」 고르는 기준과 차례 한 곳(사용자 2026-12-28 「추천안대로 하되 기존의 업무들과 계속 유사한 업무들은 고르지 말고 평소 업무보다 드문 업무가 있으면 그것도 고르게 해」).
// A4 첫 쪽이 찰 때까지 앞에서부터 싣는다(몇 건인지는 pagefit.ts 가 줄 높이로 정한다). 직접 고른 업무는 이 차례보다 먼저다(draft.ts·paper.ts).
//   주요   = 대표 지시 · 적힌 금액이 큼 · 회사에 영향(적은 효과, 문제 해결, 개선, 지원금·비용 절감)
//   드묾   = 앞 한 해에 비슷한 일이 거의 없던 업무(usual.ts). 주요 둘에 하나씩 섞어, 주요 업무가 많아도 빠지지 않게.
//   그 밖  = 까닭·조치·결과를 많이 적은 업무부터
//   되풀이 = 늘 하던 일과 비슷한 업무. 고르지 않는다: 다른 업무로 1쪽이 차지 않을 때만 맨 뒤에서 채운다.
// 같은 무리 안에서는 업무 구분마다 하나씩 돌아가며. 비슷한 업무가 여럿이면 하나만 앞에.
import { parseAmount } from "../calc/money";
import { korAmount } from "../closing/lawwatch";
import { phraseKey } from "./area";
import { DUTIES, dutyOf, guessTrigger, type Duty } from "./duty";
import { guessKind, IMPROVE, ISSUE } from "./kind";
import { impactName, type Entry, type Worklog } from "./model";
import { madeKind } from "./drafts";
import { alike, EVERY, usualOf } from "./usual";

/** 한 쪽에 들어갈 수 있는 가장 많은 수(모두 한 줄일 때). 싣는 수는 paper.ts mainRows 가 정한다. */
export const MAIN_MAX = 34;
/** 「금액이 큼」으로 보는 적힌 금액(원). */
export const BIG_AMOUNT = 10_000_000;
/** 고르는 화면에 적는 기준 한 줄(월간·연간 같음). 보고서에는 싣지 않는다. */
export const MAIN_RULE = "대표 지시, 금액이 큰 업무, 문제 해결·개선·비용 절감을 먼저 고르고 평소보다 드문 업무를 섞습니다. 늘 하던 업무와 비슷한 것은 다른 업무로 1쪽이 차지 않을 때만 넣습니다.";
/** before = 이 기간 앞에 적은 같은 업무의 일지(이 기간에 적은 것이 없으면 구분을 여기서 읽는다, 처리 현황 표와 같음). */
export interface MainWork { title: string; entries: Entry[]; before?: Entry[] }
export const mainDuty = (w: MainWork, wl: Worklog): Duty => dutyOf(w.entries[0] ?? w.before?.[0] ?? { text: w.title }, wl);
const has = (es: Entry[], ...ks: ("problem" | "cause" | "action" | "result")[]) => es.some((e) => ks.some((k) => e.detail?.[k]?.trim()));
/** 까닭·조치·결과 가운데 적은 것의 수. 시작 계기만 있는 것은 까닭으로 치지 않는다. */
export const told = ({ entries: es }: MainWork) => Number(has(es, "problem", "cause")) + Number(has(es, "action")) + Number(has(es, "result"));

/** 일지에 적힌 금액 가운데 가장 큰 것(원). 효과 금액, 글 속의 「1,250만 원」·「29,620,000」·「천만 원」. 적히지 않았으면 0(어림하지 않는다). */
export function amountIn(e: Entry): number {
  const d = e.detail, out = [d?.impact?.amount ?? 0];
  for (const t of [e.text, d?.problem, d?.cause, d?.action, d?.result]) {
    if (!t) continue;
    for (const m of t.matchAll(/(?<![\d.]|\d,)\d(?:[\d,.억천백십만]|(?<=[억만천])\s(?=\d)|\s(?=[천백십만억원]))*원/g)) out.push(korAmount(m[0]) ?? 0);
    // 숫자 없이 적은 금액(「천만 원」·「이천오백만원」). 「수천만원」처럼 얼마인지 모르는 말은 읽지 않는다.
    for (const m of t.matchAll(/(?<![가-힣\d.,]|\d\s|[수몇]\s)[일이삼사오육칠팔구천백십억만](?:[일이삼사오육칠팔구천백십억만]|(?<=[억만])\s(?=[일이삼사오육칠팔구천백십만]))*(?<=[천백십억만])\s?원/g)) out.push(korAmount(m[0].replace(/[일이삼사오육칠팔구]/g, (x) => String("일이삼사오육칠팔구".indexOf(x) + 1))) ?? 0);
    for (const m of t.matchAll(/(?<![\d.]|\d,|(?:USD|VND|JPY|EUR|CNY|[$¥€])\s?)\d{1,3}(?:,\d{3})+(?![\d,]|\s?(?:원|건|개|명|장|매|부|만|억|천|주|회|점|달러|엔|동|유로|위안|USD|VND|JPY|EUR|CNY))/g)) out.push(parseAmount(m[0]) ?? 0);
  }
  return Math.max(...out);
}

const TIERS = ["주요", "드묾", "그 밖", "되풀이"] as const;
export type MainTier = (typeof TIERS)[number];
/** pick = 시스템이 스스로 고르는 업무인가, why = 그렇게 본 까닭(고르는 화면에만 보이고 보고서에는 싣지 않는다), like = 비슷한 업무끼리 같은 열쇠. */
export interface MainWhy { tier: MainTier; pick: boolean; why: string[]; like: string; amount: number }
const CONTACT = /(?:전달|확인|요청|문의|안내|회신|공유|알렸|알림|보냈)\S*(?:\s?\([^)]*\))?$/, SAVED = /지원금|장려금|보조금|환급|감면|절감/;
const whys = new WeakMap<MainWork, { wl: Worklog; end: string; y: MainWhy }>();
/** 한 업무의 판단. 한 번 그리는 동안 여러 번 물으므로 판단한 것을 남겨 쓴다. */
export function mainWhy(w: MainWork, wl: Worklog, end: string): MainWhy {
  const had = whys.get(w);
  if (had && had.wl === wl && had.end === end) return had.y;
  const y = judge(w, wl, end);
  whys.set(w, { wl, end, y });
  return y;
}
function judge(w: MainWork, wl: Worklog, end: string): MainWhy {
  const es = w.entries.length ? w.entries : w.before ?? [], amount = Math.max(0, ...es.map(amountIn)), why: string[] = [];
  const kinds = es.map((e) => guessKind(e, wl)), saved = es.some((e) => SAVED.test(e.text)), hard = kinds.find((k) => k.kind !== "정기" && !k.soft);
  // 눈여겨볼 말이 있으면(제목, 이어서 적은 일지, 적은 문제) 그 말이 든 일끼리 견준다: 늘 하던 발행이라도 이중 발행을 찾은 것은 드문 일이다.
  const near = usualOf(w.title, wl, end), told = [w.title, ...es.map((e) => e.text), ...es.map((e) => `${e.text} ${e.detail?.problem ?? ""}`)];
  const must = [IMPROVE, ISSUE, SAVED].flatMap((re) => { const text = told.find((t) => re.test(t)); return text ? [{ re, text }] : []; })[0], u = must ? usualOf(must.text, wl, end, must.re) : near;
  const impact = es.find((e) => e.detail?.impact)?.detail?.impact;
  if (es.some((e) => guessTrigger(e, wl).trigger === "대표 지시")) why.push("대표 지시");
  if (amount >= BIG_AMOUNT) why.push("금액이 큼");
  if (impact) why.push(impactName(impact));
  else if (hard) why.push(hard.kind === "개선" ? "업무 개선" : "문제 해결");
  else if (saved) why.push("지원금·비용 절감");
  const made = es.length > 0 && es.every((e) => madeKind(e)), routine = (wl.routines ?? []).some((r) => !r.deleted && phraseKey(r.title) === phraseKey(w.title));
  // 효과를 적은 업무는 늘 하던 일이라도 고른다. 그 밖에는 대표 지시나 큰 금액이어도 비슷한 일을 계속했으면 고르지 않는다.
  const again = made || (!impact && (routine || u.repeat));
  if (again) return { tier: "되풀이", pick: false, why: [made ? "전표·승인 기록" : routine ? "반복 업무" : `비슷한 업무 ${u.days}일`], like: u.key, amount };
  // 이름에 주기가 적힌 일은 기록이 적어도 늘 하는 일이다. 효과·문제 해결·개선·비용 절감이 있을 때만 고른다.
  if (EVERY.test(w.title) && !impact && !hard && !saved) return { tier: "되풀이", pick: false, why: ["주마다·달마다 하는 업무"], like: near.key, amount };
  if (why.length) return { tier: "주요", pick: true, why: [...why, ...(near.rare && !CONTACT.test(w.title) ? ["드문 업무"] : [])], like: u.key, amount };
  // 전달·확인·문의로 끝난 연락은 드물어도 따로 고르지 않는다.
  return near.rare && !CONTACT.test(w.title) ? { tier: "드묾", pick: true, why: ["드문 업무"], like: near.key, amount } : { tier: "그 밖", pick: false, why: [], like: near.key, amount };
}

/** 앞에 둔 업무와 비슷한가를 차례로 묻는 곳(차례와 연간 자동 고르기가 같이 쓴다). 물은 업무는 앞에 둔 것으로 남는다. */
export function twins(): (w: MainWork, y: MainWhy) => boolean {
  const seen = new Set<string>(), heads: string[] = [];
  return (w, y) => {
    const t = phraseKey(w.title), again = seen.has(y.like) || seen.has(t) || (y.pick && heads.some((o) => alike(o, w.title)));
    if (y.pick) heads.push(w.title);
    seen.add(y.like).add(t);
    return again;
  };
}
/** 시스템이 고르는 차례. after = 앞에 이미 싣기로 한 업무(직접 고른 것): 이것과 비슷한 업무는 뒤로. going = 진행 중인 업무: 끝난 업무 다음, 되풀이보다는 앞. */
export function mainOrder<T extends MainWork>(ws: T[], wl: Worklog, end: string, { after = [], going = () => false }: { after?: T[]; going?: (w: T) => boolean } = {}): T[] {
  if (ws.some(going)) {
    const done = mainOrder(ws.filter((w) => !going(w)), wl, end, { after }), open = mainOrder(ws.filter(going), wl, end, { after }), same = (w: T) => mainWhy(w, wl, end).tier === "되풀이";
    return [...done.filter((w) => !same(w)), ...open.filter((w) => !same(w)), ...done.filter(same), ...open.filter(same)];
  }
  const twin = twins(), turn = new Map<string, number>();
  for (const w of after) twin(w, { ...mainWhy(w, wl, end), pick: true });
  const xs = ws.map((w) => ({ w, n: told(w), y: mainWhy(w, wl, end), d: mainDuty(w, wl) }))
    // 비슷한 업무 가운데 앞에 둘 하나는 무리가 앞선 것: 늘 하던 일을 자세히 적었다고 비슷한 주요 업무를 뒤로 밀지 않는다.
    .sort((a, b) => TIERS.indexOf(a.y.tier) - TIERS.indexOf(b.y.tier) || b.y.why.length - a.y.why.length || b.n - a.n || b.y.amount - a.y.amount || b.w.entries.length - a.w.entries.length)
    .map((x) => { const again = twin(x.w, x.y), k = `${x.y.tier}${x.n > 0}${again}${x.d}`, i = turn.get(k) ?? 0; turn.set(k, i + 1); return { ...x, again, i }; });
  const part = (tier: MainTier, again: boolean) => xs.filter((x) => x.y.tier === tier && x.again === again)
    .sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || a.i - b.i || b.y.why.length - a.y.why.length || b.n - a.n || DUTIES.indexOf(a.d) - DUTIES.indexOf(b.d));
  const main = part("주요", false), rare = part("드묾", false), front: typeof xs = [];
  while (main.length || rare.length) front.push(...main.splice(0, 2), ...rare.splice(0, 1));
  return [...front, ...part("그 밖", false), ...part("주요", true), ...part("드묾", true), ...part("그 밖", true), ...part("되풀이", false), ...part("되풀이", true)].map((x) => x.w);
}

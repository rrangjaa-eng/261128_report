// 월간·연간 업무 보고의 글(Claude 초안): 여러 일지를 주요 과제로 묶은 것, 한 일과 의미, 분야마다 주로 한 일, 절차 개선, 남은 일.
// 초안에는 글과 일지 번호만 있다. 기간·건수·금액·그래프는 사이트가 일지와 장부에서 센다(periodFacts.ts). 확인하지 않은 초안은 확정본에 들어가지 않는다(사용자 2026-12-28).
// 예약 작업이 버킷 worklog/inbox.json 의 briefs 칸에 적고(inbox.ts mergeBrief), 사용자가 고치거나 확인한 글은 보고서(Report.digest)에 남는다.
import { cnt } from "../calc/money";
import { isObj } from "../../../server/worklog.mjs";
import { periodOf } from "./aggregate";
import { AREAS, isDate, type Area, type Entry, type Report } from "./model";
import { PRIVATE } from "./private";

export interface Topic { k?: string; name: string; title?: string; what?: string; mean?: string; ids: string[]; books?: string[] }   // k = 주제의 열쇠(보고서에 둘 때 붙인다, keyed). 제목·한 일이 있으면 1쪽 주요 업무. books = 장부 적요 이름(periodFacts.ts remarkHead)
export interface Digest {
  kind: "month" | "year"; start: string; at: string;   // at = 초안을 쓴 때
  sum: string[]; topics: Topic[]; areas: Partial<Record<Area, string>>;
  steps: { k?: string; id: string; text: string }[];               // 새로 정하거나 바꾼 절차. 날짜는 그 일지에서. k = 줄의 열쇠(주제와 같다)
  open: { k?: string; id: string; what: string; left: string }[];  // 연간의 끝나지 않은 일. id = 마지막 기록
}
/** 보고서에 둔 글. ok = 확인한 때(없으면 확인 전), off = 이 보고서에는 쓰지 않음, touched = 마지막으로 고친 때. */
export interface ReportDigest extends Digest { touched: string; ok?: string; off?: true }

/** 칸마다의 글자 수와 개수. 쪽에 들어가는 만큼이다. */
export const MAX = { sum: 90, name: 24, title: 44, what: 260, mean: 130, area: 60, step: 60, open: 50, left: 60, sums: 3, topics: 14, steps: 16, opens: 10 } as const;
export const NEW_TOPIC = "새 과제";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const idOf = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objs = (v: unknown) => list(v).filter(isObj);

const keyOf = (v: Record<string, unknown>) => (idOf(v.k) ? { k: idOf(v.k) } : {});
/** 요약 문장은 자리(첫째·둘째·셋째)가 정해져 있다: 앞 문장을 비워도 뒤 문장이 당겨지지 않는다(당겨지면 다른 PC에서 고친 문장과 어긋난다). 뒤의 빈 자리만 뗀다. */
const slots = (xs: string[]) => { while (xs.length && !xs.at(-1)) xs.pop(); return xs; };

/** 정해진 칸만 꺼낸다. 개수는 초안을 받을 때 본다(digestFaults): 여기서 자르면 두 PC에서 더한 것을 합쳤을 때 말없이 사라진다. 종류·첫날·쓴 때가 어긋나면 null. blanks = 고치는 칸에서 읽을 때: 비운 줄도 차례대로 둔다(누른 단추가 다른 줄에 가지 않게). */
export function readDigest(v: unknown, blanks = false): Digest | null {
  if (!isObj(v) || (v.kind !== "month" && v.kind !== "year") || !isDate(v.start) || periodOf(v.kind, v.start).start !== v.start || typeof v.at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v.at) || Number.isNaN(Date.parse(v.at))) return null;
  const used = new Set<string>(), once = (id: string) => !!id && !used.has(id) && !!used.add(id);
  return {
    kind: v.kind, start: v.start, at: new Date(v.at).toISOString(),
    sum: slots(list(v.sum).slice(0, MAX.sums).map((x) => text(x, MAX.sum))),
    topics: objs(v.topics).flatMap((t): Topic[] => {
      const name = text(t.name, MAX.name) || text(t.title, MAX.name) || (blanks ? NEW_TOPIC : ""), title = text(t.title, MAX.title), what = text(t.what, MAX.what), mean = text(t.mean, MAX.mean), books = [...new Set(list(t.books).map((x) => text(x, 60)).filter(Boolean))];
      return name ? [{ ...keyOf(t), name, ...(title ? { title } : {}), ...(what ? { what } : {}), ...(mean ? { mean } : {}), ids: list(t.ids).map(idOf).filter(once), ...(books.length ? { books } : {}) }] : [];
    }),
    areas: Object.fromEntries(isObj(v.areas) ? AREAS.flatMap((a) => { const x = text((v.areas as Record<string, unknown>)[a], MAX.area); return x ? [[a, x]] : []; }) : []),
    steps: objs(v.steps).map((x) => ({ ...keyOf(x), id: idOf(x.id), text: text(x.text, MAX.step) })).filter((x) => blanks || (x.id && x.text)),
    open: objs(v.open).map((x) => ({ ...keyOf(x), id: idOf(x.id), what: text(x.what, MAX.open), left: text(x.left, MAX.left) })).filter((x) => blanks || (x.id && x.what)),
  };
}

/** 주제·절차·남은 일마다 열쇠를 붙인다. 초안에서의 차례라 어느 PC에서나 같다(그 뒤 차례를 바꾸거나 이름을 고쳐도 같은 것으로 합친다, reportMerge.ts). 새로 더한 것은 더할 때 받는다(digestPart.ts). */
function keyed<T extends Digest>(d: T): T {
  const put = <R extends { k?: string }>(xs: R[]): R[] => {
    const all = new Set(xs.map((x) => x.k)), used = new Set<string>(), free = (i: number) => { while (all.has(String(i))) i += xs.length; all.add(String(i)); return String(i); };
    return xs.map((x, i) => { const k = x.k && !used.has(x.k) ? x.k : free(i); used.add(k); return k === x.k ? x : { ...x, k }; });
  };
  return { ...d, topics: put(d.topics), steps: put(d.steps), open: put(d.open) };
}
/** 초안 없이 직접 쓰기 시작한 글. 쓴 때는 기간의 첫날이라 뒤에 오는 초안보다 늘 앞선다. */
const blankAt = (start: string) => `${start}T00:00:00.000Z`;
export const blankDigest = (kind: Digest["kind"], start: string): Digest => ({ kind, start, at: blankAt(start), sum: [], topics: [], areas: {}, steps: [], open: [] });
export const ownDigest = (d: Digest) => d.at === blankAt(d.start);
/** 보고서에 둔 글. 없거나 모양이 깨졌으면 null. */
export function digestOf(r: Pick<Report, "digest">): ReportDigest | null {
  const d = readDigest(r.digest); if (!d) return null;
  const { touched = "", ok, off } = r.digest!;
  return { ...keyed(d), touched, ...(ok ? { ok } : {}), ...(off ? { off } : {}) };
}

/** 요약 글에서만 더 보는 금액: 「원」 없이 적은 억·만과 일곱~아홉 자리 수. 날짜(20261224), 「1만 명」 같은 개수, 「17 만기」는 된다. 낱말이 거기서 끝나야 개수·만기로 본다(「5000만 개선」·「5천만기금」은 금액). */
const AMOUNT = /\d\s*[십백천]?\s*(?:억|만(?!(?:\s*(?:명|건|개|장|회|부|시간)|기(?:연장|도래|일)?)(?:을|를|이|가|은|는|도|로|에|의|씩|까지|부터)?(?![가-힣])))|(?<!\d)(?!(19|20)\d{6}(?!\d))\d{7,9}(?!\d)/;
/** 보고서에 쓰지 않는 말투(사용자 2026-12-28 「큰일이었다, 큰일 이런게 업무적 용어는 아니고」). 쓰는 말은 docs/worklog-inbox.md 「문장 규칙」. 정해진 글도 이것으로 막는다(briefDoc.test.ts). */
export const COLLOQUIAL = /큰일|(?:큰 일|(?<![가-힣])돈)(?=(?:이었|이다|입니다|(?:이|은|을|의|에|로|으로|과|도|만|들|부터)(?![가-힣])|(?![가-힣])))|되풀이/;
/** 문장으로 쓰는 칸(요약·한 일·의미)의 말투: 실장이 대표에게 보고하듯 문장마다 「…ㅂ니다.」로 끝낸다(사용자 2026-12-28). 한글 뒤의 점만 문장 끝이다(「12. 9.」의 점은 아님). */
const formal = (s: string) => s.trim().split(/(?<=[가-힣)][.!?])\s*/).filter(Boolean).every((x) => /[가-힣]니다\.$/.test(x) && (x.charCodeAt(x.length - 4) - 0xac00) % 28 === 17);
/** 저장하기 전에 볼 것: 너무 길거나 저장하면 안 되는 말(금액·주소·번호)이 든 칸의 이름. 비었으면 괜찮다. */
export function digestFaults(v: unknown): string[] {
  const d = readDigest(v);
  if (!d || !isObj(v)) return ["보고 종류·첫날·쓴 때"];
  const out: string[] = [], see = (where: string, x: unknown, max: number) => { if (typeof x !== "string") return; if (x.replace(/\s+/g, " ").trim().length > max || PRIVATE.test(x) || AMOUNT.test(x)) out.push(where); const said = COLLOQUIAL.exec(x)?.[0]; if (said) out.push(`${where}(보고서 용어 아님: ${said})`); };
  const say = (where: string, x: unknown, max: number) => { see(where, x, max); if (typeof x === "string" && x.trim() && !formal(x)) out.push(`${where}(보고 말투 아님: 문장 끝은 「…니다.」)`); };
  const many = (where: string, x: unknown, max: number) => { if (list(x).length > max) out.push(`${where} ${cnt(max)}개까지`); };
  many("요약", v.sum, MAX.sums); many("과제", v.topics, MAX.topics); many("절차", v.steps, MAX.steps); many("미완료 업무", v.open, MAX.opens);
  list(v.sum).forEach((x) => say("요약", x, MAX.sum));
  objs(v.topics).forEach((t, i) => { if (!text(t.name, MAX.name)) out.push(`과제 ${i + 1} 이름`); for (const k of ["name", "title"] as const) see(`과제 ${i + 1}`, t[k], MAX[k]); for (const k of ["what", "mean"] as const) say(`과제 ${i + 1}`, t[k], MAX[k]); if (text(t.title, MAX.title)) { if (!text(t.what, MAX.what)) out.push(`과제 ${i + 1} 한 일`); if (!text(t.mean, MAX.mean)) out.push(`과제 ${i + 1} 의미`); } if (list(t.books).some((x) => typeof x !== "string" || x.trim().length > 60 || PRIVATE.test(x))) out.push(`과제 ${i + 1} 장부 적요`); if (!list(t.ids).length || list(t.ids).some((x) => !idOf(x))) out.push(`과제 ${i + 1} 일지 번호`); });
  if (isObj(v.areas)) for (const [a, x] of Object.entries(v.areas)) { if (!(AREAS as readonly string[]).includes(a)) out.push(`분야 이름 ${a}`); see(`분야 ${a}`, x, MAX.area); }
  objs(v.steps).forEach((x, i) => { see(`절차 ${i + 1}`, x.text, MAX.step); if (!idOf(x.id) || !text(x.text, MAX.step)) out.push(`절차 ${i + 1} 일지 번호나 글`); });
  objs(v.open).forEach((x, i) => { see(`미완료 업무 ${i + 1}`, x.what, MAX.open); see(`미완료 업무 ${i + 1}`, x.left, MAX.left); if (!idOf(x.id) || !text(x.what, MAX.open)) out.push(`미완료 업무 ${i + 1} 일지 번호나 글`); });
  return [...new Set(out)];
}

export interface LiveTopic extends Omit<Topic, "ids"> { entries: Entry[] }
export interface Live { sum: string[]; topics: LiveTopic[]; areas: Digest["areas"]; steps: { entry: Entry; text: string }[]; open: { entry: Entry; what: string; left: string }[] }
/** 초안을 지금 일지(기간 안, 지우지 않은 것)에 맞춘다: 없는 일지는 빼고, 근거 일지가 하나도 없는 줄은 싣지 않는다. */
export function liveDigest(d: Digest, entries: readonly Entry[]): Live {
  const by = new Map(entries.map((e) => [e.id, e])), day = (a: { entry: Entry }, b: { entry: Entry }) => a.entry.date.localeCompare(b.entry.date);
  return {
    sum: d.sum.filter(Boolean), areas: d.areas,
    topics: d.topics.map(({ ids, ...t }) => ({ ...t, entries: ids.flatMap((id) => by.get(id) ?? []).sort((a, b) => a.date.localeCompare(b.date)) })).filter((t) => t.entries.length),
    steps: d.steps.flatMap(({ id, text }) => (by.has(id) ? [{ entry: by.get(id)!, text }] : [])).sort(day),
    open: d.open.flatMap(({ id, what, left }) => (by.has(id) ? [{ entry: by.get(id)!, what, left }] : [])).sort(day),
  };
}

/** 이 보고서에 보일 글과, 그보다 새로 온 초안. 보고서에 둔 글이 있으면 그것이 이긴다(새 초안은 알리기만 한다). */
export function digestFor(r: Report, briefs: readonly Digest[]): { digest: ReportDigest | null; newer: Digest | null } {
  if (r.confirmed || (r.kind !== "month" && r.kind !== "year")) return { digest: null, newer: null };
  const got = briefs.filter((b) => b.kind === r.kind && b.start === r.start).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
  const saved = digestOf(r);
  if (!saved) return { digest: got && { ...keyed(got), touched: "" }, newer: null };
  return { digest: saved, newer: got && got.at > saved.at ? got : null };
}
/** 글을 보고서에 둔다. ok = 확인함(확정본에 들어감). off = 이 보고서에는 쓰지 않음. */
export function takeDigest(r: Report, d: Digest, now: string, ok: boolean, off = false): Report {
  if (r.confirmed) throw new Error("확정한 보고서는 수정할 수 없습니다.");
  const x = readDigest({ ...keyed(d), kind: r.kind, start: r.start });
  return x ? { ...r, digest: { ...x, touched: now, ...(ok && !off ? { ok: now } : {}), ...(off ? { off: true as const } : {}) } } : r;
}

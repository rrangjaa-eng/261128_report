// 법인세 감면·공제 후보마다 근거 조문과 「계산에 쓰는 숫자」를 적어 두고, 조문을 받아 그 숫자가 조문에 그대로 있는지 견준다(사용자 2026-12-01: 무조건 조문과 대조).
//   · 조문을 아직 못 받았거나 숫자가 조문에 안 보이면 그 후보는 「확인 필요」가 되어 법인세 예상에 스스로 들어가지 않는다(직접 「넣음」을 고르면 들어감).
//   · 숫자를 쓰지 않는 후보(세무사 계산)는 조문을 받았는지와 글이 바뀌었는지만 본다.
import { articleLabel, type ArticleRef } from "./lawcheck";
import { perHead } from "./headcount";
import { lawUses } from "./dividend";
import { confirmedHere, confirmedOf, confirmText, linkedRule, rule } from "./rules";
import { toIso } from "../calc/util";
import { cnt, pctT, wonT } from "../calc/money";

export interface CreditLaw { id: string; name: string; ref: ArticleRef; won: number[]; ratio: number[];
  /** 법에 적용기한이 있는 혜택인가. 이월·일반 투자·일반 연구비처럼 기한이 없으면 없음(조문 속 다른 기한을 이 혜택 것으로 읽지 않는다). */
  ends?: true;
  /** 기한이 「창업한 날」·「벤처 확인을 받은 날」의 기한인 것. 감면을 받는 해가 아니라 그 날의 해와 견준다. */
  from?: "창업" | "벤처" }

/** 감면·공제 계산에 쓰는 숫자. 계산(credits.ts)과 조문 대조(creditLaws)가 이 한 곳을 함께 쓴다. */
export const CREDIT_NUM = {
  /** 창업중소기업(6조①): 수도권 과밀억제권역 밖 청년 100%, 그 밖 50%. */
  startup: { full: 1, half: 0.5 },
  venture: 0.5,
  /** 중소기업 특별감면(7조): 규모·지역·업종별 감면율, 한도와 상시근로자 1명 줄 때마다 줄이는 한도. */
  sme: { small: { retail: 0.1, capital: 0.2, local: 0.3 }, medium: { knowledgeCapital: 0.1, retailLocal: 0.05, local: 0.15 }, limit: 100_000_000, cutPerHead: 5_000_000 },
  rnd: 0.25,
  investment: 0.1,
  wage: 0.2,
} as const;
const N = CREDIT_NUM, SME = N.sme;
/** 수도권 중기업의 특별세액감면(7조①2호 나목): 2026년까지 지식기반산업 10%, 2027년 시작 과세연도부터 출판업·창작·예술·여가 서비스업 15%(조특법 제22152호). */
export const smeMediumCapital = (year: number) => (year >= 2027 ? { rate: 0.15, who: "출판업·창작·예술·여가 서비스업" } : { rate: SME.medium.knowledgeCapital, who: "지식기반산업" });
export const smeRates = (year: number) => {
  const { knowledgeCapital: _, ...medium } = SME.medium;
  return [...new Set([...Object.values(SME.small), ...Object.values(medium), smeMediumCapital(year).rate])].sort((a, b) => a - b);
};

const J = (jo: number, sub?: number): ArticleRef => ({ law: "조세특례제한법", jo, ...(sub ? { sub } : {}) });
/** year: 결산 해(통합고용 1명당 금액은 그해에 늘어난 인원의 금액). */
export function creditLaws(year: number): CreditLaw[] {
  const hire = [...new Set((["수도권", "지방"] as const).flatMap((z) => ([1, 2, 3] as const).flatMap((n) => [perHead(z, year, n, false), perHead(z, year, n, true)])))];
  return [
    { id: "startup", name: "창업중소기업 세액감면", ref: J(6), won: [], ratio: [N.startup.half, N.startup.full], ends: true, from: "창업" },
    { id: "venture", name: "창업벤처중소기업 세액감면", ref: J(6), won: [], ratio: [N.venture], ends: true, from: "벤처" },
    { id: "sme-special", name: "중소기업 특별세액감면", ref: J(7), won: [SME.limit, SME.cutPerHead], ratio: smeRates(year), ends: true },
    { id: "employment", name: "통합고용 세액공제", ref: J(29, 8), won: hire, ratio: [], ends: true },
    { id: "carry", name: "넘어온 세액공제(이월)", ref: J(144), won: [], ratio: [] },
    { id: "rnd", name: "연구·인력개발비 세액공제", ref: J(10), won: [], ratio: [N.rnd] },
    { id: "investment", name: "통합투자 세액공제", ref: J(24), won: [], ratio: [N.investment] },
    { id: "wage", name: "근로소득 증대 세액공제", ref: J(29, 4), won: [], ratio: [N.wage], ends: true },
    { id: "profit-share", name: "성과공유 중소기업 경영성과급 세액공제", ref: J(19), won: [], ratio: [], ends: true },
    { id: "winwin", name: "상생결제 지급금액 세액공제", ref: J(7, 4), won: [], ratio: [], ends: true },
    { id: "video", name: "영상콘텐츠 제작비용 세액공제", ref: J(25, 6), won: [], ratio: [], ends: true },
    { id: "tech", name: "기술이전·대여 소득 세액감면", ref: J(12), won: [], ratio: [], ends: true },
    { id: "venture-invest", name: "내국법인의 벤처기업 등 출자 세액공제", ref: J(13, 2), won: [], ratio: [], ends: true },
    { id: "relocate", name: "수도권 밖으로 이전한 중소기업 세액감면", ref: J(63), won: [], ratio: [], ends: true },
    { id: "foreign", name: "외국납부세액공제", ref: { law: "법인세법", jo: 57 }, won: [], ratio: [] },
    { id: "dividend-in", name: "수입배당금 익금불산입", ref: { law: "법인세법", jo: 18, sub: 2 }, won: [], ratio: [] },
    // 계산 규칙의 근거(점검 2026-12-02): 감면과 투자공제를 같은 해 함께 못 받음, 통합투자 공제에서 빼는 자산. 숫자는 쓰지 않아 조문을 받았는지·바뀌었는지만 본다.
    { id: "overlap-127", name: "감면·공제 중복 배제(선택 규칙)", ref: J(127), won: [], ratio: [] },
    { id: "invest-exclude", name: "통합투자 공제에서 빼는 자산(토지·건물·차량 등)", ref: { law: "조세특례제한법 시행령", jo: 21 }, won: [], ratio: [] },
  ];
}

const near = (pool: number[], v: number) => pool.some((p) => Math.abs(p - v) < 1e-6 * Math.max(1, Math.abs(v)));
const show = (won: number[], ratio: number[]) => [...won.map((x) => `${wonT(x)}`), ...ratio.map((x) => `${pctT(x, 4)}`)].join(", ");
/** 계산에 쓰는 숫자 가운데 조문 숫자에 없는 것(글). 다 있으면 "". */
export function creditMiss(c: Pick<CreditLaw, "won" | "ratio">, nums: { won: number[]; ratio: number[] }): string {
  return show(c.won.filter((v) => !near(nums.won, v)), c.ratio.filter((v) => !near(nums.ratio, v)));
}
export const creditNumbers = (c: CreditLaw) => show(c.won, c.ratio);
/** 계산에 쓰는 값마다 찾은 조문을 묶어 「4,000,000원, 7,000,000원: 조세특례제한법 시행령 제26조의8; …」. 값을 쓰지 않으면 "". */
export function creditWhere(c: Pick<CreditLaw, "won" | "ratio">, srcs: { label: string; nums: { won: number[]; ratio: number[] } }[]): string {
  const by = new Map<string, string[]>();
  const put = (v: string, at: string[]) => { if (at.length) { const k = at.join(", "); (by.get(k) ?? by.set(k, []).get(k)!).push(v); } };
  for (const v of c.won) put(`${wonT(v)}`, srcs.filter((s) => near(s.nums.won, v)).map((s) => s.label));
  for (const v of c.ratio) put(`${pctT(v, 4)}`, srcs.filter((s) => near(s.nums.ratio, v)).map((s) => s.label));
  return [...by].map(([at, vs]) => `${vs.join(", ")}: ${at}`).join("; ");
}

/** missing: 계산에 쓰는 값이 조문(시행령·시행규칙 포함)에 안 보임. ended: 적용기한이 지났을 수 있음. 화면은 글자가 아니라 이 칸으로 센다. */
export type CreditLawState = { ok: boolean; text: string; confirmed?: boolean; missing?: boolean; ended?: boolean };
/** 「값 확인하고 저장」에서 근거와 함께 확인해야 하는 후보(아직 못 받은 것은 「지금 전부 확인」이 먼저라 뺀다). */
export const creditAsk = (s: { ok: boolean; missing?: boolean; ended?: boolean }) => !s.ok && !!(s.missing || s.ended);
/** 조문 기록의 한 조문 줄에서 읽는 것(lawwatch.ts WatchItem 과 같은 모양). */
interface Item { effective: string; checkedAt: string; changedAt?: string; until?: number; lastDay?: number; cmiss?: Record<string, string>; cyear?: number; deleg?: string[]; cwhere?: Record<string, string> }
const iso = (d: string) => (/^\d{8}$/.test(d) ? toIso(d) : d || "모름");

type Store = { items: Record<string, Item>; byYear?: Record<string, Record<string, Item>> };
let store: Store | null = null;
/** 그해 값으로 대조한 기록: 해별 기록(연도 넘어갈 때 점검 17), 없으면(옛 기록) 맨 위 기록 — 그 줄의 cyear 로 다른 해 대조인지 가린다. */
export function itemsFor<T>(s: { items: Record<string, T>; byYear?: Record<string, Record<string, T>> } | undefined | null, year: number): Record<string, T> {
  return s?.byYear?.[String(year)] ?? s?.items ?? {};
}
const itemsOf = (year: number): Record<string, Item> => itemsFor(store, year);
/** 사이트가 조문 기록을 읽은 뒤 부른다(기록이 없어도 부른다 → 모든 후보가 「조문 대조 전」). 부르지 않거나 null 을 넘기면 대조를 하지 않는다(계산 검사용). */
let itemsText = "null";
export function setCreditLaw(s: Store | undefined | null) { store = s === null ? null : { items: s?.items ?? {}, ...(s?.byYear ? { byYear: s.byYear } : {}) }; itemsText = JSON.stringify(store === null ? null : store); }
/** 지금 쓰는 조문 기록(글). 결산 계산을 함께 쓸지 견줄 때 쓴다(closing/build.ts). */
export const creditLawText = () => itemsText;

/** 후보별 조문 대조 결과. 대조를 켜지 않았으면 null.
 *  조문(시행령·시행규칙 포함)에 값이 없어도 「세법 기준 → 값 확인하고 저장」에서 확인해 저장했으면(그 뒤 조문이 바뀌지 않았으면) 확인함. */
export function creditLawState(id: string, year: number, foundedYear: number | null = null): CreditLawState | null {
  if (store === null) return null;
  const c = creditLaws(year).find((x) => x.id === id);
  if (!c) return null;
  const tag = articleLabel(c.ref), it = itemsOf(year)[tag];
  const todo = "「세법 기준」에서 「지금 전부 확인」을 누르면 받습니다(사이트를 열 때 스스로도 합니다)";
  const conf = confirmedOf(year, `credit:${id}`);
  const confOk = conf && !(it?.changedAt && it.changedAt > conf.at);
  const endOk = confOk && confirmedHere(year, `credit:${id}`);   // 기한은 이 항목에서 확인해야 한다(기준 표의 금액 확인으로 대신하지 않음)
  const confirmed = (why: string): CreditLawState => ({ ok: true, confirmed: true, text: `확인함(${confirmText(conf!)}) · ${why}` });
  if (!it || it.cmiss === undefined) return confOk ? confirmed(`${tag}는 아직 받지 못함`) : { ok: false, text: `${tag}를 아직 받지 못해 대조하지 못했습니다. ${todo}` };
  const numbers = creditNumbers(c);
  if (numbers && it.cyear !== year) return confOk ? confirmed(`${tag}는 ${it.cyear ?? "다른"}년 값으로 대조함`) : { ok: false, text: `${tag}를 ${it.cyear ?? "다른"}년 값으로 대조했습니다. ${year}년 값으로 다시 대조해야 합니다. ${todo}` };
  // 적용기한이 지난 결산 해: 그해 받은 조문 글에 아직 지난 기한이 적혀 있으면 감면·공제가 끝난 것(연장됐으면 글이 바뀌어 새 해가 적힘).
  if (!c.from && it.until && year > it.until) {
    const why = `${tag}의 적용기한이 ${it.until}년 12월 31일 이전에 끝나는 과세연도까지라 ${year}년에는 적용되지 않을 수 있습니다`;
    return endOk ? confirmed(why) : { ok: false, ended: true, text: `${why}. 연장됐는지 세무사와 확인한 뒤 「세법 기준 → 값 확인하고 저장」에서 이 항목을 체크해 근거와 함께 저장하세요` };
  }
  const lastDay = Math.max(it.lastDay ?? 0, (c.from && it.until) || 0);   // 창업·벤처는 과세연도로 적힌 기한도 결산하는 해가 아니라 설립·확인한 해와 견준다
  // 견줄 해: 지급·투자는 결산하는 해. 창업은 설립한 해, 벤처는 확인을 받을 수 있는 가장 늦은 해(설립 뒤 3년 안). 설립한 해를 모르면 견주지 않고 기한만 적는다.
  const day = !c.from ? year : foundedYear === null ? null : c.from === "창업" ? foundedYear : Math.min(year, foundedYear + 3);
  if (c.ends && (c.from || !it.until) && lastDay && day !== null && day > lastDay) {
    const last = `${tag}에 적힌 가장 늦은 기한이 ${lastDay}년 12월 31일`;
    const why = c.from === "창업" ? `${last}인데 ${foundedYear}년에 설립해 적용되지 않을 수 있습니다`
      : c.from ? `${last}이라, 그 뒤에 벤처기업 확인을 받았으면 적용되지 않을 수 있습니다` : `${last}이라, 그 뒤의 지급·투자에는 적용되지 않을 수 있습니다`;
    return endOk ? confirmed(why) : { ok: false, ended: true, text: `${why}. 연장됐는지 세무사와 확인한 뒤 「세법 기준 → 값 확인하고 저장」에서 이 항목을 체크해 근거와 함께 저장하세요` };
  }
  const noEnd = c.ends && !it.until && !it.lastDay ? " · 적용기한을 조문에서 읽지 못했습니다(끝나는 해는 세무사 확인)" : c.from && day === null && lastDay ? ` · ${lastDay}년 12월 31일까지 ${c.from === "창업" ? "창업한" : "벤처기업 확인을 받은"} 회사만 해당` : "";
  const deleg = it.deleg === undefined ? " · 시행령은 아직 보지 않음(다음 확인 때 봄)" : it.deleg.length ? ` · 함께 본 시행령·시행규칙 ${cnt(it.deleg.length)}개` : " · 이 조문을 부르는 시행령·시행규칙 조문 없음";
  const head = `${tag} · ${iso(it.checkedAt)} 받음 · 시행 ${iso(it.effective)}${deleg}`;
  if (it.cmiss[id]) {
    const found = it.cwhere?.[id] ? ` · 찾은 값: ${it.cwhere[id]}` : "";
    if (confOk) return confirmed(`${head} · 조문에 안 보인 값 ${it.cmiss[id]}${found}`);
    return { ok: false, missing: true, text: `${head} · 계산에 사용하는 값 ${it.cmiss[id]}이(가) 법률·시행령·시행규칙 어디에도 보이지 않습니다${found}. 세무사와 확인한 뒤 「세법 기준 → 값 확인하고 저장」에서 이 항목을 체크해 근거와 함께 저장하세요(금액이 다르면 감면·공제 표에서 「금액 수정」)` };
  }
  const changed = it.changedAt ? ` · ${iso(it.changedAt)}에 조문 글이 바뀐 것을 보았습니다(요건이 바뀌었는지 세무사 확인)` : "";
  const where = it.cwhere?.[id] ? `계산에 사용하는 값이 조문에 있음 · ${it.cwhere[id].replace(/; /g, " · ")}` : `계산에 사용하는 값 ${numbers}이(가) 조문에 있음`;
  return { ok: true, text: `${head} · ${numbers ? where : "금액은 세무사 계산이라 조문을 받았는지만 봄"}${noEnd}${changed}${confOk ? ` · 확인함(${confirmText(conf!)})` : ""}` };
}
/** 조문을 아직 못 받았거나, 다른 해 값으로 대조했거나, 시행령까지 보지 않은 후보가 있는가(스스로 확인할 때를 정함). */
export const creditLawMissing = (year: number) => store !== null && creditLaws(year).some((c) => {
  const it = itemsOf(year)[articleLabel(c.ref)];
  return !it || it.cmiss === undefined || it.deleg === undefined || (creditNumbers(c) !== "" && it.cyear !== year);
});
/** 「세법 기준」에서 보이는 감면·공제와 그 대조 결과. 기준표 한 줄로 보이는 것(통합고용)은 빼되, 그 줄은 확인됐는데 적용기한이 지났으면 여기서 보인다(두 번 세지 않게). */
export const creditStates = (year: number, foundedYear: number | null = null) =>
  creditLaws(year).flatMap((c) => {
    const s = creditLawState(c.id, year, foundedYear), key = linkedRule(c.id);
    return s && (!key || (s.ended && rule(key, year).status !== "확인 필요")) ? [{ c, s }] : [];
  });
/** 근거와 함께 확인해야 하는 감면·공제 수(값이 조문에 안 보임, 적용기한이 지났을 수 있음). */
export const creditNeedsConfirm = (year: number, foundedYear: number | null = null) => creditStates(year, foundedYear).filter(({ s }) => creditAsk(s)).length;
/** 아직 오지 않은 해의 값: 오늘 시행 중인 조문으로는 확인할 수 없어 확인할 수에 넣지 않고 그해에 확인한다(2026-12-29). */
export const checksLater = (status: string, year: number, thisYear: number) => status === "확인 필요" && year > thisYear;
/** 「세법 기준」에서 확인할 수(세율·한도 + 감면·공제). 첫 화면과 결산이 같은 셈을 쓴다. */
export const lawNeedsOf = (year: number, payYear: number, foundedYear: number | null, thisYear: number) =>
  lawUses(year, payYear).filter((u) => { const s = rule(u.key, u.year).status; return s === "확인 필요" && !checksLater(s, u.year, thisYear); }).length + creditNeedsConfirm(year, foundedYear);

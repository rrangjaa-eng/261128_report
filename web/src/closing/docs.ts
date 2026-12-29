// 결산·세금 서류 일곱 가지(시안 승인 2026-12-28): 항목마다 재무제표·결산표처럼 보는 표의 줄. 화면(sheet.ts)과 종이(print/)가 같은 줄을 쓴다.
// 여기서는 줄의 차례와 이름만 정한다. 금액은 결산 모델(build.ts)과 납부 일정(taxes.ts)을 읽기만 하고, 줄을 누르면 나오는 까닭과 내역은 view.ts 와 주제별 화면 조각을 그대로 쓴다.
import { parentCode, rowNames } from "../calc/accounts";
import { howTable, say, sayLines, type How } from "../calc/how";
import { cnt, pct, pctT, wonT } from "../calc/money";
import { mdKo, mdSlash, toIso } from "../calc/util";
import { parentName, shortName } from "../costs/table";
import { escapeHtmlValue as esc } from "../escape";
import { termShow } from "../termShow";
import type { ClosingModel } from "./build";
import { health } from "./cashread";
import { ITEMS } from "./cashstmt";
import { renderCash, sectionHtml } from "./cashview";
import { minTaxRoom, pairSteps } from "./corptax";
import { canUse, useKeys, type CreditResult } from "./credits";
import { DIV_QUESTIONS } from "./divadvice";
import { renderCredit } from "./creditview";
import type { LawModel, LawRow } from "./lawview";
import { creditAsk } from "./creditlaw";
import { lawStatus, renderLaw } from "./lawview";
import { compareHtml, opsHtml, remainHow, remainHtml } from "./remainview";
import type { EstimateLog } from "./remaining";
import { rule, ruleLabel, showRule } from "./rules";
import { taxStatus } from "./schedule";
import type { Statements } from "./statements";
import { renderSurplus } from "./surplusview";
import { NO_TEAM } from "./teambudget";
import { SOON_DAYS, taxParts, type TaxesModel } from "./taxes";
import {
  annualHtml, creditCalcHtml, creditWhy, depHtml, dividendHtml, lawBtn, PARTS, renderBudget, samePaid, scheduleHtml, splitSecs, taxBookHtml, type Part,
} from "./view";
import { yearWords } from "./yearwords";

export interface ClosingView { part?: Part | null; taxes?: TaxesModel | null; /** 납부 일정 계산이 멈춘 까닭 */ payError?: string; law?: LawModel; /** 조문 받는 중 글 */ busy?: string; log?: EstimateLog[] }

/** 칸 하나: 숫자는 원, 글자는 그대로, null 은 「—」(모르거나 해당 없음). */
export type Cell = number | string | null;
/** h 굵은 이름 · d 딸린 줄 · t 중간 합계 · f 마지막 합계. */
export type LineKind = "" | "h" | "d" | "t" | "f";
export interface DocLine {
  id: string; name: string; kind: LineKind; v: Cell[];
  /** 이름 아래 짧은 뜻(화면에만). need = 확인할 것(있으면 노란 줄, 뜻 자리에 대신 적는다). */
  tip?: string; need?: string;
  /** 누르면 바로 아래 펴지는 까닭·내역(화면에만). use = 이 줄에 쓴 「정한 값」의 열쇠. */
  body?: string; use?: string[];
}
/** cls: end 가장 크게 볼 칸 · pv 지난 해 · x 글 · m0 휴대폰에서 뺌. */
export interface DocCol { name: string; cls?: string; small?: string }
export interface DocPane { title: string; tip: string; cols: DocCol[]; lines: DocLine[]; /** 두 칸 너비 */ wide?: boolean; /** 제목 옆에 붙는 말(종이에도 나온다) */ mark?: string; /** 금액이 없는 표(「단위: 원」을 안 적음) */ noUnit?: boolean }
export interface ClosingDoc { part: Part; name: string; say: string; sub: string; panes: DocPane[]; /** 표에 줄로 들어가지 않는 내역(화면에만) */ more: DocLine[] }

/** 신고 서류와 이름이 같은 표가 확정된 서류로 읽히지 않게 제목 옆에 적는 말(문제 분석 6-3). */
const EST = "추정 · 세무사 확인 전";

const first = (t: string) => sayLines(t)[0]!;
const p = (t: string | How) => (typeof t !== "string" ? (t.length ? howTable(t) : "") : t ? `<p>${say(t)}</p>` : "");
const meta = (t: string) => (t ? `<p class="meta">${say(t)}</p>` : "");
/** 한 줄 안에서 갈라 보는 작은 탭. 빈 것은 뺀다. */
const tabs = (xs: [name: string, html: string][]) => `<div class="tb-scope">${xs.filter(([, h]) => h).map(([t, h]) => `<div class="grp" data-tab="${esc(t)}">${h}</div>`).join("")}</div>`;
const more = (part: Part, key: string, name: string, tip: string, body: string, need = ""): DocLine => ({ id: `cl-${part}-${key}`, name, kind: "", v: [], tip, body, ...(need ? { need } : {}) });

// ───────── 세법 기준 ─────────

function lawDoc(law: LawModel | undefined, busy = ""): Omit<ClosingDoc, "part" | "name"> {
  if (!law) return { say: "세법 기준을 읽는 중입니다", sub: "", panes: [{ title: "세율과 한도", tip: "올해 세금 계산에 쓰는 기준입니다.", wide: true, noUnit: true, cols: [{ name: "올해" }], lines: [] }], more: [] };
  const by = new Map(splitSecs(renderLaw(law, busy)).map((s) => [s.id, s.html])), n = law.needs + law.credits.filter(creditAsk).length;
  const own = law.rows.filter((r) => r.year === law.year), holder = law.rows.filter((r) => r.year !== law.year);   // 결산하는 해 기준 · 배당을 지급하는 해 기준
  const before = (r: LawRow) => showRule(r.key, rule(r.key, r.year - 1).value), changed = own.filter((r) => r.shown !== before(r));
  const cols = (y: number) => [{ name: `${y}년`, cls: "end wn" }, { name: `${y - 1}년`, cls: "pv m0 wn" }, { name: "근거", cls: "x m0" }, { name: "확인", cls: "x" }];
  const lines = (rows: LawRow[]): DocLine[] => rows.map((r) => ({ id: `cl-law-r-${r.id}`, name: ruleLabel(r.key), kind: "", v: [bands(r.shown), bands(before(r)), r.article, lawStatus(r)],
    body: (r.shown !== before(r) ? p(`${r.year - 1}년과 다릅니다. ${r.year - 1}년 기준: ${before(r)}`) : "") + (r.note ? p(r.note) : "") }));
  const bands = (t: string) => t.split(" / ").join("\n");   // 세율 구간은 한 줄에 하나씩
  return {
    say: n ? `세율과 한도 ${cnt(n)}개를 확인해야 합니다` : `${law.year}년 세율과 한도를 모두 확인했습니다`,
    sub: changed.length ? `작년과 다른 것은 ${changed[0]!.label}${changed.length > 1 ? ` 등 ${cnt(changed.length)}개` : ""}입니다.` : "작년과 다른 값이 없습니다.",
    panes: [{
      title: "세율과 한도", tip: "올해 세금 계산에 쓰는 기준입니다. 작년과 다른 값을 견주어 보세요.", wide: true, noUnit: true,
      cols: cols(law.year), lines: lines(own),
    }, ...(holder.length ? [{ title: "배당을 받는 주주의 세금 기준", tip: `배당은 ${holder[0]!.year}년에 지급하므로 주주의 세금과 건강보험료는 ${holder[0]!.year}년 값으로 셉니다.`, wide: true, noUnit: true,
      cols: cols(holder[0]!.year), lines: lines(holder) }] : [])],
    more: [
      more("law", "vals", "세율과 한도 확인하고 고치기", "세무사에게 확인한 값이나 바뀐 값은 여기서 적습니다.", by.get("c-lawvals") ?? "", n ? `${cnt(n)}개를 세무사나 조문으로 확인해야 합니다.` : ""),
      ...(law.credits.length ? [more("law", "credits", "감면·공제 조문 대조", "계산에 쓰는 비율과 금액이 조문 어디에 있는지 견준 결과입니다.", by.get("c-lawcredits") ?? "")] : []),
      more("law", "watch", "조문 다시 받아 확인", busy || law.last, by.get("c-law") ?? ""),
    ],
  };
}

// ───────── 법인세: 손익계산서 | 법인세 계산서 ─────────

type Group = "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용";
/** 장부 손익을 계정 묶음마다 한 줄로(비용표와 같은 묶음·이름). end = 묶음마다의 연말 예상(계산이 없으면 null). */
function accountLines(st: Statements, prev: Statements | null, group: Group, end: (code: string, now: number) => number | null): DocLine[] {
  const names = new Map<string, string>(), subs = new Map<string, Set<string>>();
  const sums = (s: Statements | null) => {
    const out = new Map<string, number>();
    for (const [code, x] of s?.pl ?? []) if (x.group === group) {
      const k = parentCode(code);
      if (!names.has(code)) names.set(code, x.name);
      subs.set(k, (subs.get(k) ?? new Set()).add(code));
      out.set(k, (out.get(k) ?? 0) + x.amount);
    }
    return out;
  };
  const now = sums(st), last = sums(prev);
  const rows = [...subs.keys()].sort().map((k): DocLine => {
    const codes = [...subs.get(k)!].sort(), one = (c: string, s: Statements | null) => s?.pl.get(c)?.amount ?? 0;
    const body = codes.length > 1 ? `<table class="est"><thead><tr><th>세목</th><th class="n">지금까지</th>${prev ? `<th class="n">작년</th>` : ""}</tr></thead><tbody>${codes.map((c) => `<tr><td>${esc(shortName(names.get(c)!))}</td><td class="n">${wonT(one(c, st))}</td>${prev ? `<td class="n">${wonT(one(c, prev))}</td>` : ""}</tr>`).join("")}</tbody></table>` : "";
    return { id: `cl-tax-a${k}`, name: parentName(k, names, codes), kind: "d", v: [now.get(k) ?? 0, end(k, now.get(k) ?? 0), prev ? (last.get(k) ?? 0) : null], body };
  }).filter((l) => l.v.some((x) => x));
  const shown = rowNames(rows.map((l) => ({ code: l.id.slice("cl-tax-a".length), name: l.name })));
  return rows.map((l, i) => ({ ...l, name: shown[i]! }));
}

const TAX_TIP: Record<string, string> = {
  adj: "장부와 세법이 다르게 보는 금액", exclusion: "다른 회사에서 받은 배당 가운데 세금을 매기지 않는 금액", carryLoss: "앞 해 손실 가운데 남은 금액", base: "세율을 곱하는 금액",
  credits: "세금에서 바로 빼 주는 금액(연말 예상에만 넣음)", nong: "공제를 받으면 따로 내는 세금", taxTotal: "위의 세 가지 세금을 더한 금액",
  prepaid: "중간예납과 이자에서 미리 뗀 세금", paidOff: "장부에 아직 없는 납부", payable: "이미 낸 세금을 뺀 나머지", net: "세금까지 빼고 회사에 남는 이익",
};

function taxDoc(m: ClosingModel, log: EstimateLog[]): Omit<ClosingDoc, "part" | "name"> {
  const steps = new Map(pairSteps(m.now, m.yearEnd).map((s) => [s.key, s])), sp = m.stPrev, two = !!m.prior2;
  const at = (k: string, side: "a" | "b") => steps.get(k)?.[side]?.amount ?? null;
  /** 풀이와 그 숫자의 근거: 지금까지와 연말 예상이 다르게 셈한 줄은 둘 다 적고, 같으면 앞말 없이 한 번만 적는다. */
  const help = (k: string) => {
    const s = steps.get(k), n = s?.a?.note ?? "", t = s?.b?.note ?? "";
    return s ? `${p(s.plain)}${n === t ? meta(n) : `${meta(n && `지금까지: ${n}`)}${meta(t && `연말 예상: ${t}`)}`}` : "";
  };
  /** 비용 줄은 세액 계산에서 음수로 빼지만 서류에는 쓴 금액을 양수로 적는다. */
  const cost = (k: string, side: "a" | "b") => { const v = at(k, side); return v === null ? null : 0 - v; };
  const gross = (side: "a" | "b") => (at("revenue", side) ?? 0) + (at("cogs", side) ?? 0);
  const L = (key: string, name: string, kind: LineKind, v: Cell[], tip = "", body = "", x: Partial<DocLine> = {}): DocLine => ({ id: `cl-tax-${key}`, name, kind, v, ...(tip ? { tip } : {}), body: `${help(key)}${body}`, ...x });
  const flat = (_: string, now: number) => now;   // 영업외는 더 예상하지 않는다(장부 그대로)
  const sgaEnd = new Map<string, number>();
  for (const x of m.remain.sgaYearEnd) sgaEnd.set(parentCode(x.code), (sgaEnd.get(parentCode(x.code)) ?? 0) + x.amount);
  const rev = accountLines(m.st, sp, "매출", () => null);
  const bad = `<h3 id="c-baddebt">대손충당금</h3>${p(m.badDebt.text)}${howTable([["매출채권(외상매출금·받을어음·미수금)", m.badDebt.receivables], ["쌓을 수 있는 한도", m.badDebt.receivables * m.badDebt.rate, `매출채권 × 설정률 ${pct(m.badDebt.rate, 0)}`], ["− 이미 쌓은 충당금", m.badDebt.allowance], ["= 더 쌓을 수 있는 금액", m.badDebt.amount, m.badDebt.receivables * m.badDebt.rate < m.badDebt.allowance ? "이미 한도보다 많이 쌓아 0" : ""]])}<p class="meta">쌓기로 고를 때만 지금까지와 연말 예상 이익에서 뺍니다(결산 때 쌓아야 비용이 됨). ${lawBtn(m.badDebt.ref)}</p>`;
  const cols: DocCol[] = [{ name: "지금까지", small: `1~${m.st.months}월`, cls: "m0" }, { name: "연말 예상", cls: "end" }, { name: "작년", cls: "pv" }];
  const pl: DocLine[] = [
    L("revenue", "매출", "h", [at("revenue", "a"), at("revenue", "b"), sp?.revenue ?? null], "", `${meta(remainHow(m))}${remainHtml(m)}`, { use: ["remainCost"] }), ...(rev.length > 1 ? rev : []),
    L("cogs", "매출원가", "h", [cost("cogs", "a"), cost("cogs", "b"), sp?.cogs ?? null], "행사를 치르는 데 직접 쓴 비용"), ...accountLines(m.st, sp, "원가", () => null),
    L("gross", "매출총이익", "t", [gross("a"), gross("b"), sp ? sp.revenue - sp.cogs : null], "매출에서 매출원가를 뺀 이익"),
    L("sga", "판매비와관리비", "h", [cost("sga", "a"), cost("sga", "b"), sp?.sga ?? null], "급여, 임차료처럼 회사 운영에 쓴 비용"), ...accountLines(m.st, sp, "판관비", (k, now) => sgaEnd.get(k) ?? now),
    L("operating", "영업이익", "t", [at("operating", "a"), at("operating", "b"), sp?.operating ?? null], "본업으로 번 이익"),
    L("nonOpIn", "영업외수익", "h", [at("nonOpIn", "a"), at("nonOpIn", "b"), sp?.nonOpIn ?? null], "예금 이자처럼 본업 밖의 수익"), ...accountLines(m.st, sp, "영업외수익", flat),
    L("nonOpOut", "영업외비용", "h", [cost("nonOpOut", "a"), cost("nonOpOut", "b"), sp?.nonOpOut ?? null], "대출 이자처럼 본업 밖의 비용"), ...accountLines(m.st, sp, "영업외비용", flat),
    L("dep", "감가상각비(결산 때 반영할 것)", "h", [cost("dep", "a"), cost("dep", "b"), null], "장비 값을 쓰는 해마다 나눈 비용 가운데 장부에 아직 없는 것", depHtml(m), { use: ["depAnnual", "depCar"] }),
    L("baddebt", "대손상각비(충당금 설정)", "h", [cost("baddebt", "a") ?? 0, cost("baddebt", "b") ?? 0, null], "못 받을 대금에 대비한 비용", bad, m.badDebt.amount ? { use: ["badDebtBook"] } : {}),
    L("pretax", "세전이익", "f", [at("pretax", "a"), at("pretax", "b"), sp?.pretax ?? null], "법인세를 내기 전 이익"),
  ];

  const f = (x: ClosingModel["prior"]): Record<string, number | null | undefined> => {
    if (!x) return {};
    const cut = x.reduction === undefined && x.empCredit === undefined ? null : -((x.reduction ?? 0) + (x.empCredit ?? 0)), after = x.total ?? (x.computed !== undefined && cut !== null ? x.computed + cut : null);   // 신고서에는 이 둘 말고 다른 공제도 있을 수 있어 적힌 총부담세액이 먼저
    return { pretax: x.bookPretax, base: x.base, computed: x.computed, credits: cut, after, nong: x.nong, local: x.local, prepaid: x.paid === undefined ? null : -x.paid };
  };
  const last = f(m.prior), last2 = f(m.prior2);
  const T = (key: string, name: string, kind: LineKind, a: number | null, b: number | null, body = "", x: Partial<DocLine> = {}): DocLine =>
    L(`t-${key}`, name, kind, [a, b, last[key] ?? null, ...(two ? [last2[key] ?? null] : [])], TAX_TIP[key], `${help(key)}${body}`, x);
  const S = (key: string, name: string, kind: LineKind, body = "", x: Partial<DocLine> = {}) => T(key, name, kind, at(key, "a"), at(key, "b"), body, x);
  const adj = m.adjYear.map((b) => ({ b, a: m.adjNow.find((x) => x.id === b.id) })).concat(m.adjNow.filter((x) => !m.adjYear.some((y) => y.id === x.id)).map((a) => ({ a, b: a })));
  const late = m.schedule.filter((x) => taxStatus(x).label === "납부 확인 필요").length, open = m.taxBookYear.rows.filter((r) => r.status === "확인 필요").length;
  const car = m.adjNow.some((a) => a.id === "car");
  const book = splitSecs(taxBookHtml(m));
  const lines: DocLine[] = [
    T("pretax", "세전이익", "h", m.now.pretax, m.yearEnd.pretax, "", { tip: "손익계산서의 마지막 줄" }),
    S("adj", "세무조정", "h", tabs(book.map((s) => [s.title, s.html])), { ...(open ? { need: `세법 한도를 확인할 항목이 ${cnt(open)}개 있습니다.` } : {}), use: [...(car ? ["carKind", "carLog"] : []), ...(m.st.officerLoan > 0 ? ["officerLoan"] : [])] }),
    ...adj.filter(({ a, b }) => a?.include || b.include).map(({ a, b }): DocLine => ({ id: `cl-tax-j-${b.id}`, name: b.name, kind: "d", v: [a?.include ? a.amount : 0, m.adjYear.includes(b) && b.include ? b.amount : 0, null, ...(two ? [null] : [])], body: `${p(b.plain)}${meta(b.why)}<p class="meta">${lawBtn(b.ref)}</p>` })),
    ...(steps.has("exclusion") ? [S("exclusion", "익금불산입", "d", "", { use: m.credits.results.filter((r) => r.kind === "익금불산입" && canUse(r)).flatMap((r) => useKeys(r.id)) })] : []),
    S("carryLoss", "이월결손금", "h", "", { use: ["carryLoss"] }),
    S("base", "과세표준", "t"),
    S("computed", steps.get("computed")!.label.replace(/^[=+−±]\s*/, ""), "h"),
    S("credits", "감면·공제", "h", `<p><a href="#closing/credits">감면·공제 명세서에서 하나씩 보기</a></p>`),
    ...m.yearEnd.creditLines.map((c): DocLine => ({ id: `cl-tax-c-${c.id}`, name: c.name, kind: "d", v: [null, 0 - c.used, null, ...(two ? [null] : [])] })),
    T("after", "법인세", "t", m.now.afterCredits, m.yearEnd.afterCredits, "", { tip: "감면·공제까지 뺀 세금" }),
    S("local", "지방소득세", "h"), S("nong", "농어촌특별세", "h"),
    S("taxTotal", "한 해 세금 모두", "t", "", { v: [cost("taxTotal", "a"), cost("taxTotal", "b"), last.after != null && last.local != null ? last.after + last.local + (last.nong ?? 0) : null, ...(two ? [null] : [])] }),
    S("prepaid", "이미 낸 세금", "d", scheduleHtml(m), { ...(late ? { need: `기한이 지났는데 납부를 확인하지 못한 세금이 ${cnt(late)}건 있습니다.` } : {}), use: ["pr_interim"] }),
    ...(steps.has("paidOff") ? [S("paidOff", "직접 확인한 중간예납", "d")] : []),
    S("payable", "더 낼 세금", "f"), S("net", "당기순이익", "f"),
  ];
  const fixed = m.schedule.filter((x) => x.estimate !== undefined && x.id.endsWith(`:${m.st.year}`));   // 장부에 확정된 이 해 세금(schedule.ts settledTax)
  const pay = m.yearEnd.payable, paid = Math.abs((at("prepaid", "b") ?? 0) + (at("paidOff", "b") ?? 0));
  return {
    say: fixed.length ? `장부에 확정된 ${m.st.year}년 법인세와 지방소득세는 ${wonT(fixed.reduce((n, x) => n + x.settled!, 0))}입니다` : pay < 0 ? `돌려받을 법인세는 ${wonT(-pay)}으로 예상합니다` : `더 낼 법인세는 ${wonT(pay, "모름")}으로 예상합니다`,
    sub: fixed.length ? `결산 전표의 미지급세금에서 읽었습니다. 아래 표는 이 계산으로 예상한 금액이고, 더 낼 세금을 ${wonT(pay, "모름")}으로 봅니다.` : `${paid ? `이미 낸 ${wonT(paid)}을 뺀 금액이고, ` : ""}지방소득세와 농어촌특별세를 합친 세무사 확인 전 예상 금액입니다.`,
    panes: [
      { title: "손익계산서", mark: EST, tip: "매출에서 비용을 차례로 빼면 세전이익이 남습니다.", cols, lines: pl },
      { title: "법인세 계산서", mark: EST, tip: "세전이익을 세법에 맞게 고친 뒤 세금을 계산합니다.", cols: [...cols, ...(two ? [{ name: "재작년", cls: "pv m0" }] : [])], lines },
    ],
    more: [
      more("tax", "ops", "영업외수익을 뺀 기준", "이자나 지원금 없이 본업만으로 낼 세금을 봅니다.", opsHtml(m)),
      more("tax", "prior", "작년 신고서와 대조", m.prior ? "작년에 신고한 금액과 이 계산을 견줍니다." : "작년 신고서 값을 넣으면 감면율과 넘어온 공제까지 계산합니다.", compareHtml(m, log)),
    ],
  };
}

// ───────── 감면·공제 ─────────

const CREDIT_TIP: Record<string, string> = { employment: "직원이 늘면 받는 공제", "sme-special": "정해진 업종의 중소기업이 받는 감면", investment: "사업용 장비를 사면 받는 공제", winwin: "협력사 대금을 상생결제로 주면 받는 공제" };
const VERDICTS: CreditResult["verdict"][] = ["확인 필요", "해당", "조건 되면 가능", "해당 없음"];

function creditsDoc(m: ClosingModel): Omit<ClosingDoc, "part" | "name"> {
  const { results, questions, notes } = m.credits, e = m.yearEnd, sum = e.creditLines.reduce((n, l) => n + l.used, 0);
  const prior = (id: string) => { const v = id === "employment" ? m.prior?.empCredit : id === "sme-special" ? m.prior?.reduction : undefined; return v === undefined ? null : v; };
  const line = (r: CreditResult): DocLine => {
    const used = e.creditLines.find((l) => l.id === r.id)?.used, open = r.checks.filter((c) => c.ok === null).map((c) => c.label);
    return { id: `cl-credits-${r.id}`, name: r.name, kind: "", v: [r.verdict, used ?? null, prior(r.id)], tip: r.verdict === "조건 되면 가능" ? r.howTo || r.plain : (CREDIT_TIP[r.id] ?? first(r.plain)), body: creditWhy(r),
      ...(r.verdict === "확인 필요" ? { need: `확인할 조건: ${open.join(", ") || r.plain}` } : {}), use: canUse(r) ? useKeys(r.id) : [] };
  };
  const last = [m.prior?.empCredit, m.prior?.reduction].filter((x): x is number => x !== undefined);
  const hire = results.find((r) => r.hire?.length)?.hire ?? [];
  const count = (v: CreditResult["verdict"]) => `${cnt(results.filter((r) => r.verdict === v).length)}개`;
  const room = minTaxRoom(e);
  return {
    say: sum ? `올해 ${wonT(sum)}을 감면·공제받는 것으로 계산했습니다` : "올해 넣은 감면·공제가 없습니다",
    sub: `받을 수 있는 것 ${count("해당")}, 조건을 답해야 하는 것 ${count("확인 필요")}, 조건을 갖추면 받는 것 ${count("조건 되면 가능")}, 해당 없음 ${count("해당 없음")}입니다.`,
    panes: [
      { title: "감면·공제 명세서", mark: EST, tip: "세금을 줄여 주는 제도마다 우리 회사가 해당하는지 본 결과입니다.", wide: true, cols: [{ name: "판정", cls: "x" }, { name: "올해", cls: "end" }, { name: "작년", cls: "pv" }],
        lines: [...VERDICTS.flatMap((v) => results.filter((r) => r.verdict === v).map(line)), { id: "cl-credits-sum", name: "감면·공제 합계", kind: "f", v: [null, sum, last.length ? last.reduce((a, b) => a + b, 0) : null] }] },
      ...(hire.length ? [{ title: "통합고용 공제 계산", mark: EST, tip: "늘어난 직원 수에 한 명당 공제액을 곱합니다.", cols: [{ name: "직원 수", cls: "x" }, { name: "공제액", cls: "end" }],
        lines: [...hire.map((h, i): DocLine => ({ id: `cl-credits-h${i}`, name: `${h.cohort}년에 늘어난 직원, ${h.nth === 1 ? "첫해" : `${h.nth}년째`}`, kind: "", v: [`${cnt(h.people, 2)}명`, h.amount], body: p(h.text) })),
          { id: "cl-credits-hsum", name: "공제액 합계", kind: "f" as const, v: [null, hire.reduce((n, h) => n + h.amount, 0)] }] }] : []),
      { title: "더 뺄 수 있는지", mark: EST, tip: "공제가 많아도 꼭 내야 하는 최소 세금이 있습니다.", cols: [{ name: "금액", cls: "end" }], lines: [
        { id: "cl-credits-l0", name: "산출세액", kind: "", v: [e.computed], tip: "공제를 빼기 전 세금" },
        { id: "cl-credits-l1", name: "최소한 내야 하는 세금(최저한세)", kind: "", v: [e.minTaxFloor], tip: "공제를 받아도 이보다 적게 낼 수 없음" },
        { id: "cl-credits-l2", name: "최저한세가 걸리는 감면·공제", kind: "", v: [room.used], tip: "이미 뺀 금액" },
        { id: "cl-credits-l3", name: "더 뺄 수 있는 금액", kind: "f", v: [room.left] },
      ] },
    ],
    more: [more("credits", "used", "계산에 넣은 순서와 한도", "한도와 순서를 맞춰 실제로 뺀 금액입니다.", `${creditCalcHtml(m)}<ul class="notes">${notes.map((n) => `<li>${say(n)}</li>`).join("")}</ul>`),
      more("credits", "questions", "공제 조건", questions.length ? `답하지 않은 조건이 ${cnt(questions.length)}개 있습니다. 답할수록 판정이 정해집니다.` : "더 물을 조건이 없습니다.", `<p><a href="#closing/vals/credit">「정한 값」의 공제 조건으로 가기</a></p>`)],
  };
}

// ───────── 현금흐름 ─────────

const LEVEL = { ok: "좋음", info: "살펴볼 것", warn: "주의" } as const;
const FLOW = [["op", "영업활동", "본업에서 늘어난 현금"], ["inv", "투자활동", "장비와 보증금에 쓴 현금"], ["fin", "재무활동", "차입, 상환, 배당으로 바뀐 현금"]] as const;

function cashDoc(m: ClosingModel): Omit<ClosingDoc, "part" | "name"> {
  const cf = m.cash, q = m.cashPrev, TIP = "이익이 실제 현금으로 얼마나 들어왔는지 보여 줍니다.";
  if (!cf) return { say: "분개장이 없어 현금흐름표를 만들 수 없습니다", sub: "분개장을 모으면 만듭니다.", panes: [{ title: "현금흐름표", tip: TIP, wide: true, cols: [{ name: "지금까지" }], lines: [] }], more: [] };
  const secs = splitSecs(renderCash(cf, m.soon)), html = (t: string) => secs.find((s) => s.title === t || s.id === t)?.html ?? "", Y = cf.Y;
  const C = (key: string, name: string, kind: LineKind, a: number | null, b: number | null, x: Partial<DocLine> = {}): DocLine => ({ id: `cl-cash-${key}`, name, kind, v: [a, b], ...x });
  const bookMonth = +cf.to.slice(4, 6), bookSpan = bookMonth > 1 ? `1~${bookMonth}월` : "1월";
  // 초기이월이 없으면 첫날 잔액을 0원으로 세지 않고 모름으로 둔다(문제 분석 1-2, 2026-12-29).
  const unknown: Partial<DocLine> = cf.start !== null ? {} : { need: "초기이월 자료가 없어 잔액을 알 수 없습니다. 자료 수집에서 거래처별초기이월이나 작년 말 시산표를 받아 주세요." };
  return {
    say: `${mdKo(cf.to)}까지 올해 현금과 예금이 ${wonT(Math.abs(Y.total))} ${Y.total >= 0 ? "늘었습니다" : "줄었습니다"}`,
    sub: `${cf.year}년 1월 1일부터 ${toIso(cf.to)}까지 장부의 보통예금 거래로 만든 표입니다.`,
    panes: [
      { title: "현금흐름표", tip: TIP, cols: [{ name: "지금까지", cls: "end", small: bookSpan }, { name: "작년", cls: "pv" }], lines: [
        C("start", "기초 현금", "h", cf.start, q && cf.start !== null ? cf.start - q.total : null, { tip: "올해 첫날 있던 현금", ...unknown }),
        ...FLOW.flatMap(([k, name, tip]) => [C(k, name, "h", Y[k], q?.[k] ?? null, { tip, body: sectionHtml(cf, k) }),
          ...ITEMS.filter((i) => i[1] === k && (Y.cash[i[0]] || q?.cash[i[0]])).map((i) => C(`i-${i[0]}`, i[2], "d", Y.cash[i[0]], q ? q.cash[i[0]] : null, { body: p(i[3]) }))]),
        C("total", "현금 증감", "t", Y.total, q?.total ?? null),
        C("end", "기말 현금", "f", cf.end, q ? cf.start : null, { tip: `${toIso(cf.to)} 장부에 있는 현금`, ...unknown, ...(cf.diff ? { need: `기말 잔액이 장부와 ${wonT(Math.abs(cf.diff))} 다릅니다.` } : {}) }),
      ] },
      { title: "재무 상태 살핌", tip: `현금과 차입금이 무리 없는 수준인지 봅니다. 이익은 ${bookSpan} 장부 금액${cf.to.endsWith("1231") ? "입니다" : "이라 12월까지 넣은 법인세 예상의 이익과 다릅니다"}.`, noUnit: true, cols: [{ name: "판단", cls: "x" }, { name: "올해", cls: "x wt", small: `${bookSpan} 장부` }],
        lines: health(cf, m.soon).rows.map((r, i) => ({ id: `cl-cash-h${i}`, name: r.q, kind: "", v: [LEVEL[r.level], r.a], ...(r.how ? { body: howTable(r.how) } : {}) })) },
    ],
    more: [more("cash", "health", "재무 상태를 본 방법", "이익, 현금 만드는 힘, 갚을 능력을 함께 봅니다.", html("c-cash")), more("cash", "table", "달마다 보기", "이익과 현금이 다른 까닭과 달마다 오간 금액입니다.", html("현금흐름표")),
      more("cash", "type", "현금흐름 유형", "세 갈래가 들어왔는지 나갔는지로 회사 모습을 가립니다.", html("현금흐름 유형")), more("cash", "todo", "시사점과 할 일", "이 표에서 읽히는 것과 해 볼 만한 일입니다.", html("시사점·할 일"))],
  };
}

// ───────── 잉여금·배당·신용평가 ─────────

const RATIO_TIP: Record<string, string> = { 부채비율: "자본에 견준 부채의 크기", 자기자본비율: "전체 자산 가운데 회사 몫", 유동비율: "1년 안에 갚을 부채를 갚을 힘", 영업이익률: "매출 가운데 영업이익의 몫" };

function creditDoc(m: ClosingModel): Omit<ClosingDoc, "part" | "name"> {
  const s = splitSecs(renderSurplus(m)), c = splitSecs(renderCredit(m)), d = splitSecs(dividendHtml(m)), cur = m.surplusBook.cur, last = m.surplusBook.years.filter((x) => x.year < m.st.year).at(-1) ?? null;
  const pick = (xs: { title: string; html: string }[], t: string) => xs.filter((x) => x.title === t).map((x) => x.html).join("");
  // 처분할 줄(이입·준비금·배당·적립·이월)은 주주총회에 내는 양식(surplus.ts)과 같은 줄을 읽는다: 장부에는 아직 처분 전표가 없다. 작년 칸은 장부.
  const planRow = (label: string) => m.surplus.rows.find((r) => r.label.includes(label)), plain = (label: string) => planRow(label)?.plain ?? "";
  const G = (key: "carried" | "interim" | "netIncome" | "unappropriated" | "transfer" | "reserve" | "dividend" | "voluntary" | "next", name: string, kind: LineKind, src: string, minus = false, x: Partial<DocLine> = {}): DocLine =>
    ({ id: `cl-credit-s-${key}`, name, kind, v: [planRow(src)?.amount ?? null, last ? last[key] : null].map((n) => (n === null ? null : minus ? 0 - n : n)), body: p(plain(src)), ...x });
  const miss = m.advice.missing.length, amount = miss ? null : m.advice.amount, per = m.holderPay;
  const lr = new Map((m.credit.last?.rows ?? []).map((r) => [r.key as string, r]));
  const facts = m.advice.facts.map((x, i): DocLine => ({ id: `cl-credit-f${i}`, name: x.label.replace(/^[−=]\s*/, ""), kind: x.label.startsWith("−") ? "d" : x.label.startsWith("=") ? "t" : "", v: [x.amount === null ? (x.note ?? null) : x.label.startsWith("−") ? 0 - x.amount : x.amount], ...(x.note && x.amount !== null ? { tip: x.note } : {}) }));
  const settled = cur.state === "확정", grade = `${m.credit.grade.hi} ~ ${m.credit.grade.lo}`;
  return {
    say: miss ? "권장 배당은 값을 정하면 계산합니다" : amount ? `권장 배당은 ${wonT(amount)}입니다` : m.advice.head, sub: `${m.advice.timing}. 신용등급은 ${grade}로 예상합니다.`,
    panes: [
      { title: "이익잉여금처분계산서", ...(settled ? {} : { mark: EST }), tip: "쌓인 이익 가운데 얼마를 배당하고 얼마를 남기는지 보여 줍니다.", cols: [{ name: settled ? "올해 결산" : "연말 예상", cls: "end" }, { name: "작년", cls: "pv" }], lines: [
        G("carried", "앞 해에서 넘어온 잉여금", "h", "전기이월", false, { tip: "배당하지 않고 남겨 둔 이익", body: p(cur.carriedWhy) }), G("interim", "중간배당", "d", "중간배당", true),
        G("netIncome", "당기순이익", "h", "당기순이익", false, { body: p(cur.netWhy) }),
        G("unappropriated", "처분할 수 있는 잉여금", "t", "Ⅰ.", false, { tip: "배당하거나 남길 수 있는 이익" }), G("transfer", "임의적립금 이입", "d", "Ⅱ."),
        G("reserve", "이익준비금", "d", "이익준비금", true, { tip: "배당할 때 법에 따라 따로 쌓는 금액" }), G("dividend", "배당금", "d", "2. 배당금", true, { use: ["cashDividend"] }), G("voluntary", "임의적립금", "d", "3. 임의적립금", true),
        G("next", "다음 해로 넘기는 잉여금", "f", "Ⅳ.", false, { tip: "배당하고 남은 이익", body: `${p(plain("Ⅳ."))}${m.surplus.warnings.map(meta).join("")}` }),
      ] },
      { title: "권장 배당 계산", mark: EST, tip: "연말 현금에서 꼭 남길 금액을 빼면 배당할 수 있는 금액입니다.", cols: [{ name: "금액", cls: "end" }], lines: [...facts,
        { id: "cl-credit-surplus", name: "권장 배당", kind: "f", v: [amount], tip: first(m.advice.head), body: s[0]!.html, use: DIV_QUESTIONS.filter((q) => q.group !== "정관").map((q) => q.key), ...(miss ? { need: `판단에 꼭 필요한 값 ${cnt(miss)}개가 비어 있습니다.` } : {}) }] },
      { title: "주주별 배당", mark: EST, tip: m.cashDividend || !per.length ? `${m.cashDividendFrom === "답" ? "실제로 할 현금배당" : "권장 배당"}을 지분대로 나누고 소득세를 뗀 금액입니다.` : `정한 배당이 없어, 세율이 오르지 않는 가장 큰 배당 ${wonT(m.holderTotal)}으로 견줘 본 금액입니다.`, cols: [{ name: "배당금", cls: "end" }, { name: "늘어나는 세금" }, { name: "건강보험료", cls: "m0" }, { name: "받는 금액" }],
        lines: per.length ? [...per.map((x, i): DocLine => ({ id: `cl-credit-p${i}`, name: x.name, kind: "", v: [x.amount, x.tax, x.health, x.amount - x.extraTax], tip: `배당 대비 ${pctT(x.effRate)}` })),
          { id: "cl-credit-psum", name: "합계", kind: "f", v: (["amount", "tax", "health"] as const).map((k) => per.reduce((n, x) => n + x[k], 0) as Cell).concat(per.reduce((n, x) => n + x.amount - x.extraTax, 0)) }]
          : [{ id: "cl-credit-holders", name: "주주 정보를 넣으면 계산합니다", kind: "", v: [null, null, null, null], use: ["shareholders"] }] },
      { title: "신용평가", tip: "올해 결산으로 신용등급이 어떻게 바뀔지 미리 봅니다.", noUnit: true, cols: [{ name: "올해 예상", cls: "end" }, { name: "작년 평가서", cls: "pv" }, { name: "판단", cls: "x m0" }], lines: [
        { id: "cl-credit-grade", name: "예상 등급", kind: "t", v: [grade, m.credit.last?.gradeText ?? null, null], tip: m.credit.questions.length ? `비재무 항목 ${cnt(m.credit.questions.length)}개를 채우면 범위가 좁아집니다.` : "장부와 정한 값으로 계산한 범위", body: c[0]!.html, use: ["cr_ceo"] },
        ...m.credit.ratios.map((r): DocLine => ({ id: `cl-credit-r-${r.key}`, name: r.name, kind: "", v: [r.text, lr.get(r.key)?.last ?? null, r.level], ...(RATIO_TIP[r.name] ? { tip: RATIO_TIP[r.name]! } : {}), body: `${p(r.plain)}${meta(r.why)}${meta(`계산식: ${r.formula}. 기준: ${r.threshold}`)}` })),
      ] },
    ],
    more: [
      ...d.slice(m.dividend ? 1 : 0).map((x, i) => more("credit", `div${i}`, m.dividend ? x.title : "배당 권장", "", x.html)), ...(m.dividend ? [more("credit", "dividend", "배당과 급여", "배당과 급여 가운데 어느 쪽이 세금이 적은지 봅니다.", d[0]!.html)] : []),
      ...(pick(s, "처분계산서") ? [more("credit", "form", "처분계산서 양식", "주주총회에 내는 양식 그대로 적은 표입니다.", pick(s, "처분계산서"))] : []),
      more("credit", "todo", "잉여금에서 할 일", "주주총회와 배당 지급까지 챙길 것입니다.", pick(s, "잉여금 할 일")), more("credit", "wehago", "위하고 결산 화면과 대조", "위하고 결산자료와 이 계산을 견줍니다.", pick(s, "위하고 대조")),
      ...c.slice(1).map((x, i) => more("credit", `cr${i}`, x.title, "", x.html)),
    ],
  };
}

// ───────── 예산·보고 ─────────

function budgetDoc(m: ClosingModel): Omit<ClosingDoc, "part" | "name"> {
  const b = m.plan, h = splitSecs(renderBudget(m)), T = b.total, B = b.base;
  const L = (key: string, name: string, kind: LineKind, a: number, c: number, x: Partial<DocLine> = {}): DocLine => ({ id: `cl-budget-${key}`, name, kind, v: [a, c, a - c], ...x });
  const cols = [{ name: `${b.year}년 예산`, cls: "end" }, { name: `${b.baseYear}년 예상`, cls: "pv" }];
  return {
    say: `${b.year}년 예산 ${m.planConfirmed ? "을 확정했습니다" : "초안입니다"}`.replace("예산 을", "예산을"),
    sub: m.planConfirmed ? `${toIso(m.planConfirmed.at)}에 확정했습니다.` : "확정 전입니다. 기준을 바꾸면 다시 계산합니다.",
    panes: [
      { title: "예산 손익계산서", tip: "올해 예상에 내년 성장률과 인상률을 넣은 금액입니다.", cols: [...cols, { name: "차이", cls: "m0" }], lines: [
        L("revenue", "매출", "h", T.revenue, B.revenue, { use: ["bg_growth"] }), L("cost", "매출원가와 프로젝트 비용", "h", T.revenue - T.gp, B.revenue - B.gp, { tip: "행사를 치르는 데 직접 쓴 비용" }), L("gp", "팀 총이익", "t", T.gp, B.gp, { tip: "매출에서 행사 비용을 뺀 이익" }),
        L("salary", "급여", "h", T.salary, B.salary, { use: ["bg_raise"] }), L("other", "그 밖의 판매비와관리비", "h", T.other, B.other, { use: ["bg_inflation"] }),
        L("profit", "영업이익", "f", T.profit, B.profit, { tip: "내년 본업으로 벌 이익", body: `${howTable(b.basis)}${b.missing.length ? `<ul class="notes">${b.missing.map((x) => `<li>${say(x)}</li>`).join("")}</ul>` : ""}` }),
      ] },
      { title: "팀별 매출 예산", tip: "내년 매출 예산을 팀마다 나눈 금액입니다.", cols: [...cols, { name: "늘릴 인원", cls: "m0" }], lines: [
        ...b.teams.map((t): DocLine => ({ id: `cl-budget-t-${t.code}`, name: t.name, kind: "", v: [t.revenue, t.baseRevenue, `${cnt(t.hires)}명`], use: [`bg_g_${t.code}`, `bg_h_${t.code}`, `bg_hm_${t.code}`] })),
        ...(b.noTeam && (b.noTeam.revenue || b.noTeam.baseRevenue) ? [{ id: "cl-budget-tnone", name: NO_TEAM, kind: "" as const, v: [b.noTeam.revenue, b.noTeam.baseRevenue, null], tip: "장부 부서가 없거나 올해 매출이 없는 부서가 맡은 프로젝트의 매출" }] : []),
        { id: "cl-budget-tsum", name: "합계", kind: "f", v: [T.revenue, B.revenue, `${cnt(b.teams.reduce((n, t) => n + t.hires, 0))}명`] },
      ] },
    ],
    more: [
      more("budget", "plan", "달마다 나눈 예산", "팀과 달마다 나눈 예산입니다.", h[0]!.html), more("budget", "base", "예산 확정", m.planConfirmed ? `${toIso(m.planConfirmed.at)}에 확정했습니다.` : "확정하면 내년 실적과 견줍니다.", h[1]!.html),
      more("budget", "actual", "예산과 실적 견주기", m.budgetCompare ? `${m.budgetCompare.year}년 1~${m.budgetCompare.uptoMonth}월 장부와 견줍니다.` : `${m.st.year}년에 확정해 둔 예산이 없습니다.`, h[2]!.html),
      more("budget", "annual", "대표 연간 보고에 들어갈 것", "신용등급 범위와 할 일만 들어갑니다.", annualHtml(m)),
    ],
  };
}

// ───────── 납부 일정 ─────────

function payDoc(m: ClosingModel, t: TaxesModel | null | undefined, error = ""): Omit<ClosingDoc, "part" | "name"> {
  if (!t) return { say: "낼 세금을 아직 계산하지 못했습니다", sub: error || "분개장을 모으면 낼 세금을 계산합니다.", panes: [{ title: "앞으로 낼 세금", tip: "낼 날이 빠른 순서입니다.", wide: true, cols: [{ name: "금액" }], lines: [] }], more: [] };
  const x = taxParts(t), n = t.soon.first, next = t.calendar[0], vatOff = t.vat.filter((v) => v.state === "차이").length, vatMiss = t.vat.filter((v) => v.state === "납부 전표 없음").length, vatSame = t.vat.filter((v) => v.state === "맞음").length;
  const paid = [...t.vat.filter((v) => v.paid !== null).map((v) => ({ date: v.paidDate ?? v.due, name: `부가세 ${v.period}`, amount: v.paid!, note: v.state === "맞음" ? "장부와 같음" : termShow(v.state), how: "",
    ...(v.state === "차이" ? { need: `장부로 계산하면 ${wonT(v.calc)}인데 ${wonT(v.paid!)}을 냈습니다.` } : {}) })),
    ...m.paidTax.map((v) => ({ date: v.date, name: v.kind, amount: v.amount, note: v.expected === null ? "견줄 값 없음" : samePaid(v.amount, v.expected) ? "장부와 같음" : `계산은 ${wonT(v.expected)}`, how: v.how, need: undefined }))].sort((a, b) => a.date.localeCompare(b.date));
  return {
    say: t.soon.count ? `${SOON_DAYS}일 안에 낼 세금은 ${wonT(t.soon.amount, "모름")}입니다` : `${SOON_DAYS}일 안에 낼 세금이 없습니다`, sub: n ? `가장 빠른 것은 ${mdSlash(n.date)} ${n.label}입니다.` : "",
    panes: [
      { title: "앞으로 낼 세금", tip: "낼 날이 빠른 순서입니다.", cols: [{ name: "낼 날", cls: "x" }, { name: "금액", cls: "end" }, { name: "상태", cls: "x" }],
        lines: [...t.due.map((d): DocLine => ({ id: `cl-pay-${d.id}`, name: d.label, kind: "", v: [toIso(d.date), d.amount, termShow(d.state)], tip: d.kind, body: p(d.how), ...(d.state === "확인 필요" ? { need: "자금계획에 같은 세금일 수 있는 줄이 있습니다." } : {}) })),
          ...(t.due.length ? [{ id: "cl-pay-sum", name: "합계", kind: "f" as const, v: [null, t.due.reduce((s, d) => s + (d.amount ?? 0), 0), null] }] : [])] },
      { title: "이미 낸 세금", tip: "장부에 적힌 납부 금액과 맞는지 함께 봅니다.", cols: [{ name: "낸 날", cls: "x" }, { name: "금액", cls: "end" }, { name: "대조", cls: "x" }],
        lines: paid.map((v, i): DocLine => ({ id: `cl-pay-d${i}`, name: v.name, kind: "", v: [toIso(v.date), v.amount, v.note], body: p(v.how), ...(v.need ? { need: v.need } : {}) })) },
    ],
    more: [
      more("pay", "advice", "챙길 것과 까닭", t.advice[0]?.text ?? "지금 따로 챙길 것은 없습니다.", x.advice), more("pay", "calendar", "신고 일정", next ? `다음은 ${mdSlash(next.date)}까지 ${next.what}입니다.` : "", x.calendar),
      more("pay", "vat", "지난 부가세 대조", vatOff ? `계산과 납부가 다른 분기가 ${cnt(vatOff)}개 있습니다. 「이미 낸 세금」의 노란 줄입니다.` : vatSame ? `장부로 계산한 부가세와 실제로 낸 금액이 ${cnt(vatSame)}개 분기 모두 같습니다.` : "아직 견줄 수 있는 납부가 없습니다.", x.vat, vatMiss ? `납부 전표가 없는 분기가 ${cnt(vatMiss)}개 있습니다.` : ""),
      more("pay", "payees", "원천세·4대보험 내는 곳", "내는 곳마다 남은 예수금과 마지막 납부를 봅니다.", x.payees), more("pay", "wht", "원천세 신고서에 적을 숫자", "신고서 칸 순서대로 적어 둔 금액입니다.", `${x.wht}${x.words}`),
    ],
  };
}

type Doc = Omit<ClosingDoc, "part" | "name">;
/** 서류의 글을 모두 연도로 적은 것. 줄 id·칸 모양 이름·정한 값 열쇠는 그대로. */
function inYears(d: Doc, y: number): Doc {
  const t = (x: string) => yearWords(x, y), opt = <K extends string>(k: K, x: string | undefined) => (x === undefined ? {} : { [k]: t(x) });
  const line = (l: DocLine): DocLine => ({ ...l, name: t(l.name), v: l.v.map((c) => (typeof c === "string" ? t(c) : c)), ...opt("tip", l.tip), ...opt("need", l.need), ...opt("body", l.body) });
  return { say: t(d.say), sub: t(d.sub), more: d.more.map(line),
    panes: d.panes.map((p) => ({ ...p, title: t(p.title), tip: t(p.tip), cols: p.cols.map((c) => ({ ...c, name: t(c.name) })), lines: p.lines.map(line) })) };
}

/** 서류 일곱 가지(차례와 이름은 view.ts PARTS). */
export function closingDocs(m: ClosingModel, v: ClosingView = {}): Record<Part, ClosingDoc> {
  const of: Record<Part, Omit<ClosingDoc, "part" | "name">> = { law: lawDoc(v.law, v.busy), tax: taxDoc(m, v.log ?? []), credits: creditsDoc(m), cash: cashDoc(m), credit: creditDoc(m), budget: budgetDoc(m), pay: payDoc(m, v.taxes, v.payError) };
  // 지난 해 결산을 보는 중이면 「올해」「작년」을 연도로(yearwords.ts). 납부 일정은 늘 오늘 기준이라 그대로 둔다.
  const y = m.st.year, dated = y !== m.todayYear;
  return Object.fromEntries(PARTS.map(([part, name]) => [part, { part, name, ...(dated && part !== "pay" ? inYears(of[part], y) : of[part]) }])) as Record<Part, ClosingDoc>;
}
/** 확인할 것이 있는 줄(노란 줄). */
export const docNeeds = (d: ClosingDoc): DocLine[] => [...d.panes.flatMap((x) => x.lines), ...d.more].filter((l) => l.need);

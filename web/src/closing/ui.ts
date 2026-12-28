// 결산 칸을 화면에 붙인다. 답과 받은 조문 기록은 이 브라우저 저장소에만 둔다(서버로 보내지 않음).
// 조문 확인 단추만 밖으로 나간다: 서버(/api/law-oc)에서 OC 를 받고, 확장이 이 PC 에서 법령 이름·조문 번호만 보내 받는다.
import { failed } from "../failNote";
import { seoulYmd, toIso } from "../calc/util";
import { secTabs } from "../secTabs";
import { isEdited, mountSheet } from "../report/sheet";
import { logEstimate, type EstimateLog } from "./remaining";
import { prevEstimate } from "../calc/outlook";
import { readNoted, updateStored, type Backend, type Captures } from "../localstore";
import { answersFor, buildClosing, dropCleared, storeAnswers, type ClosingAnswers, type ClosingExt } from "./build";
import { goneOption } from "./field";
import { NEW_ROW, newShareholderIds, shareholderRowOf, shareholderRows } from "./shareholders";
import { closingMeta, PARTS, type Part } from "./view";
import { SHEET_ID, openPlace, renderClosing, showPart } from "./sheet";
import { printSheet } from "./printsheet";
import { dividendSheet } from "./divprint";
import type { ClosingModel } from "./build";
import { taxStatus, setTaxConfirmation, type TaxDue } from "./schedule";
import { buildTaxes, type TaxesModel } from "./taxes";
import { compareArticle, fetchArticle, fetchDelegated, type ArticleResult, type Ask } from "./lawcheck";
import { checkAll, flagsOf, proofsOf, storeYears, tablesUnchecked, watchDue, type WatchRow, type WatchStore } from "./lawwatch";
import { BUDGET_KEY, confirmBudget, readBudgetStore } from "./teambudget";
import { creditLaws, creditLawMissing, setCreditLaw } from "./creditlaw";
import { lawModel, readRuleInput, wireLaw } from "./lawview";
import { RULE_KEYS, parseRule, rule, ruleLabel, setRuleState, showRule, type Confirmed, type Confirms, type RuleKey } from "./rules";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { LOAN_DUE_KEY, LOAN_STATE_KEY, readLoanDue, readLoanState } from "../calc/loans";
import { corpTaxCsvAnswers, creditSettingsAnswers, dividendSettingsAnswers, fixedAssetCsvAnswers, oldFileKind, shareholderCsvAnswers } from "./oldinput";
import { cnt, parseLooseAmount } from "../calc/money";

/** 예전 프로그램 파일 → 답에 합칠 것. 주주는 기존 주주 칸을 모두 바꾼다. */
export function importAnswers(kind: string, text: string, year: number): { answers: Record<string, string | number>; note: string; clear: string[]; store?: Record<string, unknown> } {
  if (kind === "divset") return { ...dividendSettingsAnswers(text), clear: [] };
  if (kind === "creditset") return { ...creditSettingsAnswers(text), clear: [] };
  if (kind === "corptax") return { ...corpTaxCsvAnswers(text, year), clear: [] };
  if (kind === "fixedassets") return { ...fixedAssetCsvAnswers(text, year), clear: [] };
  if (kind === "shareholders") return { ...shareholderCsvAnswers(text), clear: ["sh_", "shareholders"] };
  return { answers: {}, note: "모르는 파일 종류입니다.", clear: [] };
}

/** 확정된 만기일만: 상태가 「예정」(연장 예정, 미확정)인 차입처는 뺀다. 「상환」은 넣은 날에 갚으므로 그대로 둔다. */
export const settledLoanDue = (due: Record<string, string> | null, state: Record<string, string> | null) =>
  due ? Object.fromEntries(Object.entries(due).filter(([k]) => state?.[k] !== "예정")) : null;

const ANSWERS = "closing-answers", ARTICLES = "closing-articles", RULES = "closing-rules", WATCH = "closing-lawwatch", ESTLOG = "closing-estlog";

/** 저장해 둔 세법 확인 값·조문 기록을 읽어 계산에 쓰게 한다(rules.ts setRuleState). */
export async function loadRuleState(b: Backend): Promise<{ confirms: Confirms; watch: WatchStore | undefined }> {
  const confirms = ((await readNoted(b, RULES, "세법 확인 값")) as Confirms | null) ?? {};
  const watch = ((await readNoted(b, WATCH, "조문 기록")) ?? undefined) as WatchStore | undefined;
  // 기록에 든 해마다(1~5월엔 작년·올해) 그해 값으로 대조한 알림·확인을 넣는다(연도 넘어갈 때 점검 17).
  const ys = storeYears(watch);
  setRuleState(confirms, ys.map((y) => flagsOf(watch, y)), ys.map((y) => proofsOf(watch, y)));
  setCreditLaw(watch); // 감면·공제 후보는 조문 대조를 거친 것만 스스로 계산에 넣는다
  return { confirms, watch };
}

/** 「세법 기준」에서 체크한 값을 확인함으로 저장한다. 값 글을 못 읽으면 저장하지 않고 이유를 돌려준다. */
export async function confirmRules(
  b: Backend, year: number, picks: [RuleKey | `credit:${string}`, string | null][], meta: Omit<Confirmed, "value">,
): Promise<{ ok: true; n: number } | { ok: false; error: string }> {
  if (!picks.length) return { ok: false, error: "체크한 항목이 없습니다." };
  if (!meta.src.trim() || !meta.who.trim()) return { ok: false, error: "「확인처」과 「확인한 사람」을 입력해 주세요." };
  const add: Record<string, Confirmed> = {};
  const memo = meta.memo?.trim() ? { memo: meta.memo.trim() } : {};
  const { memo: _m, ...base } = meta;
  for (const [key, text] of picks) {
    // 감면·공제 후보(조문에 값이 안 보인 것): 값은 코드 표 그대로, 확인한 근거만 남긴다.
    if (key.startsWith("credit:")) {
      if (!creditLaws(year).some((c) => `credit:${c.id}` === key)) return { ok: false, error: "모르는 감면·공제 항목입니다." };
      add[key] = { ...base, src: meta.src.trim(), who: meta.who.trim(), value: true, ...memo };
      continue;
    }
    const k = key as RuleKey;
    const value = text === null ? rule(k, year).value : parseRule(k, text);
    if (value === null) return { ok: false, error: `「${ruleLabel(k)}」 값이 비었거나 맞지 않습니다. 숫자를 넣고, 구간은 위 줄보다 큰 상한으로, 세율은 0~100%로 입력해 주세요. (지금 값: ${showRule(k, rule(k, year).value)})` };
    add[k] = { ...base, src: meta.src.trim(), who: meta.who.trim(), value, ...memo };
  }
  // 저장 직전 값에 더한다(다른 탭에서 확인한 값을 지우지 않게). 읽지 못하면 저장하지 않는다(그러면 예전 확인 값이 모두 지워진다).
  try { await updateStored<Confirms>(b, RULES, (v) => (v as Confirms | undefined) ?? {}, (all) => ({ ...all, [String(year)]: { ...(all[String(year)] ?? {}), ...add } })); }
  catch { return { ok: false, error: "확인 값을 저장하지 못했습니다. 새로고침한 뒤 다시 해 주세요." }; }
  return { ok: true, n: picks.length };
}
const NUMERIC = new Set(["closingYear", "carryLoss", "headcountNow", "headcountPrev", "hcOther", "hcKin", "hcYouthAdd", "hcYouth", "hcYouthPrev", "hcPrevPrev", "hcPrev3", "hcYouthPrev2", "cr_exp", "prevRevenue", "bg_growth", "bg_raise", "bg_inflation", "cashDividend", "depAnnual", "depCar"]);
/** 숫자 칸: 위 목록, 작년 신고서(pr_*)·고친 공제 금액(ca_*)·주주 숫자 칸. */
const isNumeric = (k: string) => NUMERIC.has(k) || /^(pr_|ca_)/.test(k) || /^sh_[^_]+_(share|wageAmt|fin|other)$/.test(k) || /^dv_(bigAmt|retireAmt|netIncome)$/.test(k) || /^bg_(g|h|hm)_/.test(k) || /^cr_last(Year|Debt|Equity|Borrow|Current|Opm|Icr|Revenue)$/.test(k);

/** 칸 값 → 답. 빈 칸·못 읽는 숫자는 모름(넣지 않음). */
export function parseAnswers(entries: [string, string][]): ClosingAnswers {
  const out: Record<string, string | number> = {};
  for (const [k, raw] of entries) {
    const v = raw.trim();
    if (!v) continue;
    if (isNumeric(k)) {
      const n = parseLooseAmount(v, ["원", "%"]);
      if (n !== null) out[k] = n;
    } else out[k] = v;
  }
  return out as ClosingAnswers;
}

export const loadAnswers = async (b: Backend) => ((await b.get(ANSWERS)) as ClosingAnswers | undefined) ?? {};
/** 같은 시각에 확인한 다른 세목과 결산 답을 보존한다. */
export const saveTaxConfirmation = (b: Backend, item: TaxDue, paid: boolean) =>
  updateStored<Record<string, unknown>>(b, ANSWERS, (v) => (v as Record<string, unknown> | undefined) ?? {},
    (stored) => setTaxConfirmation(stored, item, paid));

/** 그해 답을 저장 직전 값에서 고친다(칸 저장·파일 가져오기가 함께 쓰는 한 길). 바꾸지 않은 답(다른 탭에서 고친 칸·납부 확인)은 그대로 남는다. */
export async function changeAnswers(b: Backend, year: number, change: (answers: Record<string, unknown>) => void): Promise<void> {
  await updateStored<ClosingAnswers>(b, ANSWERS, (v) => (v as ClosingAnswers | undefined) ?? {}, (stored) => {
    const next = { ...answersFor(stored, year) } as Record<string, unknown>;
    change(next);
    return storeAnswers(stored, next, year);
  });
}

/** 폼의 칸 하나. edited = 그린 뒤 고침(isEdited). */
export interface FormCell { key: string; value: string; edited: boolean }
/** 폼 → 답: 고친 칸만 바꾼다(빈 칸·못 읽는 숫자는 지움).
 *  주주 줄은 더하고 뺀다. drawn = 화면을 그릴 때 저장돼 있던 줄 이름(주주 폼이 아니면 없음): 그 가운데 지금 화면에 없는 줄만 지우고,
 *  새 줄과 그 사이 다른 곳에서 지운 줄(고쳤을 때만)은 조각이 남지 않게 모든 칸을 적는다. */
export function applyForm(answers: Record<string, unknown>, cells: FormCell[], drawn?: string[]): void {
  const stored = new Set(shareholderRows(answers)), edited = new Set(cells.filter((c) => c.edited).map((c) => shareholderRowOf(c.key)));
  const shown = new Set(cells.map((c) => shareholderRowOf(c.key)));
  if (drawn) dropCleared(answers, ["shareholders", ...drawn.filter((id) => !shown.has(id)).map((id) => `sh_${id}_`)]);
  const whole = (id: string) => !stored.has(id) && (edited.has(id) || !drawn?.includes(id));
  const write = cells.filter((c) => { const id = shareholderRowOf(c.key); return c.edited || (id !== undefined && whole(id)); });
  for (const c of write) delete answers[c.key];
  Object.assign(answers, parseAnswers(write.map((c) => [c.key, c.value])));
}

const day = (d: string) => (/^\d{8}$/.test(d) ? toIso(d) : "시행일 미확인");

export function lawStateText(r: ArticleResult, cmp?: ReturnType<typeof compareArticle>): string {
  if (!r.ok) return `조문을 못 받음: ${r.reason}`;
  const c = cmp === "바뀜" ? "바뀜 — 계산 기준을 세무사와 다시 확인하세요" : cmp ?? "";
  return `${day(r.effective)} 시행${c ? ` · ${c}` : ""}`;
}

type Saved = Record<string, { hash: string; effective: string }>;
const readArticles = (v: unknown) => (v as Saved | undefined) ?? {};
const keyOf = (r: { law: string; jo: number; sub: number }) => `${r.law}|${r.jo}|${r.sub}`;

/**
 * 받은 조문을 '기준 글'과 비교한다. 기준은 처음 받은 글이고, 사용자가 확인(confirmArticle)할 때만 바뀐다.
 * 그래서 한번 바뀌면 확인할 때까지 계속 '바뀜'으로 보인다.
 */
export async function recordArticle(b: Backend, r: ArticleResult): Promise<{ text: string; changed: boolean }> {
  if (!r.ok) return { text: lawStateText(r), changed: false };
  // 견주기와 「처음 받음」 저장을 한 번에 한다(조문을 연달아 받거나 다른 탭에서 확인해도 서로 지우지 않게).
  let cmp!: ReturnType<typeof compareArticle>;
  await updateStored<Saved>(b, ARTICLES, readArticles, (all) => {
    cmp = compareArticle(all[keyOf(r)], r);
    return cmp === "처음 받음" ? { ...all, [keyOf(r)]: { hash: r.hash, effective: r.effective } } : all;
  });
  if (cmp === "처음 받음") {
    return { text: `${day(r.effective)} 시행 · 처음 받음(이 글을 기준으로 둠)`, changed: false };
  }
  return { text: lawStateText(r, cmp), changed: cmp === "바뀜" };
}

/** 바뀐 조문을 세무사와 확인한 뒤 새 글을 기준으로 둔다. */
export async function confirmArticle(b: Backend, r: { law: string; jo: number; sub: number; hash: string; effective: string }) {
  await updateStored<Saved>(b, ARTICLES, readArticles, (all) => ({ ...all, [keyOf(r)]: { hash: r.hash, effective: r.effective } }));
}

/** 오늘(서울) YYYYMMDD. */
const todaySeoul = () => seoulYmd(Date.now());

/** 칸 하나를 만든다(이벤트는 한 번만 붙임). show(자료) 로 다시 그린다. */
/** onModel: 결산 답을 저장해 다시 계산한 뒤 새 결산 모델을 넘긴다(현황 「법인세 추가 납부세액」을 같이 바꾸려고). */
/** YYYYMMDD 에 n일. */

export function makeClosing(el: HTMLElement, backend: Backend, ask: Ask, onModel: (m: ClosingModel | null) => void = () => {}, mayLog: () => boolean = () => true) {
  let captures: Captures = {};
  let today = todaySeoul();
  /** 주소 #closing/<단계> → 단계(오늘 할 일·다른 화면에서 바로 옴). */
  const partOf = (h: string): Part | null => { const k = /^#closing\/(\w+)/.exec(h)?.[1]; return PARTS.some(([p]) => p === k) ? (k as Part) : null; };
  /** 주소에 단계가 없으면(#closing) 늘 이 단계. 마지막 본 단계 기억은 메뉴를 고를 때 shell 이 주소로 바꿔 준다. */
  const FIRST: Part = "tax";
  let part: Part | null = partOf(location.hash) ?? FIRST;
  /** 표 한 장: 줄 펼치기·초점 지키기는 공용 부품(report/sheet.ts), 단계 펼치기는 여기. */
  let view: () => string = () => "";
  const sheet = mountSheet(el, SHEET_ID, "closing-span", () => view());
  const pick = (p: Part | null) => {
    part = p;
    showPart(el, p);
    // 고른 단계 줄이 화면 아래쪽에 걸리면(휴대폰·낮은 창) 위로 올려 편 줄이 보이게 한다
    const at = p && el.querySelector(`tr[data-step="${p}"]`);
    if (at && at.getBoundingClientRect().bottom > innerHeight * 0.75) at.scrollIntoView({ block: "start" });
  };
  /** 주소 #closing/<단계>/<묶음 이름> → 그 줄(찾기·오늘 할 일에서 바로 옴, 제안 4·9). */
  const secOf = (h: string) => { const k = /^#closing\/\w+\/(.+)$/.exec(h)?.[1]; if (!k) return null; try { return decodeURIComponent(k); } catch { return k; } };
  const goSec = (p: Part, name: string) => {
    const at = openPlace(el, p, name);
    waiting = at ? null : name;
    if (at) { sheet.keep(); at.scrollIntoView({ block: "start" }); }
  };
  /** 아직 못 연 줄. 계산이 끝나기 전에 주소로 들어오면 그 줄이 없으니, 그린 뒤 한 번 더 연다. */
  let waiting = partOf(location.hash) ? secOf(location.hash) : null;
  /** 주소가 가리키는 단계·줄을 편다. 화면 틀(shell)이 쪽을 보이고 맨 위로 올린 뒤에 부른다: 먼저 하면 휴대폰에서 자리가 풀린다. */
  const toPlace = () => { const p = partOf(location.hash) ?? (location.hash === "#closing" ? FIRST : null); waiting = null; if (!p) return; pick(p); const s = secOf(location.hash); if (s) goSec(p, s); };
  let taxesM: TaxesModel | null = null;
  let model: ClosingModel | null = null;
  /** 쪽 제목 줄의 기준일(제목은 메뉴 틀이 그린다). */
  const setMeta = (html: string) => { const x = el.ownerDocument?.getElementById("closing-meta"); if (x) x.innerHTML = html; };
  let watchRows: WatchRow[] | undefined, busy = "", autoTried = false;
  // 본인 확인표가 계산한 자금 전망(배당 판단·유동성: 가장 낮은 잔액, 오늘 잔액과 곧 나갈 금액). 본인 확인표가 그려진 뒤 setForecast 로 받는다.
  let forecast: ClosingExt["forecast"] = null;
  let forecastStale = false;   // 6개월 자금 전망이 바뀌었는데 결산 화면이 안 보여 아직 다시 그리지 않음
  const shown = () => !el.closest<HTMLElement>(".page")?.hidden;
  window.addEventListener("hashchange", () => setTimeout(() => { if (forecastStale && model && shown()) void draw(); }, 0));
  type F = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const fieldsIn = (root: ParentNode) => Array.from(root.querySelectorAll<F>("[data-q]"));

  /** 저장된 값을 칸에 넣고, 그 값을 「고치지 않은 값」으로 삼는다(적던 값인지는 이것과 견줘 안다). */
  const fill = (f: F, v: string) => {
    if (f instanceof HTMLSelectElement && v !== "" && !Array.from(f.options).some((o) => o.value === v)) f.add(new Option(goneOption(v)[1], v));
    f.value = v;
    if (f instanceof HTMLSelectElement) Array.from(f.options).forEach((o) => { o.defaultSelected = o.selected; });
    else f.defaultValue = f.value;
  };
  /** 화면에 보이는 결산의 해. 저장은 늘 이 해로 한다(다시 계산하는 사이 model 은 이미 다른 해일 수 있다). */
  const yearShown = () => Number(el.querySelector<HTMLElement>("[data-year]")!.dataset.year);
  /** 다시 그린다. 저장하지 않은 칸의 글은 늘 지킨다(공용 sheet.hold). 버릴 때만 done: 저장을 끝낸 폼, 또는 "all"(파일을 가져옴). 해가 바뀌면 앞 해의 글은 옮기지 않는다(결산 표의 data-year).
   *  펼친 칸(details)은 순서로 기억해 다시 펼친다. */
  const draw = async (done?: Element | "all") => {
    // 펼친 칸 기억: data-key 가 있는 것은 이름으로, 없는 것은 그들끼리의 순서로(앞에 칸이 생겨도 밀리지 않게).
    const all = () => Array.from(el.querySelectorAll<HTMLDetailsElement>("details"));
    const openKeys = new Set(all().filter((d) => d.dataset.key && d.open).map((d) => d.dataset.key!));
    const opened = all().filter((d) => !d.dataset.key).map((d) => d.open);
    const stored = await loadAnswers(backend);
    const rs = await loadRuleState(backend);
    let m;
    const mc = await readNoted(backend, "minCash", "최소 보유현금"); // 자금 화면에서 정한 최소 보유현금(ownPage MIN_CASH)
    // 본인 확인표 「자금」에서 넣은 차입처별 만기일. 「연장 예정(미확정)」은 확정 전이라 쓰지 않는다(수집한 만기일 그대로).
    const loanDue = settledLoanDue(readLoanDue(await readNoted(backend, LOAN_DUE_KEY, "차입금 만기")), readLoanState(await readNoted(backend, LOAN_STATE_KEY, "차입금 상환 상태")));
    const tt = await readNoted(backend, "teamTargets", "팀 목표"); // 본인 확인표의 팀 목표(목표 수익률)
    const fixes = readFixes(await readNoted(backend, FIXES_KEY, "점검에서 직접 정한 것")); // 점검에서 직접 이은 프로젝트·거래처
    const budgetStore = readBudgetStore(await readNoted(backend, BUDGET_KEY, "예산 기준"));
    try { m = buildClosing(captures, stored, today, { minCash: typeof mc === "number" ? mc : null, forecast, loanDue, teamTargets: tt && typeof tt === "object" ? (tt as Record<string, Record<string, unknown>>) : null, budgetStore, fixes }); }
    catch (e) { model = null; setMeta(""); el.innerHTML = `<section class="closing"><p class="meta">계산하다 멈췄습니다: ${String((e as Error).message ?? e).replace(/[<>&]/g, "")}</p></section>`; return; }
    model = m;
    forecastStale = false;
    if (!m) { setMeta(""); el.innerHTML = `<section class="closing"><p class="meta">분개장을 수집하면 계산합니다.</p></section>`; return; }
    let payError = "";
    try { taxesM = buildTaxes(captures, today, m.schedule, fixes); }
    catch (e) { taxesM = null; payError = `세금 납부 계산이 멈췄습니다: ${String((e as Error).message ?? e)}`; }
    // 예상과 실제 대조: 한 해가 안 끝난 장부일 때 그달의 연말 어림을 한 줄 남긴다(같은 달은 마지막 값, 값이 같으면 다시 쓰지 않음).
    // 읽기에 실패하면 기록을 건너뛴다(빈 기록으로 덮어쓰면 지난 전망이 모두 지워진다).
    const got = await backend.get(ESTLOG).then((v) => ({ ok: true as const, v }), () => ({ ok: false as const, v: undefined }));
    let log = (got.v as EstimateLog[] | undefined) ?? [];
    //   기록은 늘 올해 결산 것(thisYearEst) — 화면이 작년 결산을 보여도 올해 1월 연말 어림을 남긴다(연도 넘어갈 때 점검 바).
    const est = m.thisYearEst;
    if (got.ok && est && mayLog()) {   // 최신 자료인지 확인하지 못했으면 남기지 않는다(옛 자료의 어림이 이번 달 기록을 덮지 않게)
      const e: EstimateLog = { ...est, month: today.slice(0, 6), day: today };
      const old = log.find((x) => x.year === e.year && x.month === e.month);
      if (!old || JSON.stringify({ ...old, day: "" }) !== JSON.stringify({ ...e, day: "" })) {
        log = logEstimate(log, e);
        try { await updateStored<EstimateLog[] | undefined>(backend, ESTLOG, (v) => v as EstimateLog[] | undefined, (cur) => logEstimate(cur, e)); }
        catch { /* updateStored 가 알렸다 — 이번 화면은 그대로 그린다 */ }
      }
    }
    // 대표 월간·연간 「지난달 전망과 견줌」: 같은 해 이번 달 앞의 마지막 연말 어림(확정 + 확보 매출).
    // 계산 결과는 같은 입력이면 함께 쓰는 값이라 고치지 않고 사본에 붙인다.
    //   대표 보고는 보고하는 해의 전망(outlooks)을 고르므로 해마다 그 해 기록에서 붙인다(해마다 그 해 기록의 지난달 어림).
    const ym = today.slice(0, 6);
    m = { ...m, outlook: { ...m.outlook, prev: prevEstimate(log, m.outlook.year, ym) }, outlooks: m.outlooks.map((o) => ({ ...o, prev: prevEstimate(log, o.year, ym) })) };
    model = m;
    setMeta(closingMeta(m));
    const shownM = m, law = lawModel(m.st.year, rs.watch, watchRows), back = sheet.hold(done);
    view = () => renderClosing(shownM, { part, taxes: taxesM, payError, law, busy, log });
    el.innerHTML = sheet.fresh();
    // 한 줄 안에서 갈라 보는 것(계산·남은 달 예상…, 항목별 연말 추정 | 지금까지)은 작은 탭으로. 안쪽 탭부터 묶어야 바깥 탭이 통째로 옮긴다.
    el.querySelectorAll<HTMLElement>(".tb-scope").forEach((box) => {
      const gs = Array.from(box.querySelectorAll<HTMLElement>(":scope > .grp"));
      gs.forEach((g, i) => { g.dataset.g = String(i); });
      const name = box.parentElement?.closest<HTMLElement>("[data-tab]")?.dataset.tab ?? "";
      secTabs(box, `closing-${box.closest(".xr")?.id}-${name}`, gs.map((g, i) => ({ title: g.dataset.tab ?? g.querySelector("h4")?.textContent?.trim() ?? `묶음 ${i + 1}`, start: `[data-g="${i}"]` })));
    });
    const answers = answersFor(stored, m.st.year);
    all().filter((d) => d.dataset.key).forEach((d) => { if (openKeys.has(d.dataset.key!)) d.open = true; });
    all().filter((d) => !d.dataset.key).forEach((d, i) => { if (opened[i]) d.open = true; });
    for (const f of fieldsIn(el)) {
      const k = f.dataset.q!;
      // 주주 칸은 화면이 저장된 값으로 이미 그렸다(급여 사원은 지금 장부의 사원 코드로 맞춰 고름).
      const v = shareholderRowOf(k) ? undefined : (answers as Record<string, unknown>)[k];
      if (v !== undefined) fill(f, String(v));
    }
    back();
    if (waiting && part) { goSec(part, waiting); waiting = null; }
  };
  const redraw = async (done?: Element | "all") => { await draw(done); onModel(model); };
  /** 조문을 전부 받아 견준다(단추 또는 스스로). 한 번에 하나만. */
  const runWatch = async () => {
    if (busy || !model) return;
    // 결산할 해와 함께 고를 수 있는 해(1~5월엔 작년·올해)를 한 번에 대조한다. 화면에 보이는 해가 먼저.
    const year = model.st.year, years = [year, ...model.years.filter((y) => y !== year && y >= year - 1 && y <= year + 1)];
    busy = "조문 받는 중…";
    const say = (t: string) => { const s = el.querySelector<HTMLElement>("[data-law-all-msg]"); if (s) s.textContent = t; const b = el.querySelector<HTMLButtonElement>("[data-law-all]"); if (b) b.disabled = true; };
    say(busy);
    try {
      const prev = (await backend.get(WATCH)) as WatchStore | undefined; // 못 읽으면 덮어쓰지 않고 아래 catch 로
      const r = await checkAll(years, today, prev, (ref) => fetchArticle(ref, { ask }), (d, n) => { busy = `조문(시행령·시행규칙 포함) 받는 중… ${d}/${n}`; say(busy); },
        (ref) => fetchDelegated(ref, { ask }));
      watchRows = r.rows;
      await backend.set(WATCH, r.store);
    } catch (e) { failed("조문을 받거나 저장하지 못했습니다(다음에 다시 시도)")(e); }
    busy = "";
    await redraw();
  };
  wireLaw(el);
  el.addEventListener("submit", async (ev) => {
    const formEl = ev.target as HTMLElement;
    if (formEl.matches("form.law-form")) {
      ev.preventDefault();
      const msg = formEl.querySelector<HTMLElement>("[data-law-msg]")!;
      const val = (sel: string) => formEl.querySelector<HTMLInputElement | HTMLSelectElement>(sel)?.value ?? "";
      const picks = Array.from(formEl.querySelectorAll<HTMLInputElement>("input[data-rk]")).filter((c) => c.checked).map((c): [RuleKey | `credit:${string}`, string | null] => {
        const k = c.dataset.rk as RuleKey | `credit:${string}`;
        return [k, k.startsWith("credit:") ? null : readRuleInput(formEl, k as RuleKey)];
      });
      const year = yearShown();
      let r: Awaited<ReturnType<typeof confirmRules>>;
      try { r = await confirmRules(backend, year, picks, { by: val("[data-law-by]") === "자료" ? "자료" : "세무사", src: val("[data-law-src]"), who: val("[data-law-who]"), effective: val("[data-law-eff]"), memo: val("[data-law-memo]"), at: today }); }
      catch { r = { ok: false, error: "이 브라우저에 저장하지 못했습니다." }; }
      if (!r.ok) { msg.textContent = r.error; return; }
      await redraw(formEl);
      const m2 = el.querySelector<HTMLElement>("[data-law-msg]");
      if (m2) m2.textContent = `${cnt(r.n)}개 저장했습니다. 계산에 바로 반영했습니다.`;
      return;
    }
    if (!formEl.matches("form.closing-form")) return;
    ev.preventDefault();
    const cells = fieldsIn(formEl).map((f): FormCell => ({ key: f.dataset.q!, value: f.value, edited: isEdited(f) }));
    const drawn = formEl.querySelector<HTMLElement>(".sh-rows")?.dataset.rows?.split(",").filter(Boolean);
    try { await changeAnswers(backend, yearShown(), (a) => applyForm(a, cells, drawn)); }
    catch { formEl.insertAdjacentHTML("beforeend", `<p class="tool-warn">이 브라우저에 저장하지 못했습니다(사생활 보호 창이거나 저장 공간 부족).</p>`); return; }
    await redraw(formEl);
  });
  // 예전 프로그램 파일 고르기: 이 브라우저에서만 읽어 답에 합친다.
  el.addEventListener("change", async (ev) => {
    const input = ev.target as HTMLInputElement;
    if (input.closest("form.year")) { input.form!.requestSubmit(); return; }   // 결산할 해는 고르면 바로 다시 계산
    const kind = input.dataset?.import;
    if (!kind || !input.files?.length) return;
    const note = (t: string) => { const n = (el.querySelector<HTMLElement>(`[data-import="${kind}"]`) ?? input).closest(".import")?.querySelector<HTMLElement>("[data-import-note]"); if (n) n.textContent = t; };
    try {
      const year = yearShown();
      const notes: string[] = [], got: ReturnType<typeof importAnswers>[] = [];
      // 「한꺼번에 고르기」(old)는 파일 이름으로 종류를 가른다. 가져오지 않는 파일은 까닭을 적는다.
      for (const file of Array.from(input.files)) {
        const k = kind === "old" ? oldFileKind(file.name) : { kind };
        if ("why" in k) { notes.push(`${file.name}: 가져오지 않음 — ${k.why}.`); continue; }
        const r = importAnswers(k.kind, await file.text(), year);
        notes.push(kind === "old" ? `${file.name}: ${r.note}` : r.note);
        if (!Object.keys(r.answers).length && !Object.keys(r.store ?? {}).length) continue;
        for (const [sk, sv] of Object.entries(r.store ?? {})) await backend.set(sk, sv);
        got.push(r);
      }
      if (got.length) {
        await changeAnswers(backend, year, (a) => { for (const r of got) { dropCleared(a, r.clear); Object.assign(a, r.answers); } });
        await redraw("all");
      }
      note(notes.join(" "));
    } catch { note("파일을 읽거나 저장하지 못했습니다."); }
  });
  el.addEventListener("click", async (ev) => {
    const t = ev.target as HTMLElement;
    const taxButton = t.closest<HTMLButtonElement>("button[data-tax-confirm]");
    if (taxButton && model) {
      const item = model.schedule.find((x) => x.id === taxButton.dataset.taxConfirm);
      if (!item) return;
      const { confirm } = taxStatus(item);
      if (confirm === null) return;
      taxButton.disabled = true;
      try {
        await saveTaxConfirmation(backend, item, confirm);
      } catch {
        const note = el.querySelector<HTMLElement>("[data-tax-msg]");
        if (note) note.textContent = "납부 확인을 저장하지 못했습니다. 다시 시도해 주세요.";
        taxButton.disabled = false;
        return;
      }
      await redraw();
      return;
    }
    // 주주 줄 더하기·빼기(저장은 「저장하고 다시 계산」에서).
    if (t.closest("[data-sh-add]")) {
      const formEl = t.closest("form")!;
      const tpl = formEl.querySelector<HTMLTemplateElement>("template[data-sh-template]")!;
      const rows = formEl.querySelector<HTMLElement>(".sh-rows")!;
      rows.dataset.dirty = "";
      rows.insertAdjacentHTML("beforeend", tpl.innerHTML.replaceAll(NEW_ROW, newShareholderIds(1)[0]!));
      return;
    }
    if (t.closest("[data-sh-del]")) { const r = t.closest("[data-sh-row]"), b = r?.closest<HTMLElement>(".sh-rows"); if (b) b.dataset.dirty = ""; r?.remove(); return; }
    if (t.closest("[data-law-all]")) { await runWatch(); return; }
    // 회계·세법 나란히 항목 줄: 누르면 아래에 풀이·근거 줄을 연다.
    const tb = t.closest<HTMLButtonElement>("button.tb-open");
    if (tb) {
      const more = tb.closest("table")?.querySelector<HTMLElement>(`tr.tb-more[data-tb="${tb.dataset.tb}"]`);
      if (more) { more.hidden = !more.hidden; tb.setAttribute("aria-expanded", String(!more.hidden)); }
      return;
    }
    // 배당 설명 한 장: 결재 보고서 양식 A4 한 장만 인쇄한다(화면은 그대로).
    if (t.closest("[data-div-print]") && model) { printSheet(dividendSheet(model)); return; }
    // 내년 예산 확정: 지금 화면의 예산을 그 해 것으로 저장한다(다시 누르면 바뀜).
    if (t.closest("[data-budget-confirm]") && model) {
      try {
        const plan = model.plan;
        await updateStored(backend, BUDGET_KEY, readBudgetStore, (all) => ({ ...all, [String(plan.year)]: confirmBudget(plan, today) })); // 못 읽으면 덮어쓰지 않고 아래 catch 로
        await redraw();
      } catch { const s = el.querySelector<HTMLElement>("[data-budget-msg]"); if (s) s.textContent = "이 브라우저에 저장하지 못했습니다."; }
      return;
    }
    const step = t.closest<HTMLElement>("tr[data-step]")?.dataset.step as Part | undefined;
    if (step) {
      // 펴진 단계를 다시 누르면 접는다. 다른 단계는 주소로 바꾼다(마지막 본 곳 기억·뒤로 가기는 hashchange 한 길).
      if (step === part) pick(null);
      else if (location.hash === `#closing/${step}`) pick(step);
      else location.hash = `#closing/${step}`;
      return;
    }
    const ok = t.closest<HTMLButtonElement>("button.law-ok");
    if (ok) {
      ok.disabled = true;
      try { await confirmArticle(backend, JSON.parse(ok.dataset.article!)); ok.replaceWith(" · 새 글을 기준으로 둠"); }
      catch { ok.disabled = false; }
      return;
    }
    const btn = t.closest<HTMLButtonElement>("button.law");
    if (!btn) return;
    const state = btn.nextElementSibling as HTMLElement | null;
    btn.disabled = true;
    if (state) state.textContent = " 받는 중…";
    try {
      const r = await fetchArticle({ law: btn.dataset.law!, jo: Number(btn.dataset.jo), sub: Number(btn.dataset.sub) }, { ask });
      const rec = await recordArticle(backend, r);
      if (state) {
        state.textContent = ` ${rec.text}`;
        if (rec.changed && r.ok) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "law-ok"; b.textContent = "세무사와 확인함";
          b.dataset.article = JSON.stringify({ law: r.law, jo: r.jo, sub: r.sub, hash: r.hash, effective: r.effective });
          state.append(" ", b);
        }
      }
    } catch {
      if (state) state.textContent = " 조문 기록을 이 브라우저에 저장하지 못했습니다.";
    } finally { btn.disabled = false; }
  });
  /** 그린 뒤 결산 모델(없으면 null)을 돌려준다 — 현황 화면 요약 숫자에 씀. */
  return { taxes: () => taxesM, toPlace, show: async (c: Captures, day = todaySeoul()) => {
    captures = c; today = day; await draw();
    // 스스로 확인: 1월·7월 첫 열기, 또는 결산 해 값이 「확인 필요」인데 그 해로 전부 받은 적이 없을 때(하루 한 번까지).
    if (model) {
      const watch = ((await readNoted(backend, WATCH, "조문 기록")) ?? undefined) as WatchStore | undefined;
      const due = (year: number) => watchDue(watch, today, year, RULE_KEYS.some((k) => rule(k, year).status === "확인 필요"), creditLawMissing(year) || tablesUnchecked(watch, year));
      if (!autoTried && [model.st.year, ...model.years.filter((y) => y >= model!.st.year - 1)].some(due)) { autoTried = true; void runWatch(); }
    }
    return model;
  },
  /** 표에서 확인할 줄 수(제목의 「확인할 것 N가지」와 같은 셈). 메뉴 옆 표시가 읽는다. */
  needs: () => Number(el.querySelector<HTMLElement>(".closing[data-needs]")?.dataset.needs ?? 0),
  /** 다른 화면에서 정한 값(최소 보유현금·팀 목표·차입금 만기)이 바뀐 뒤: 저장하지 않은 칸의 글을 지키며 다시 계산한다(onModel 은 부르지 않음). */
  async refresh() { if (model || Object.keys(captures).length) await draw(); return model; },
  /** 자금 전망(가장 낮은 잔액, 오늘 잔액·곧 나갈 금액)이 바뀌었으면 다시 그린다(세금 숫자는 그대로라 onModel 은 부르지 않는다). */
  async setForecast(f: ClosingExt["forecast"]) {
    if (JSON.stringify(f ?? null) === JSON.stringify(forecast ?? null)) return;
    forecast = f ?? null;
    if (!model) return;
    // 결산 화면이 안 보이면 지금 다시 계산하지 않고, 결산 화면을 열 때 한 번 그린다(2026-12-04 느림 고침: 열 때마다 결산 전체를 두 번 계산했음).
    if (shown()) await draw(); else forecastStale = true;
  } };
}

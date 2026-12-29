// 「직접 정한 값 되돌리기」: 고른 지난 기록의 값과 지금 값을 칸마다 견주고, 고른 칸만 그때 값으로 바꾼다(문제 분석 3-4, 2026-12-29).
// 예전에는 빈 칸만 채워, 잘못 고친 값은 되돌리지 못했다. 합치는 규칙은 saved.ts mergeInto 하나를 그대로 쓴다(고른 칸을 비운 뒤 채운다).
import { changeStored, type Backend } from "../localstore";
import { EDITS_KEY, readEdits, type Edit } from "../report/edits";
import { legacyPayIndex, legacyPayNo, migratePayFixes } from "../calc/payreq";
import { migratePayoutAdds, readPayoutChecks } from "../payouts/checks";
import type { RawRow } from "../calc/journal";
import { readBudgetStore, type ConfirmedBudget } from "../closing/teambudget";
import { ruleLabel, RULE_KEYS, showRule, type Confirmed, type RuleKey } from "../closing/rules";
import { SAVED_AT_KEY, changedPaths, readSavedAt } from "./savedAt";
import { FIXES_KEY, FIX_KINDS, FIX_NAMES, readFixes } from "../calc/fixes";
import { NOTE_SPECS, type NoteField, type NoteKind } from "../calc/watch";
import { extraName, orderNames } from "../report/extras";
import { fixTarget, fixValue, type FixLook, type OneFix } from "../calc/fixtext";
import { LOAN_STATE_LABEL, type LoanState } from "../calc/loans";
import { cnt, pctPtT, wonT } from "../calc/money";
import { toIso } from "../calc/util";
import { valuesDiff, type ValueItem } from "../closing/values";
import { yearPlaced, type ClosingAnswers } from "../closing/build";
import { mergeLogs, readLogs, TRANSFER_KEY } from "../transfer/history";
import { cellMode, emptyValue, flatCells, keepCells } from "../../../server/value-sync.mjs";
import { isObj } from "../../../server/worklog.mjs";
import { MERGE_KEYS, mergeInto, type MergeResult, type SavedValues } from "./saved";
import { SETTINGS_KEYS, type SettingKey } from "./settings";

export interface CompareRow {
  /** 칸 주소(f:종류/열쇠, s:설정/칸, e:고친 값, 묶음은 *종류). */
  path: string;
  kind: string; name: string; now: string; then: string;
  /** 지금 비어 있음(본인이 지운 칸은 아님): 미리 골라 둔다. */
  blank: boolean;
  /** 옮길 수 없는 옛 값이라 고를 수 없음. */
  stuck?: true;
  /** 견줄 때의 지금 값(바꾸기 직전에 다시 견준다). 묶음은 없다: 지금 값을 바꾸지 않는다. */
  was?: string;
}
export interface CompareLook {
  fix: FixLook;
  /** 대표 보고 고친 값 → [이름, 지금 값, 그때 값]. */
  edit: (now: Edit | undefined, then: Edit) => [string, string, string];
  team: (id: string) => string | undefined;
  closing: () => ValueItem[];
  /** 비용표 세목 코드·감면 공제 후보 id 의 이름. 지금 자료에 없으면 undefined. */
  account?: (code: string) => string | undefined;
  credit?: (id: string) => string | undefined;
}

// 하나씩 고를 일이 없는 기록: 지금 없는 것만 채운다. 이름은 화면 말로, 나머지 설정은 칸마다 고른다.
const RECORDS: Partial<Record<SettingKey, string>> = {
  "closing-articles": "세법 조문 글(바뀌었는지 견주는 기준)", "closing-lawwatch": "세법 조문 확인 기록", "closing-estlog": "매월 남긴 법인세 연말 추정", reportArchive: "대표 보고 제출본", payoutChecks: "금요일 출금 체크", transferSplits: "지급 나누기",
};
/** 시스템이 날마다·보고마다 스스로 남기는 기록: 본인이 고친 값이 아니라 여기서 견주지 않는다(화면에 그렇게 적는다). */
const LOGS = new Set<SettingKey>(["reportHistory", "forecastLog"]);
const SHORT: Partial<Record<SettingKey, string>> = {
  loanDue: "차입금 만기일", loanDueState: "차입금 연장 여부", manualOut: "직접 입력한 예정 출금", "closing-answers": "결산 답", "closing-rules": "세법 기준 값", "closing-budget": "확정한 연간 예산",
  reportExtras: "대표 보고서에 넣을 항목", watchNotes: "경영 살핌에 직접 넣은 값",
};
const HIDE = new Set(["id", "at", "by", "sig", "from", "to", "src", "who", "effective"]);

const key = (v: unknown) => JSON.stringify(v) ?? "";
/** 고친 때만 다른 것은 같은 값이다. */
const bare = (v: unknown) => (isObj(v) ? key({ ...v, at: undefined, sig: undefined }) : key(v));

/** 값 하나를 읽히는 글로. */
function text(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v === "boolean") return v ? "예" : "아니오";
  if (typeof v === "number") return cnt(v, Number.isInteger(v) ? 0 : 2);
  if (Array.isArray(v)) return v.length ? `${cnt(v.length)}가지` : "";
  if (!isObj(v)) return /^\d{8}$/.test(String(v)) && String(v).startsWith("20") ? toIso(String(v)) : String(v);
  if ("value" in v) return text(v.value);
  return Object.entries(v).filter(([k, x]) => !HIDE.has(k) && !isObj(x) && !Array.isArray(x)).map(([k, x]) => (k === "amount" && typeof x === "number" ? wonT(x) : text(x))).filter(Boolean).join(" · ") || "적은 값 있음";
}
/** 글·숫자 한 칸을 보일 때: 비었으면 빈 글, 모양이 다른 옛 값은 내부 표기 대신 이 말로. */
const one = (v: unknown, f: (v: string | number) => string) => (emptyValue(v) || v === "" ? "" : typeof v === "string" || typeof v === "number" ? f(v) : "지금은 안 쓰는 모양의 값");

const NOTE_TEXT: Partial<Record<NoteField["type"], (v: string) => string>> = { month: (v) => `${v.slice(0, 4)}-${v.slice(4)}`, date: toIso };
const RULES = new Set<string>(RULE_KEYS);
function ruleText(id: string, v: unknown, other: unknown): string {
  if (!isObj(v)) return text(v);
  const c = v as unknown as Confirmed, o = other as Confirmed | undefined, show = (x: Confirmed) => (RULES.has(id) ? showRule(id as RuleKey, x.value) : "확인함");
  return o && isObj(o) && show(o) === show(c) ? `${show(c)} · 근거가 다름(${c.src})` : show(c);
}
const budgetText = (y: string, v: unknown) => {
  const c: ConfirmedBudget | undefined = readBudgetStore({ [y]: v })[y], sum = (f: (m: ConfirmedBudget["months"][number]) => number) => wonT(c!.months.reduce((a, m) => a + f(m), 0));
  return c ? `${toIso(c.at)} 확정 · 매출 ${sum((m) => m.revenue)} · 영업이익 ${sum((m) => m.profit)}` : "";
};

function settingRow(k: SettingKey, path: string, now: unknown, then: unknown, look: CompareLook): Pick<CompareRow, "name" | "now" | "then"> {
  const seg = path.split("/"), plain = { now: text(now), then: text(then) };
  if (k === "minCash") return { name: "", now: one(now, (v) => wonT(+v)), then: one(then, (v) => wonT(+v)) };
  if (k === "teamTargets") {
    const [year, id = ""] = seg, rate = id.endsWith(":rate"), team = look.team(id.replace(/:rate$/, "")) ?? "지금 없는 팀", show = (v: unknown) => one(v, (x) => (rate ? pctPtT(+x, 1) : wonT(+x)));
    return { name: `${year}년 · ${team}${rate ? " 목표 수익률" : ""}`, now: show(now), then: show(then) };
  }
  if (k === "loanDue" || k === "loanDueState") {
    const show = (v: unknown) => one(v, (x) => (k === "loanDue" ? toIso(String(x)) : LOAN_STATE_LABEL[x as LoanState] ?? String(x)));
    return { name: path && (look.fix.trade(path) ?? `거래처 ${path}`), now: show(now), then: show(then) };
  }
  if (k === "closing-answers") {
    const year = seg[0] === "byYear" ? seg[1] : undefined, id = seg.at(-1)!;
    const d = valuesDiff({ [id]: now } as ClosingAnswers, { [id]: then } as ClosingAnswers, look.closing())[0];
    return { name: `${year ? `${year}년 · ` : ""}${d?.name ?? "그 밖의 값"}`, now: emptyValue(now) ? "" : d?.now ?? plain.now, then: d?.next ?? plain.then };
  }
  if (k === "closing-rules" && seg.length > 1) {
    const id = seg.slice(1).join("/"), name = RULES.has(id) ? ruleLabel(id as RuleKey) : look.credit?.(id.replace(/^credit:/, "")) ?? "감면·공제 확인";
    return { name: `${seg[0]}년 · ${name}`, now: ruleText(id, now, then), then: ruleText(id, then, now) };
  }
  if (k === "closing-budget") return { name: `${path}년`, now: budgetText(path, now), then: budgetText(path, then) };
  if (k === "reportExtras") return seg[0] === "order" ? { name: extraName(path), now: orderNames(now), then: orderNames(then) } : { name: seg[0] === "dates" ? "직접 넣은 기한" : extraName(path), ...plain };
  if (k === "watchNotes") {
    const spec = NOTE_SPECS[seg[0] as NoteKind], fields: readonly NoteField[] = spec?.fields ?? [];
    const show = (v: unknown) => (isObj(v) ? fields.map((f) => one(v[f.key], (x) => (f.type === "select" ? look.account?.(String(x)) ?? `계정 ${x}` : typeof x === "number" ? (f.key === "amount" ? wonT(x) : cnt(x, 1)) : NOTE_TEXT[f.type]?.(x) ?? x))).filter(Boolean).join(" · ") : text(v));
    return { name: spec?.name ?? "", now: show(now), then: show(then) };
  }
  return { name: "", ...plain };
}

const cellsOf = (k: string, now: unknown, then: unknown): { now: Record<string, unknown>; then: Record<string, unknown> } =>
  (cellMode(k, now, then) ? { now: flatCells(k, now), then: flatCells(k, then) } : { now: { "": now }, then: { "": then } });

/** 결산 답은 옛 모양(해를 나누기 전)도 해별 칸으로 옮겨 같은 칸끼리 견준다. */
const ANS = "closing-answers" satisfies SettingKey;
const placed = (v: unknown) => (isObj(v) ? yearPlaced(v as ClosingAnswers) : v);
const placedNow = (old: ReadonlyMap<string, unknown>) => new Map(old).set(ANS, placed(old.get(ANS)));
const placedThen = (v: SavedValues): SavedValues => ({ ...v, settings: { ...v.settings, [ANS]: placed(v.settings[ANS]) } });

/** 2026-12-17 전 기록은 지급 요청을 목록 번호로 적어 두었다. 지금 값과 같은 고유번호로 옮긴다(옮기는 규칙은 calc/payreq.ts 한 벌). */
export function joinPayKeys(v: SavedValues, payRows: RawRow[]): SavedValues {
  const checks = v.settings.payoutChecks;
  return { ...v, checkFixes: { ...migratePayFixes(readFixes(v.checkFixes), payRows).fixes }, settings: checks === undefined ? v.settings : { ...v.settings, payoutChecks: migratePayoutAdds(readPayoutChecks(checks), legacyPayIndex(payRows)) } };
}

function rowsOf(old: ReadonlyMap<string, unknown>, v: SavedValues, look: CompareLook | null): CompareRow[] {
  const out: CompareRow[] = [], times = readSavedAt(old.get(SAVED_AT_KEY)), gone = (path: string) => !!times[path]?.del;
  const add = (path: string, now: unknown, then: unknown, name: () => Pick<CompareRow, "kind" | "name" | "now" | "then">, stuck = false) => {
    if (emptyValue(then) || bare(now) === bare(then)) return;
    out.push({ path, ...(look ? name() : { kind: "", name: "", now: "", then: "" }), blank: !stuck && emptyValue(now) && !gone(path), was: key(now), ...(stuck ? { stuck: true as const } : {}) });
  };
  const record = (path: string, kind: string, n: number, removed = false) => { if (n) out.push({ path, kind, name: "", now: "", then: `그때만 있던 ${cnt(n)}건`, blank: !removed }); };
  const nf = readFixes(old.get(FIXES_KEY)), tf = readFixes(v.checkFixes);
  for (const kind of FIX_KINDS) {
    if (kind === "seen" || kind === "closed") { const only = Object.keys(tf[kind]).filter((k) => !nf[kind][k]); record(`*f:${kind}`, FIX_NAMES[kind].name, only.length, only.some((k) => gone(`f:${kind}/${k}`))); continue; }
    for (const [k, x] of Object.entries(tf[kind])) { const now = nf[kind][k], no = legacyPayNo(kind, k); add(`f:${kind}/${k}`, now, x, () => ({ kind: FIX_NAMES[kind].name, name: no ? `예전 번호 ${no}` : fixTarget(kind, k, look!.fix), now: now ? fixValue(kind as OneFix, now as never, look!.fix) : "", then: fixValue(kind as OneFix, x as never, look!.fix) }), !!no); }
  }
  const auto = mergeInto(old, v, new Date(0).toISOString());
  const count = (x: unknown) => (Array.isArray(x) ? x.length : isObj(x) ? Object.keys(x).length : x === undefined || x === null ? 0 : 1);
  for (const k of Object.keys(SETTINGS_KEYS) as SettingKey[]) {
    if (LOGS.has(k)) continue;
    const now = old.get(k), then = v.settings[k];
    if (RECORDS[k]) {
      const next = auto.next.get(k);
      if (auto.next.has(k) && key(next) !== key(now)) record(`*s:${k}`, RECORDS[k]!, Math.max(1, count(next) - count(now)), changedPaths(k, now, next).some(([p]) => gone(p)));
      continue;
    }
    if (emptyValue(then)) continue;
    const c = cellsOf(k, emptyValue(now) ? undefined : now, then);
    for (const [p, x] of Object.entries(c.then)) { const was = Object.hasOwn(c.now, p) ? c.now[p] : undefined; add(p ? `s:${k}/${p}` : `s:${k}`, was, x, () => ({ kind: SHORT[k] ?? SETTINGS_KEYS[k], ...settingRow(k, p, was, x, look!) })); }
  }
  const ne = readEdits(old.get(EDITS_KEY)), te = readEdits(v.reportEdits);
  for (const [id, e] of Object.entries(te)) add(`e:${id}`, ne[id] && { v: ne[id].value }, { v: e.value }, () => { const [name, now, then] = look!.edit(ne[id], e); return { kind: "대표 보고 수정값", name, now, then }; });
  record("*t", "이체 파일 기록", mergeLogs(readLogs(old.get(TRANSFER_KEY)), readLogs(v.transferLog)).changed);
  return out;
}

const readAll = async (b: Backend) => { const m = new Map<string, unknown>(); for (const k of MERGE_KEYS) m.set(k, await b.get(k)); return m; };
/** 지난 기록에 있고 지금 값과 다른 칸들. 그 뒤에 새로 넣은 값은 넣지 않는다. */
export const compareSaved = async (b: Backend, v: SavedValues, look: CompareLook): Promise<CompareRow[]> => rowsOf(placedNow(await readAll(b)), placedThen(v), look);

const pickMap = (o: Record<string, unknown>, want: (k: string) => boolean) => Object.fromEntries(Object.entries(o).filter(([k]) => want(k)));
/** 값 묶음에서 고른 칸만(keep) 또는 고른 칸만 빼고 남긴다. whole = 지금과 그때의 모양이 달라 통째로 고른 설정에서 이쪽 값을 남길지. */
function sift(o: { fixes: unknown; edits: unknown; setting: (k: SettingKey) => unknown }, want: (path: string) => boolean, whole: (k: SettingKey) => boolean | undefined) {
  const f = readFixes(o.fixes);
  return {
    checkFixes: Object.fromEntries(FIX_KINDS.map((k) => [k, pickMap(f[k], (x) => want(`f:${k}/${x}`))])),
    reportEdits: pickMap(readEdits(o.edits), (x) => want(`e:${x}`)),
    settings: Object.fromEntries((Object.keys(SETTINGS_KEYS) as SettingKey[]).flatMap((k) => {
      const v = o.setting(k);
      if (emptyValue(v)) return [];
      const all = whole(k);
      if (all !== undefined) return all ? [[k, v]] : [];
      if (RECORDS[k] || !cellMode(k, v, v)) return want(`s:${k}`) ? [[k, v]] : [];
      return [[k, keepCells(k, v, (p) => want(`s:${k}/${p}`))]];
    })),
  };
}

/** 고른 칸을 그때 값으로 바꾸고 now 를 고친 때로 적는다(시계가 빠른 PC가 더 나중 시각을 적어 둔 칸이면 그보다 1ms 뒤: 다시 올릴 때 지지 않게). 견준 뒤 그 칸이 바뀌었으면 아무것도 바꾸지 않고 "moved". */
export async function applyPicked(b: Backend, saved: SavedValues, rows: readonly CompareRow[], now = new Date()): Promise<MergeResult | "moved"> {
  rows = rows.filter((r) => !r.stuck);
  const want = new Set(rows.map((r) => r.path)), was = new Map(rows.map((r) => [r.path, r.was]));
  const wanted = (p: string) => want.has(p) || want.has(`*${p}`) || (/^f:(seen|closed)\//.test(p) && want.has(`*${p.slice(0, p.indexOf("/"))}`));
  const v = placedThen(saved);
  let out: MergeResult | "moved" = "moved";
  await changeStored(b, MERGE_KEYS, (stored) => {
    const old = placedNow(stored);
    const cur = new Map(rowsOf(old, v, null).map((r) => [r.path, r.was]));
    if (rows.some((r) => r.was !== undefined && cur.get(r.path) !== was.get(r.path))) return new Map();
    const base = new Map(old), rest = sift({ fixes: old.get(FIXES_KEY), edits: old.get(EDITS_KEY), setting: (k) => old.get(k) }, (p) => !want.has(p), (k) => (want.has(`s:${k}`) ? false : undefined));
    const mine = (p: string) => wanted(p) || [...want].some((w) => w.startsWith("*") ? p.startsWith(`${w.slice(1)}/`) || (w === "*s:payoutChecks" && p.startsWith("p:")) : w.startsWith(`${p}/`));
    const latest = Math.max(now.getTime(), ...Object.entries(readSavedAt(old.get(SAVED_AT_KEY))).filter(([p]) => mine(p)).map(([, t]) => Date.parse(t.at) + 1).filter(Number.isFinite));
    base.set(FIXES_KEY, rest.checkFixes); base.set(EDITS_KEY, rest.reportEdits);
    for (const k of Object.keys(SETTINGS_KEYS)) base.set(k, rest.settings[k]);
    const m = mergeInto(base, { ...v, ...sift({ fixes: v.checkFixes, edits: v.reportEdits, setting: (k) => v.settings[k] }, wanted, (k) => (want.has(`s:${k}`) ? true : undefined)), transferLog: want.has("*t") ? v.transferLog ?? [] : [] }, new Date(latest).toISOString());
    out = m.out;
    return m.next;
  });
  return out;
}

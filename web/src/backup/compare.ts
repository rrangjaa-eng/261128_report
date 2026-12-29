// 「직접 정한 값 되돌리기」: 고른 지난 기록의 값과 지금 값을 칸마다 견주고, 고른 칸만 그때 값으로 바꾼다(문제 분석 3-4, 2026-12-29).
// 예전에는 빈 칸만 채워, 잘못 고친 값은 되돌리지 못했다. 합치는 규칙은 saved.ts mergeInto 하나를 그대로 쓴다(고른 칸을 비운 뒤 채운다).
import { changeStored, type Backend } from "../localstore";
import { EDITS_KEY, readEdits, type Edit } from "../report/edits";
import { FIXES_KEY, FIX_KINDS, FIX_NAMES, readFixes } from "../calc/fixes";
import { NOTE_SPECS, type NoteKind } from "../calc/watch";
import { extraName } from "../report/extras";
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
  /** 지금 비어 있음: 미리 골라 둔다. */
  blank: boolean;
  /** 견줄 때의 지금 값(바꾸기 직전에 다시 견준다). 묶음은 없다: 지금 값을 바꾸지 않는다. */
  was?: string;
}
export interface CompareLook {
  fix: FixLook;
  /** 대표 보고 고친 값 → [이름, 지금 값, 그때 값]. */
  edit: (now: Edit | undefined, then: Edit) => [string, string, string];
  team: (id: string) => string | undefined;
  closing: () => ValueItem[];
}

// 하나씩 고를 일이 없는 기록: 지금 없는 것만 채운다. 이름은 화면 말로, 나머지 설정은 칸마다 고른다.
const RECORDS: Partial<Record<SettingKey, string>> = {
  "closing-articles": "세법 조문 확인", "closing-lawwatch": "세법 조문 확인", "closing-estlog": "매월 남긴 법인세 연말 추정", reportHistory: "대표 보고 비교 기록",
  forecastLog: "4주 예상 잔액 기록", reportArchive: "대표 보고 제출본", payoutChecks: "금요일 출금 체크", transferSplits: "지급 나누기",
};
const SHORT: Partial<Record<SettingKey, string>> = {
  loanDue: "차입금 만기일", loanDueState: "차입금 연장 여부", manualOut: "직접 입력한 예정 출금", "closing-answers": "결산 답", "closing-rules": "세법 기준 값",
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

function settingRow(k: SettingKey, path: string, now: unknown, then: unknown, look: CompareLook): Pick<CompareRow, "name" | "now" | "then"> {
  const seg = path.split("/"), plain = { now: text(now), then: text(then) };
  if (k === "minCash") return { name: "", now: wonT(now as number, ""), then: wonT(then as number, "") };
  if (k === "teamTargets") {
    const [year, id = ""] = seg, rate = id.endsWith(":rate"), team = look.team(id.replace(/:rate$/, "")) ?? "지금 없는 팀", show = (v: unknown) => (rate ? pctPtT(v as number, 1, "") : wonT(v as number, ""));
    return { name: `${year}년 · ${team}${rate ? " 목표 수익률" : ""}`, now: show(now), then: show(then) };
  }
  if (k === "loanDue" || k === "loanDueState") {
    const show = (v: unknown) => (emptyValue(v) ? "" : k === "loanDue" ? toIso(String(v)) : LOAN_STATE_LABEL[v as LoanState] ?? String(v));
    return { name: look.fix.trade(path) ?? `거래처 ${path}`, now: show(now), then: show(then) };
  }
  if (k === "closing-answers") {
    const year = seg[0] === "byYear" ? seg[1] : undefined, id = seg.at(-1)!;
    const d = valuesDiff({ [id]: now } as ClosingAnswers, { [id]: then } as ClosingAnswers, look.closing())[0];
    return { name: `${year ? `${year}년 · ` : ""}${d?.name ?? "그 밖의 값"}`, now: emptyValue(now) ? "" : d?.now ?? plain.now, then: d?.next ?? plain.then };
  }
  if (k === "closing-rules") return { name: seg.length > 1 ? `${seg[0]}년 · ${seg.slice(1).join("/")}` : path, ...plain };
  if (k === "reportExtras") return { name: extraName(path), ...plain };
  if (k === "watchNotes") return { name: NOTE_SPECS[seg[0] as NoteKind]?.name ?? "", ...plain };
  return { name: "", ...plain };
}

const cellsOf = (k: string, now: unknown, then: unknown): { now: Record<string, unknown>; then: Record<string, unknown> } =>
  (cellMode(k, now, then) ? { now: flatCells(k, now), then: flatCells(k, then) } : { now: { "": now }, then: { "": then } });

/** 결산 답은 옛 모양(해를 나누기 전)도 해별 칸으로 옮겨 같은 칸끼리 견준다. */
const ANS = "closing-answers" satisfies SettingKey;
const placed = (v: unknown) => (isObj(v) ? yearPlaced(v as ClosingAnswers) : v);
const placedNow = (old: ReadonlyMap<string, unknown>) => new Map(old).set(ANS, placed(old.get(ANS)));
const placedThen = (v: SavedValues): SavedValues => ({ ...v, settings: { ...v.settings, [ANS]: placed(v.settings[ANS]) } });

function rowsOf(old: ReadonlyMap<string, unknown>, v: SavedValues, look: CompareLook | null): CompareRow[] {
  const out: CompareRow[] = [];
  const add = (path: string, now: unknown, then: unknown, name: () => Pick<CompareRow, "kind" | "name" | "now" | "then">) => {
    if (emptyValue(then) || bare(now) === bare(then)) return;
    out.push({ path, ...(look ? name() : { kind: "", name: "", now: "", then: "" }), blank: emptyValue(now), was: key(now) });
  };
  const record = (path: string, kind: string, n: number) => { if (n) out.push({ path, kind, name: "", now: "", then: `그때만 있던 ${cnt(n)}건`, blank: true }); };
  const nf = readFixes(old.get(FIXES_KEY)), tf = readFixes(v.checkFixes);
  for (const kind of FIX_KINDS) {
    if (kind === "seen" || kind === "closed") { record(`*f:${kind}`, FIX_NAMES[kind].name, Object.keys(tf[kind]).filter((k) => !nf[kind][k]).length); continue; }
    for (const [k, x] of Object.entries(tf[kind])) { const now = nf[kind][k]; add(`f:${kind}/${k}`, now, x, () => ({ kind: FIX_NAMES[kind].name, name: fixTarget(kind, k, look!.fix), now: now ? fixValue(kind as OneFix, now as never, look!.fix) : "", then: fixValue(kind as OneFix, x as never, look!.fix) })); }
  }
  const auto = mergeInto(old, v, new Date(0).toISOString());
  const count = (x: unknown) => (Array.isArray(x) ? x.length : isObj(x) ? Object.keys(x).length : x === undefined || x === null ? 0 : 1);
  for (const k of Object.keys(SETTINGS_KEYS) as SettingKey[]) {
    const now = old.get(k), then = v.settings[k];
    if (RECORDS[k]) { if (auto.next.has(k) && key(auto.next.get(k)) !== key(now)) record(`*s:${k}`, RECORDS[k]!, Math.max(1, count(auto.next.get(k)) - count(now))); continue; }
    if (emptyValue(then)) continue;
    const c = cellsOf(k, emptyValue(now) ? undefined : now, then);
    for (const [p, x] of Object.entries(c.then)) { const was = Object.hasOwn(c.now, p) ? c.now[p] : undefined; add(p ? `s:${k}/${p}` : `s:${k}`, was, x, () => ({ kind: SHORT[k] ?? SETTINGS_KEYS[k], ...settingRow(k, p, was, x, look!) })); }
  }
  const ne = readEdits(old.get(EDITS_KEY)), te = readEdits(v.reportEdits);
  for (const [id, e] of Object.entries(te)) add(`e:${id}`, ne[id]?.value, e.value, () => { const [name, now, then] = look!.edit(ne[id], e); return { kind: "대표 보고 수정값", name, now, then }; });
  record("*t", "이체 파일 기록", mergeLogs(readLogs(old.get(TRANSFER_KEY)), readLogs(v.transferLog)).added);
  return out;
}

const readAll = async (b: Backend) => { const m = new Map<string, unknown>(); for (const k of MERGE_KEYS) m.set(k, await b.get(k)); return m; };
/** 지난 기록에 있고 지금 값과 다른 칸들. 그 뒤에 새로 넣은 값은 넣지 않는다. */
export const compareSaved = async (b: Backend, v: SavedValues, look: CompareLook): Promise<CompareRow[]> => rowsOf(placedNow(await readAll(b)), placedThen(v), look);

const pickMap = (o: Record<string, unknown>, want: (k: string) => boolean) => Object.fromEntries(Object.entries(o).filter(([k]) => want(k)));
/** 값 묶음에서 고른 칸만(keep) 또는 고른 칸만 빼고 남긴다. */
function sift(o: { fixes: unknown; edits: unknown; setting: (k: SettingKey) => unknown }, want: (path: string) => boolean) {
  const f = readFixes(o.fixes);
  return {
    checkFixes: Object.fromEntries(FIX_KINDS.map((k) => [k, pickMap(f[k], (x) => want(`f:${k}/${x}`))])),
    reportEdits: pickMap(readEdits(o.edits), (x) => want(`e:${x}`)),
    settings: Object.fromEntries((Object.keys(SETTINGS_KEYS) as SettingKey[]).flatMap((k) => {
      const v = o.setting(k);
      if (emptyValue(v)) return [];
      if (RECORDS[k] || !cellMode(k, v, v)) return want(`s:${k}`) ? [[k, v]] : [];
      return [[k, keepCells(k, v, (p) => want(`s:${k}/${p}`))]];
    })),
  };
}

/** 고른 칸을 그때 값으로 바꾸고 now 를 고친 때로 적는다. 견준 뒤 그 칸이 바뀌었으면 아무것도 바꾸지 않고 "moved". */
export async function applyPicked(b: Backend, saved: SavedValues, rows: readonly CompareRow[], now = new Date()): Promise<MergeResult | "moved"> {
  const want = new Set(rows.map((r) => r.path)), was = new Map(rows.map((r) => [r.path, r.was]));
  const wanted = (p: string) => want.has(p) || want.has(`*${p}`) || (/^f:(seen|closed)\//.test(p) && want.has(`*${p.slice(0, p.indexOf("/"))}`));
  const v = placedThen(saved);
  let out: MergeResult | "moved" = "moved";
  await changeStored(b, MERGE_KEYS, (stored) => {
    const old = placedNow(stored);
    const cur = new Map(rowsOf(old, v, null).map((r) => [r.path, r.was]));
    if (rows.some((r) => r.was !== undefined && cur.get(r.path) !== was.get(r.path))) return new Map();
    const base = new Map(old), rest = sift({ fixes: old.get(FIXES_KEY), edits: old.get(EDITS_KEY), setting: (k) => old.get(k) }, (p) => !want.has(p));
    base.set(FIXES_KEY, rest.checkFixes); base.set(EDITS_KEY, rest.reportEdits);
    for (const k of Object.keys(SETTINGS_KEYS)) base.set(k, rest.settings[k]);
    const m = mergeInto(base, { ...v, ...sift({ fixes: v.checkFixes, edits: v.reportEdits, setting: (k) => v.settings[k] }, wanted), transferLog: want.has("*t") ? v.transferLog ?? [] : [] }, now.toISOString());
    out = m.out;
    return m.next;
  });
  return out;
}

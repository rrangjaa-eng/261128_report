// 본인이 직접 정한 값(점검에서 직접 정한 것·설정·대표 보고 고친 값·이체 파일 기록)을 클라우드(본인 버킷)에서 되살린다.
// 2026-12-01 사용자 「거래처 연결 다 해놨었는데 초기화」: 브라우저 사이트 데이터를 지우자 이 값이 사라졌고,
// 사이트가 빈 값을 다시 올려 최신본도 비었다. 그래서
//  ① 사이트를 열 때 클라우드 최신본과 이 브라우저 값을 칸마다 견준다.
//     2026-12-02 사용자 결정: 다르면 칸마다 더 최근에 바꾼 쪽이 이긴다(savedAt.ts 의 시각). 지운 칸도 시각이 있어 되살아나지 않는다.
//     한쪽에 시각이 없으면(예전 자료) 예전 방식: 이 브라우저 값이 있으면 그대로, 없으면 클라우드 값으로 채운다.
//  ② 「엑셀 올리기·백업」에서 지난 기록 시점을 골라 같은 규칙으로 더한다.
import { changeStored, type Backend } from "../localstore";
import { keepSubmissions } from "../../../server/submissions.mjs";
import { FIXES_KEY, FIX_KINDS, FIX_NAMES, isFixKind, readFixes } from "../calc/fixes";
import { EDITS_KEY, readEdits } from "../report/edits";
import { TRANSFER_KEY, mergeLogs, readLog, readLogs, type LogEntry } from "../transfer/history";
import { SETTINGS_KEYS, type SettingKey } from "./settings";
import { SAVED_AT_KEY, cell, emptyValue, objectMode, readSavedAt, type SavedAt, type Stamp } from "./savedAt";
import { isObj } from "../../../server/worklog.mjs";
import { cnt } from "../calc/money";

export interface SavedValues { madeAt: string | null; checkFixes: Record<string, unknown>; settings: Record<string, unknown>; reportEdits: Record<string, unknown>; savedAt?: SavedAt; transferLog?: LogEntry[] }
export interface SavedPoint { name: string; madeAt: string | null; counts: { fixes: Record<string, number>; settings: string[]; edits: number } }
export interface MergeResult { fixes: number; settings: string[]; edits: number; transfers: number }

/** 어느 쪽 값을 쓸지. 시각이 둘 다 있으면 더 최근, 아니면 예전 방식(이 브라우저에 있으면 이 브라우저, 없으면 클라우드).
 *  단, 이 브라우저에서 지운 시각(지움 표시)이 있는데 클라우드 값에 시각이 없으면 지운 채로 둔다. */
export function pickSide(lv: unknown, ls: Stamp | undefined, cv: unknown, cs: Stamp | undefined): "local" | "cloud" {
  if (ls && cs) return cs.at > ls.at ? "cloud" : "local";
  if (ls) return "local";
  if (cs) return lv === undefined ? "cloud" : "local";
  return lv !== undefined ? "local" : cv !== undefined ? "cloud" : "local";
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 칸 묶음 하나를 합친다. 바꾼 칸 수를 돌려주고, times 에 이긴 쪽 시각을 옮겨 적는다. */
function mergeCells(local: Record<string, unknown>, cloud: Record<string, unknown>, prefix: string, lt: SavedAt, ct: SavedAt, times: SavedAt, restoreAt?: string): number {
  let n = 0;
  // 값이 양쪽 모두 비어도 새 기기가 삭제 시각을 기억해야 예전 값이 되살아나지 않는다.
  const deleted = restoreAt ? [] : Object.keys(ct).filter(p => ct[p].del && p.startsWith(prefix)).map(p => p.slice(prefix.length));
  for (const k of new Set([...Object.keys(local), ...Object.keys(cloud), ...deleted])) {
    const lv = cell(local, k), cv = cell(cloud, k), ls = lt[prefix + k], cs = ct[prefix + k];
    if (restoreAt) {   // 되살리기: 지금 값이 없거나 지운 칸만 옛 값으로 채우고 지금 시각을 찍는다
      if (lv === undefined && cv !== undefined) { local[k] = cv; times[prefix + k] = { at: restoreAt }; n++; }
      continue;
    }
    if (pickSide(lv, ls, cv, cs) === "cloud") {
      if (!same(lv, cv)) { if (cv === undefined) delete local[k]; else local[k] = cv; n++; }
      if (cs) times[prefix + k] = cs; else delete times[prefix + k];
    }
  }
  return n;
}

/** 클라우드 값을 이 브라우저 저장소에 합친다: 칸마다 더 최근 값(시각이 없으면 이 브라우저 값 우선). */
/** restore: 「직접 정한 값 되살리기」. 지금 값이 있는 칸은 건드리지 않고, 없거나 지운 칸만 옛 값으로 채워 지금 시각을 찍는다. */
export async function mergeSaved(b: Backend, v: SavedValues, opt: { restore?: boolean; now?: Date } = {}): Promise<MergeResult> {
  const ra = opt.restore ? (opt.now ?? new Date()).toISOString() : undefined;
  const keys = [SAVED_AT_KEY, FIXES_KEY, EDITS_KEY, TRANSFER_KEY, ...Object.keys(SETTINGS_KEYS)];
  const out: MergeResult = { fixes: 0, settings: [], edits: 0, transfers: 0 };
  // 비교 중 다른 탭이 추가한 지급·제출 기록을 덮지 않도록 읽기와 쓰기를 묶는다.
  await changeStored(b, keys, old => {
    const next = new Map<string, unknown>();
    const lt = readSavedAt(old.get(SAVED_AT_KEY)), ct = readSavedAt(v.savedAt);
    const fixesRaw = old.get(FIXES_KEY), editsRaw = old.get(EDITS_KEY);
    const logs = readLogs(old.get(TRANSFER_KEY));
    const times: SavedAt = { ...lt };

    // 점검에서 직접 정한 것: 종류마다 건별로
    const cur = readFixes(fixesRaw), add = readFixes(v.checkFixes);
    let fixN = 0;
    for (const k of FIX_KINDS) fixN += mergeCells(cur[k], add[k], `f:${k}/`, lt, ct, times, ra);
    if (fixN) next.set(FIXES_KEY, cur);
    out.fixes = fixN;

    // 설정: 열쇠마다. 객체인 설정은 안쪽 칸마다.
    for (const k of Object.keys(SETTINGS_KEYS) as SettingKey[]) {
      const lraw = old.get(k);
      const lv = emptyValue(lraw) ? undefined : lraw;
      const craw = Object.hasOwn(v.settings, k) ? v.settings[k] : undefined;
      const cv = emptyValue(craw) ? undefined : craw;
      let changed = false;
      const prefix = `s:${k}/`;
      if (objectMode(lv, cv) || (lv === undefined && cv === undefined && Object.keys(ct).some(p => p.startsWith(prefix) && ct[p].del))) {
        const obj = structuredClone((isObj(lv) ? lv : {}) as Record<string, unknown>);
        if (mergeCells(obj, isObj(cv) ? cv : {}, `s:${k}/`, lt, ct, times, ra)) { next.set(k, obj); changed = true; }
      } else if (ra) {
        if (lv === undefined && cv !== undefined) { next.set(k, cv); times[`s:${k}`] = { at: ra }; changed = true; }
      } else if (pickSide(lv, lt[`s:${k}`], cv, ct[`s:${k}`]) === "cloud") {
        const cs = ct[`s:${k}`];
        if (!same(lv, cv)) { next.set(k, cv ?? null); changed = true; }
        if (cs) times[`s:${k}`] = cs; else delete times[`s:${k}`];
      }
      if (changed) out.settings.push(SETTINGS_KEYS[k]);
    }

    // 대표 보고 고친 값: 칸마다
    const ce = readEdits(editsRaw) as Record<string, unknown>, ae = readEdits(v.reportEdits) as Record<string, unknown>;
    out.edits = mergeCells(ce, ae, "e:", lt, ct, times, ra);
    if (out.edits) next.set(EDITS_KEY, ce);

    // 이체 파일 기록: 한 번 만들면 바뀌지 않으므로 합집합
    const { merged, added } = mergeLogs(logs, readLogs(v.transferLog));
    if (added) { next.set(TRANSFER_KEY, merged); out.transfers = added; }

    if (!same(times, lt)) next.set(SAVED_AT_KEY, times);

    // 같은 화면에서 다른 기간을 각각 확정한 경우에도 두 기기의 제출본을 보존한다.
    if (!ra) {
      const fields = ["reportArchive", "reportHistory"] as const;
      const local = Object.fromEntries(fields.map(k => [k, old.get(k)]));
      const base = Object.fromEntries(fields.map(k => [k, next.has(k) ? next.get(k) : old.get(k)]));
      const joined = keepSubmissions(keepSubmissions(base, local), v.settings);
      for (const k of fields) {
        if (!same(joined[k], local[k])) {
          next.set(k, joined[k]);
          if (!out.settings.includes(SETTINGS_KEYS[k])) out.settings.push(SETTINGS_KEYS[k]);
        } else {
          next.delete(k);
          out.settings = out.settings.filter(label => label !== SETTINGS_KEYS[k]);
        }
      }
    }
    return next;
  });
  return out;
}

export const mergedAny = (r: MergeResult) => r.fixes + r.settings.length + r.edits + r.transfers > 0;

/** 클라우드에 함께 올릴 것: 칸마다 바뀐 시각과 이체 파일 기록. */
export async function localExtras(b: Backend): Promise<{ savedAt: SavedAt; transferLog: LogEntry[] }> {
  // 못 읽으면 멈춘다(빈 기록으로 올리지 않는다).
  return { savedAt: readSavedAt(await b.get(SAVED_AT_KEY)), transferLog: await readLog(b) };
}

/** 서버에서 값 받기(name 없으면 최신본). ok = 받음, none = 올려 둔 것 없음(404)·저장 칸 없는 서버(503), failed = 읽기 실패.
 *  없음과 실패를 가른다: 실패를 「없음」으로 보고 올리면 빈 값이 최신본을 덮는다(코덱스 검토 화면 틀 H05). */
export type SavedState = { kind: "ok"; v: SavedValues } | { kind: "none" } | { kind: "failed"; error: string };
export async function fetchSavedState(name = "", fetchFn: typeof fetch = fetch): Promise<SavedState> {
  try {
    const r = await fetchFn(`/api/saved-values${name ? `?name=${encodeURIComponent(name)}` : ""}`, { headers: { accept: "application/json" } });
    if (r.status === 404 || r.status === 503) return { kind: "none" };
    if (!r.ok) return { kind: "failed", error: `읽기 실패(${r.status})` };
    const j = await r.json();
    return { kind: "ok", v: { madeAt: typeof j.madeAt === "string" ? j.madeAt : null, checkFixes: isObj(j.checkFixes) ? j.checkFixes : {}, settings: isObj(j.settings) ? j.settings : {}, reportEdits: isObj(j.reportEdits) ? j.reportEdits : {}, savedAt: readSavedAt(j.savedAt), transferLog: readLogs(j.transferLog) } };
  } catch (e) { return { kind: "failed", error: String((e as Error)?.message ?? e) }; }
}
/** 받았으면 값, 아니면 null(옛 시점 되살리기용). */
export async function fetchSaved(name = "", fetchFn: typeof fetch = fetch): Promise<SavedValues | null> {
  const s = await fetchSavedState(name, fetchFn);
  return s.kind === "ok" ? s.v : null;
}

/** 클라우드 최신본을 이 브라우저에 더한 뒤에만 다시 올린다. 시작 때 못 받았으면 올리기 전에 다시 받아 본다.
 *  ready() 가 false 면 올리지 않는다(빈 설정이 최신본이 되지 않게). */
export function makeCloudBase(get: () => Promise<SavedState>, apply: (v: SavedValues) => Promise<unknown>): { ready(): Promise<boolean> } {
  let done = false;
  let running: Promise<boolean> | null = null;   // 동시에 물으면 같은 받기를 함께 기다린다(두 번 받아 두 번 더하지 않게)
  const once = async () => {
    const s = await get().catch((e): SavedState => ({ kind: "failed", error: String(e) }));
    if (s.kind === "failed") return false;
    if (s.kind === "ok") { try { await apply(s.v); } catch { return false; } }
    done = true;
    return true;
  };
  return {
    ready() {
      if (done) return Promise.resolve(true);
      running ??= once().finally(() => { running = null; });
      return running;
    },
  };
}

/** 값이 바뀐 시점 목록. 서버가 못 읽은 기록이 있으면 warn 으로 함께 준다. 실패면 오류 글. */
export async function fetchPoints(fetchFn: typeof fetch = fetch): Promise<{ points: SavedPoint[]; warn?: string } | string> {
  try {
    const r = await fetchFn("/api/saved-points", { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return String(j.error ?? r.status);
    return { points: Array.isArray(j.points) ? j.points : [], ...(j.warn ? { warn: String(j.warn) } : {}) };
  } catch (e) { return String((e as Error).message ?? e); }
}

/** 목록 한 줄 설명: 「거래처 잇기 93 · 확인함 7 · 결산 질문 답」 */
export function describePoint(p: SavedPoint): string {
  const f = Object.entries(p.counts.fixes).filter(([, n]) => n > 0).map(([k, n]) => `${isFixKind(k) ? FIX_NAMES[k].name : k} ${cnt(n)}건`);
  const s = p.counts.settings.map((k) => SETTINGS_KEYS[k as SettingKey] ?? k);
  return [...f, ...s, ...(p.counts.edits ? [`대표 보고 수정값 ${p.counts.edits}항목`] : [])].join(" · ") || "직접 정한 값 없음";
}

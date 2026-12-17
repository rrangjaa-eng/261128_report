// 값마다 「언제 바뀌었나」를 따로 적어 둔다(사용자 2026-12-02 결정: 클라우드 값과 이 브라우저 값이 다르면 칸마다 더 최근 값).
// 값 자체는 그대로 두고, 바뀐 칸의 시각만 savedAt 에 모은다. 지운 칸은 「지움 표시」(del)와 시각을 남겨 되살아나지 않게 한다.
// 열쇠 모양(칸 주소):
//   s:<설정 열쇠>            통째로 한 값인 설정(최소 보유현금 등)
//   s:<설정 열쇠>/<안쪽 칸>   객체인 설정(결산 답 등)의 안쪽 칸 하나
//   f:<종류>/<열쇠>          점검에서 직접 정한 것 한 건
//   e:<고친 값 id>           대표 보고 고친 값 한 칸
import type { Backend } from "../localstore";
import { failed } from "../failNote";
import { FIXES_KEY, FIX_KINDS } from "../calc/fixes";
import { EDITS_KEY } from "../report/edits";
import { SETTINGS_KEYS, type SettingKey } from "./settings";

export const SAVED_AT_KEY = "savedAt";
export interface Stamp { at: string; del?: true }
export type SavedAt = Record<string, Stamp>;

const DAY = 86_400_000;
const KEEP_DELETED_DAYS = 400;   // 이보다 오래된 지움 표시는 버린다(다른 기기가 그때까지는 다 따라왔다고 본다)

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 저장소·클라우드에서 읽은 값을 모양 맞는 것만 남긴다. */
export function readSavedAt(v: unknown): SavedAt {
  const out: SavedAt = {};
  if (!isObj(v)) return out;
  for (const [p, s] of Object.entries(v)) if (isObj(s) && typeof s.at === "string" && s.at) out[p] = s.del === true ? { at: s.at, del: true } : { at: s.at };
  return out;
}

export const isSettingKey = (k: string): k is SettingKey => Object.hasOwn(SETTINGS_KEYS, k);

/** 설정 값이 「없음」인지(없거나 빈 객체·빈 목록). readSettings 와 같은 뜻. */
export const emptyValue = (v: unknown) => v === undefined || v === null || (isObj(v) && !Object.keys(v).length) || (Array.isArray(v) && !v.length);

/** 이 설정을 안쪽 칸마다 따로 볼지: 양쪽이 객체(또는 한쪽은 없음)이고 하나라도 객체일 때. */
export function objectMode(a: unknown, b: unknown): boolean {
  const ok = (x: unknown) => x === undefined || x === null || isObj(x);
  return (isObj(a) || isObj(b)) && ok(a) && ok(b);
}

/** 한 칸 값 → 없으면 undefined. */
export const cell = (o: Record<string, unknown> | undefined, k: string) => (o && Object.hasOwn(o, k) && o[k] !== undefined && o[k] !== null ? o[k] : undefined);

/** 바뀐 칸 목록: [칸 주소, 지웠는지]. 저장소에 쓰기 직전 값(old)과 새 값(nw)을 견준다. */
export function changedPaths(key: string, old: unknown, nw: unknown): [string, boolean][] {
  const out: [string, boolean][] = [];
  const kindMap = (v: unknown, kind: string) => (isObj(v) && isObj(v[kind]) ? (v[kind] as Record<string, unknown>) : undefined);
  const each = (prefix: string, a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined) => {
    for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
      const x = cell(a, k), y = cell(b, k);
      if (!same(x, y)) out.push([`${prefix}${k}`, y === undefined]);
    }
  };
  if (key === FIXES_KEY) for (const kind of FIX_KINDS) each(`f:${kind}/`, kindMap(old, kind), kindMap(nw, kind));
  else if (key === EDITS_KEY) each("e:", isObj(old) ? old : undefined, isObj(nw) ? nw : undefined);
  else if (isSettingKey(key)) {
    if (objectMode(old, nw)) each(`s:${key}/`, isObj(old) ? old : undefined, isObj(nw) ? nw : undefined);
    else if (!(emptyValue(old) && emptyValue(nw)) && !same(old, nw)) out.push([`s:${key}`, emptyValue(nw)]);
  }
  return out;
}

export const isTracked = (key: string) => key === FIXES_KEY || key === EDITS_KEY || isSettingKey(key);

/** 저장소 감싸기: 직접 정한 값이 바뀌면 바뀐 칸마다 지금 시각을 savedAt 에 적는다. 읽기는 그대로. */
export function trackedBackend(inner: Backend, now: () => Date = () => new Date()): Backend {
  let chain: Promise<unknown> = Promise.resolve();
  const doSet = async (key: string, value: unknown) => {
    if (!isTracked(key)) return inner.set(key, value);
    // 옛 값·시각 목록을 먼저 읽는다. 못 읽으면 저장하지 않고 실패로 알린다 — 값만 저장하고 시각을 못 찍으면 나중에 클라우드 합치기에서
    // 더 늦은 클라우드 값이 방금 고친 값을 덮는다(사후 검토 2026-12-17). 빈 것으로 보면 모든 칸을 지금 고친 것으로 적거나 시각 목록을 덮는다.
    let old: unknown, m: ReturnType<typeof readSavedAt>;
    try { old = await inner.get(key); m = readSavedAt(await inner.get(SAVED_AT_KEY)); }
    catch (e) { const err = new Error(`저장하지 못했습니다(저장된 옛 값이나 고친 시각을 읽지 못함: ${(e as Error).message})`); failed("저장하지 못했습니다")(err); throw err; }
    await inner.set(key, value);
    const ch = changedPaths(key, old, value);
    if (!ch.length) return;
    try {
      const t = now(), at = t.toISOString(), cut = new Date(t.getTime() - KEEP_DELETED_DAYS * DAY).toISOString();
      for (const [p, del] of ch) m[p] = del ? { at, del: true } : { at };
      for (const [p, s] of Object.entries(m)) if (s.del && s.at < cut) delete m[p];
      await inner.set(SAVED_AT_KEY, m);
    } catch (e) { failed("고친 시각을 적지 못했습니다")(e); }   // 값은 이미 저장됨(쓰기 실패 — 읽기는 위에서 확인함)
  };
  return {
    get: (k) => inner.get(k),
    // 잇달아 저장해도 순서대로(시각 목록을 읽고 쓰는 것이 겹치지 않게)
    set: (k, v) => { const run = chain.then(() => doSet(k, v)); chain = run.catch(() => {}); return run; },
  };
}

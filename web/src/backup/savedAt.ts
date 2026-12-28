// 값마다 「언제 바뀌었나」를 따로 적어 둔다(사용자 2026-12-02 결정: 클라우드 값과 이 브라우저 값이 다르면 칸마다 더 최근 값).
// 값 자체는 그대로 두고, 바뀐 칸의 시각만 savedAt 에 모은다. 지운 칸은 「지움 표시」(del)와 시각을 남겨 되살아나지 않게 한다.
// 열쇠 모양(칸 주소):
//   s:<설정 열쇠>            통째로 한 값인 설정(최소 보유현금 등)
//   s:<설정 열쇠>/<안쪽 칸>   객체인 설정(결산 답 등)의 안쪽 칸 하나(해·지급일로 다시 나뉘면 그 안의 칸까지: byYear/2026/hcYouth)
//   f:<종류>/<열쇠>          점검에서 직접 정한 것 한 건
//   e:<고친 값 id>           대표 보고 고친 값 한 칸
import { changeStored, type Backend, type Atomic } from "../localstore";
import { failed } from "../failNote";
import { FIXES_KEY, FIX_KINDS } from "../calc/fixes";
import { EDITS_KEY } from "../report/edits";
import { TRANSFER_KEY } from "../transfer/history";
import { SETTINGS_KEYS, type SettingKey } from "./settings";
import { flatCells, payoutMembers } from "../../../server/value-sync.mjs";
import { isObj } from "../../../server/worklog.mjs";

export const SAVED_AT_KEY = "savedAt";
export interface Stamp { at: string; del?: true }
export type SavedAt = Record<string, Stamp>;

const DAY = 86_400_000;
const KEEP_DELETED_DAYS = 400;   // 이보다 오래된 지움 표시는 버린다(다른 기기가 그때까지는 다 따라왔다고 본다)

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
    if (key === "payoutChecks") each("p:", payoutMembers(old), payoutMembers(nw));
    if (objectMode(old, nw)) each(`s:${key}/`, flatCells(key, old), flatCells(key, nw));
    else if (!(emptyValue(old) && emptyValue(nw)) && !same(old, nw)) out.push([`s:${key}`, emptyValue(nw)]);
  }
  return out;
}

/** 시각을 적는 저장소 열쇠 모두. */
export const TRACKED_KEYS = [FIXES_KEY, EDITS_KEY, ...Object.keys(SETTINGS_KEYS)];
export const isTracked = (key: string) => TRACKED_KEYS.includes(key);

/** 칸 주소가 든 저장소 열쇠. */
const keyOf = (path: string) => path.startsWith("f:") ? FIXES_KEY : path.startsWith("e:") ? EDITS_KEY : path.startsWith("p:") ? "payoutChecks" : path.slice(2).split("/")[0]!;
const cellsOf = (read: (key: string) => unknown) => new Set(TRACKED_KEYS.flatMap(k => changedPaths(k, undefined, read(k)).map(([path]) => path)));

/** 백업에서 복원한 칸의 시각. 복원은 「지금 이 값으로 바꾼다」는 결정이므로 복원한 때를 적는다.
 *  백업의 옛 시각을 적으면 클라우드의 더 늦은 값이 이겨 다음에 열 때 복원 전 값으로 돌아간다.
 *  now: 복원을 마친 저장소 값. 백업에 없는 열쇠(그때 비어 있던 것 포함)는 값도 시각도 그대로 둔다. */
export function restoredStamps(stamps: SavedAt, now: (key: string) => unknown, backup: { value: (key: string) => unknown; savedAt?: SavedAt }, at: string): SavedAt {
  const out = { ...stamps }, present = cellsOf(now);
  for (const path of cellsOf(backup.value)) if (present.has(path)) out[path] = { at };
  for (const [path, s] of Object.entries(backup.savedAt ?? {})) if (s.del && !present.has(path) && backup.value(keyOf(path)) !== undefined) out[path] = { at, del: true };
  return out;
}

/** 저장소 감싸기: 직접 정한 값이 바뀌면 바뀐 칸마다 지금 시각을 savedAt 에 적는다. 읽기는 그대로.
 *  onSaved: 백업하는 값(직접 정한 값·이체 파일 기록)이 실제로 바뀌어 저장이 끝나면 부른다. 클라우드에 다시 올리는 일은 여기 한 곳에서만 시작한다
 *  (화면마다 따로 부르면 새 입력 칸에서 빠진다). */
export function trackedBackend(inner: Backend, now: () => Date = () => new Date(), onSaved: () => void = () => {}): Backend {
  const atomic: Atomic = async (keys, change) => {
    if (!keys.some(k => isTracked(k) || k === TRANSFER_KEY)) return changeStored(inner, keys, change);
    let touched = false;
    // 설정과 그 설정의 수정 시각은 다른 탭에서도 한 번에 바뀌어야 한다.
    await changeStored(inner, [...new Set([...keys, SAVED_AT_KEY])], old => {
      const next = change(old);
      const stamps = readSavedAt(old.get(SAVED_AT_KEY));
      const t = now(), at = t.toISOString(), cut = new Date(t.getTime() - KEEP_DELETED_DAYS * DAY).toISOString();
      let stamped = false;
      for (const [k, v] of next) {
        if (k === TRANSFER_KEY && !same(old.get(k), v)) touched = true;
        if (!isTracked(k)) continue;
        for (const [path, del] of changedPaths(k, old.get(k), v)) {
          stamps[path] = del ? { at, del: true } : { at };
          stamped = touched = true;
        }
      }
      if (stamped) {
        for (const [path, st] of Object.entries(stamps)) if (st.del && st.at < cut) delete stamps[path];
        next.set(SAVED_AT_KEY, stamps);
      }
      return next;
    });
    if (touched) onSaved();
  };
  return {
    get: k => inner.get(k), atomic,
    set: (k, v) => isTracked(k) ? atomic([k], () => new Map([[k, v]])).catch(e => {
      failed("설정과 고친 시각을 저장하지 못했습니다")(e);
      throw e;
    }) : inner.set(k, v),
  };
}

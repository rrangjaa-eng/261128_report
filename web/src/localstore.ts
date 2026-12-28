// 사이트 쪽 저장: 손으로 올린 파일에서 읽은 자료를 이 브라우저(IndexedDB)에만 둔다. 서버로 보내지 않는다.
// 확장이 모은 자료는 확장 저장소에 있고, 화면에서는 둘을 합쳐 보인다.
import type { Capture } from "./profile";
import { failed } from "./failNote";
import { isObj } from "../../server/worklog.mjs";
import { mergeUploaded } from "../../server/source-merge.mjs";

export type Captures = Record<string, Capture>;

/** 조각 설명(info)은 없거나, 글자·숫자 값만 든 객체. */
const goodInfo = (i: unknown) => i === undefined || (isObj(i) && Object.values(i).every((v) => typeof v === "string" || typeof v === "number"));
/** 자료 하나({label, parts:{열쇠:{at, rows:[], info?}}})가 맞는 모양인지. 백업 읽기(backup/format.ts)와 확장 되살리기(restore-lib.js)가 함께 쓴다(중복 계산 묶음 12-다). */
export const goodCapture = (c: unknown): c is Capture => isObj(c) && typeof c.label === "string" && isObj(c.parts)
  && Object.values(c.parts).every((p) => isObj(p) && typeof p.at === "string" && Array.isArray(p.rows) && goodInfo(p.info));

/** 키 하나에 값 하나를 두는 저장 칸. 실제는 IndexedDB, 시험은 메모리. */
type Change = (values: Map<string, unknown>) => Map<string, unknown>;
export type Atomic = (keys: string[], change: Change) => Promise<void>;
export interface Backend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  atomic?: Atomic;
}

// IndexedDB는 한 트랜잭션으로, 시험·읽기 전용 메모리는 같은 객체별로 순서대로 처리한다.
const queues = new WeakMap<Backend, Promise<void>>();
export function changeStored(b: Backend, keys: string[], change: Change): Promise<void> {
  if (b.atomic) return b.atomic(keys, change);
  const previous = queues.get(b) ?? Promise.resolve();
  const next = previous.then(async () => {
    const old = new Map<string, unknown>();
    for (const k of keys) old.set(k, await b.get(k));
    for (const [k, value] of change(old)) await b.set(k, value);
  });
  queues.set(b, next.catch(() => undefined)); // 뒤의 작업은 계속하고 이번 오류는 호출자에게 넘긴다.
  return next;
}

/**
 * 저장 직전에 저장소 값을 다시 읽어 바꿀 것만 더해 쓴다. 같은 브라우저의 다른 탭이 그 사이 저장한 것을 지우지 않게(2026-12-04 화면 점검).
 * 읽기·쓰기가 실패하면 알리고 오류를 넘긴다. 돌려준 값이 새 값이다.
 */
export async function updateStored<T>(backend: Backend, key: string, read: (v: unknown) => T, apply: (cur: T) => T): Promise<T> {
  return (await updateStoredAll(backend, [key], (vs) => [read(vs[0])] as [T], ([cur]) => [apply(cur)] as [T]))[0];
}
/** updateStored 를 여러 열쇠에 한 번에: 하나라도 못 쓰면 모두 쓰지 않는다. 값은 keys 차례. */
export async function updateStoredAll<T extends unknown[]>(backend: Backend, keys: string[], read: (vs: unknown[]) => T, apply: (cur: T) => T): Promise<T> {
  let result!: T;
  let readDone = false;
  try {
    await changeStored(backend, keys, (values) => {
      const cur = read(keys.map((k) => values.get(k)));
      readDone = true;
      result = apply(cur);
      return new Map(keys.map((k, i) => [k, result[i]]));
    });
    return result;
  } catch (e) {
    failed(readDone ? "이 브라우저에 저장하지 못했습니다" : "저장된 값을 읽지 못해 저장하지 않았습니다. 새로고침한 뒤 다시 해 주세요")(e);
    throw e;
  }
}

/** 폼에서 본인이 고친 칸만(칸 이름 → 새 값, null = 비움). 폼 전체로 저장 값을 새로 만들면 화면을 연 뒤 다른 곳에서 저장한 칸이 옛 값으로 돌아간다. */
export type CellEdits<T> = Record<string, T | null>;
export function putCells<T>(cur: Record<string, T> | undefined, edits: CellEdits<T>): Record<string, T> {
  const out = { ...cur };
  for (const [k, v] of Object.entries(edits)) if (v === null) delete out[k]; else out[k] = v;
  return out;
}

/** 계산에만 쓰는 저장 값 읽기: 못 읽으면 화면 아래에 알리고 null(빈 값으로 조용히 계산하지 않게). 다시 쓰는 값은 guardedStore·updateStored 로. */
export async function readNoted(backend: Backend, key: string, label: string): Promise<unknown> {
  try { return await backend.get(key); } catch (e) { failed(`${label}을(를) 읽지 못했습니다`)(e); return null; }
}

/** 읽기에 실패한 키는 다시 읽힐 때까지 쓰지 않는 저장 칸(보고 기록·예상 기록처럼 통째로 다시 쓰는 것).
 *  get: 못 읽으면 알리고 null. set: 못 읽은 키면 알리고 쓰지 않은 채 false. */
export function guardedStore(backend: Backend) {
  const bad = new Set<string>();
  return {
    ok: (key: string) => !bad.has(key),
    async get(key: string, label: string): Promise<unknown> {
      try { const v = await backend.get(key); bad.delete(key); return v; }
      catch (e) { bad.add(key); failed(`${label}을(를) 읽지 못했습니다`)(e); return null; }
    },
    async set(key: string, value: unknown, msg: string): Promise<boolean> {
      if (bad.has(key)) { failed(msg)(new Error("저장된 기록을 읽지 못해 덮어쓰지 않았습니다")); return false; }
      try { await backend.set(key, value); return true; } catch (e) { failed(msg)(e); return false; }
    },
  };
}

export function memoryBackend(): Backend {
  const m = new Map<string, unknown>();
  return { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => void m.set(k, structuredClone(v)) };
}

export function indexedDbBackend(dbName = "report-261128"): Backend {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  // 요청 성공 뒤에도 용량 부족 등으로 전체 작업이 취소될 수 있다.
  async function run(mode: IDBTransactionMode, start: (store: IDBObjectStore, abort: (e: unknown) => void) => void) {
    const db = await open();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("kv", mode);
        let cause: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(cause ?? tx.error ?? new Error("저장이 취소됐습니다"));
        const abort = (e: unknown) => { cause = e; tx.abort(); };
        try { start(tx.objectStore("kv"), abort); } catch (e) { abort(e); }
      });
    } finally { db.close(); }
  }
  return {
    async get(k) {
      let value: unknown;
      await run("readonly", store => {
        const req = store.get(k);
        req.onsuccess = () => { value = req.result; };
      });
      return value;
    },
    set: (k, v) => run("readwrite", store => { store.put(v, k); }),
    atomic: (keys, change) => run("readwrite", (store, abort) => {
      const current = new Map<string, unknown>();
      let remaining = keys.length;
      for (const k of keys) {
        const req = store.get(k);
        req.onsuccess = () => {
          current.set(k, req.result);
          if (--remaining) return;
          try {
            for (const [key, value] of change(current)) store.put(value, key);
          } catch (e) { abort(e); }
        };
      }
    }),
  };
}

export const UPLOADS = "uploads";

/** 파일이 하나라도 남은 자료만(파일을 다 지운 자료는 지운 기록만 남아 있다). */
export const withParts = (c: Captures): Captures => Object.fromEntries(Object.entries(c).filter(([, s]) => Object.keys(s.parts).length));

export function makeStore(b: Backend) {
  /** 지운 기록까지 든 그대로(합치기·되돌리기용). */
  const loadAll = async (): Promise<Captures> => ((await b.get(UPLOADS)) as Captures | undefined) ?? {};
  return {
    loadAll,
    loadUploads: async () => withParts(await loadAll()),
    /** 자료 하나(source)를 통째로 바꾼다. 지운 기록은 이어받고, 다시 올린 파일 것만 뺀다. */
    async saveUpload(source: string, c: Capture | ((prev: Capture | undefined) => Capture)) {
      await updateStored(b, UPLOADS, v => (v ?? {}) as Captures, all => {
        const next = typeof c === "function" ? c(all[source]) : c;
        const removed = Object.fromEntries(Object.entries(all[source]?.removed ?? {}).filter(([k]) => !Object.hasOwn(next.parts, k)));
        return { ...all, [source]: { ...next, ...(Object.keys(removed).length ? { removed } : {}) } };
      });
    },
    /** 클라우드 최신본의 올린 자료를 파일마다 더한다(같은 이름은 늦게 올린 것, 이 PC에서 지운 것은 되살리지 않음). */
    async mergeUploads(cloud: Captures) {
      await updateStored(b, UPLOADS, v => (v ?? {}) as Captures, all => {
        const out = { ...all };
        for (const [k, c] of Object.entries(cloud)) out[k] = all[k] ? mergeUploaded(all[k], c).source : c;
        return out;
      });
    },
    /** 올린 파일을 지우고 지운 개수를 준다. 이름과 올린 시각이 같은 것만(물어보는 사이 다른 탭에서 새로 올린 것은 남긴다). 지운 때(removed)를 남겨 다른 PC·클라우드의 사본이 되살리지 않게 한다. */
    async removeUpload(source: string, files: readonly { name: string; at: string }[], at = new Date().toISOString()): Promise<number> {
      let gone = 0;
      await updateStored(b, UPLOADS, v => (v ?? {}) as Captures, all => {
        const cur = all[source], parts = { ...cur?.parts }, removed = { ...cur?.removed };
        const hit = files.filter(f => parts[f.name]?.at === f.at);
        gone = hit.length;
        if (!cur || !gone) return all;
        for (const f of hit) { delete parts[f.name]; removed[f.name] = at; }
        return { ...all, [source]: { ...cur, parts, removed } };
      });
      return gone;
    },
    /** 올린 자료 전체를 바꾼다(백업 복원). */
    async replaceAll(all: Captures) { await b.set(UPLOADS, all); },
  };
}

/** 확장이 모은 자료 + 올린 자료. 같은 이름이면 확장 것을 쓴다. */
export function mergeCaptures(fromExtension: Captures, uploads: Captures): Captures {
  return { ...withParts(uploads), ...fromExtension };
}

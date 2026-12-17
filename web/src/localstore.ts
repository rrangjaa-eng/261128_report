// 사이트 쪽 저장: 손으로 올린 파일에서 읽은 자료를 이 브라우저(IndexedDB)에만 둔다. 서버로 보내지 않는다.
// 확장이 모은 자료는 확장 저장소에 있고, 화면에서는 둘을 합쳐 보인다.
import type { Capture } from "./profile";
import { failed } from "./failNote";

export type Captures = Record<string, Capture>;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** 조각 설명(info)은 없거나, 글자·숫자 값만 든 객체. */
const goodInfo = (i: unknown) => i === undefined || (isObj(i) && Object.values(i).every((v) => typeof v === "string" || typeof v === "number"));
/** 자료 하나({label, parts:{열쇠:{at, rows:[], info?}}})가 맞는 모양인지. 백업 읽기(backup/format.ts)와 확장 되살리기(restore-lib.js)가 함께 쓴다(중복 계산 묶음 12-다). */
export const goodCapture = (c: unknown): c is Capture => isObj(c) && typeof c.label === "string" && isObj(c.parts)
  && Object.values(c.parts).every((p) => isObj(p) && typeof p.at === "string" && Array.isArray(p.rows) && goodInfo(p.info));

/** 키 하나에 값 하나를 두는 저장 칸. 실제는 IndexedDB, 시험은 메모리. */
export interface Backend { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }

/**
 * 저장 직전에 저장소 값을 다시 읽어 바꿀 것만 더해 쓴다. 같은 브라우저의 다른 탭이 그 사이 저장한 것을 지우지 않게(2026-12-04 화면 점검).
 * 읽기·쓰기가 실패하면 알리고 오류를 넘긴다. 돌려준 값이 새 값이다.
 */
export async function updateStored<T>(backend: Backend, key: string, read: (v: unknown) => T, apply: (cur: T) => T): Promise<T> {
  // 읽기에 실패하면 저장하지 않는다: 들고 있던 값(처음부터 못 읽었으면 빈 값)으로 덮으면 저장된 것이 지워진다(코덱스 검토 2026-12-16).
  let cur: T;
  try { cur = read(await backend.get(key)); }
  catch (e) { failed("저장된 값을 읽지 못해 저장하지 않았습니다. 새로고침한 뒤 다시 해 주세요")(e); throw e; }
  const next = apply(cur);
  // 쓰기 실패도 알리고 오류를 넘긴다: 부르는 쪽이 저장 안 된 값을 「저장됨」으로 여기지 않게(2026-12-17 리뷰).
  try { await backend.set(key, next); } catch (e) { failed("이 브라우저에 저장하지 못했습니다")(e); throw e; }
  return next;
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
  const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const q = f(db.transaction("kv", mode).objectStore("kv"));
      q.onsuccess = () => { resolve(q.result); db.close(); };
      q.onerror = () => { reject(q.error); db.close(); };
    });
  };
  return { get: (k) => run("readonly", (s) => s.get(k)), set: async (k, v) => { await run("readwrite", (s) => s.put(v, k)); } };
}

const UPLOADS = "uploads";

export function makeStore(b: Backend) {
  const loadUploads = async (): Promise<Captures> => ((await b.get(UPLOADS)) as Captures | undefined) ?? {};
  return {
    loadUploads,
    /** 자료 하나(source)를 통째로 바꾼다. */
    async saveUpload(source: string, c: Capture) {
      const all = await loadUploads();
      all[source] = c;
      await b.set(UPLOADS, all);
    },
    /** 올린 자료 전체를 바꾼다(백업 복원). */
    async replaceAll(all: Captures) { await b.set(UPLOADS, all); },
  };
}

/** 확장이 모은 자료 + 올린 자료. 같은 이름이면 확장 것을 쓴다. */
export function mergeCaptures(fromExtension: Captures, uploads: Captures): Captures {
  return { ...uploads, ...fromExtension };
}

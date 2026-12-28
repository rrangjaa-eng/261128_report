import { describe, it, expect } from "vitest";
import { makeStore, memoryBackend, mergeCaptures } from "./localstore";

describe("이 브라우저 안 저장(올린 파일·넣은 값)", () => {
  it("올린 자료를 저장하고 다시 읽는다", async () => {
    const st = makeStore(memoryBackend());
    expect(await st.loadUploads()).toEqual({});
    await st.saveUpload("upload_journal", { label: "분개장(엑셀)", parts: { "a.xlsx": { at: "t", rows: [{ x: 1 }] } } });
    expect((await st.loadUploads()).upload_journal.parts["a.xlsx"].rows).toEqual([{ x: 1 }]);
  });
  it("통째로 바꾸기(복원용)", async () => {
    const st = makeStore(memoryBackend());
    const one = { x: { at: "t", rows: [] } };
    await st.saveUpload("a", { label: "A", parts: one });
    await st.replaceAll({ b: { label: "B", parts: one } });
    expect(Object.keys(await st.loadUploads())).toEqual(["b"]);
  });
  it("확장 자료와 올린 자료를 합친다(이름이 겹치면 확장 것)", () => {
    const m = mergeCaptures({ a: { label: "확장", parts: {} } }, { a: { label: "올림", parts: { x: { at: "t", rows: [] } } }, b: { label: "B", parts: { x: { at: "t", rows: [] } } }, 지움: { label: "지운 자료", parts: {} } });
    expect(m.a.label).toBe("확장");
    expect(m.b.label).toBe("B");
    expect(m.지움).toBeUndefined();   // 파일을 다 지운 자료는 기록만 남고 계산에 들어가지 않는다
  });
});

// 지운 파일을 다른 PC의 클라우드 사본이 되살리지 않게(2026-12-28).
describe("올린 엑셀의 지운 기록", () => {
  const P = (at: string) => ({ at, rows: [{ at }] });
  const files = (...n: string[]) => ({ label: "분개장(엑셀)", parts: Object.fromEntries(n.map((k) => [k, P("t1")])) });
  it("지운 때를 남기고, 화면에는 지운 자료를 보이지 않는다", async () => {
    const st = makeStore(memoryBackend());
    await st.saveUpload("upload_journal", files("a"));
    await st.removeUpload("upload_journal", [{ name: "a", at: "t1" }], "t2");
    expect(await st.loadUploads()).toEqual({});
    expect(await st.loadAll()).toEqual({ upload_journal: { label: "분개장(엑셀)", parts: {}, removed: { a: "t2" } } });
  });
  it("다시 올린 파일만 지운 기록에서 뺀다", async () => {
    const st = makeStore(memoryBackend());
    await st.saveUpload("upload_journal", files("a", "b"));
    await st.removeUpload("upload_journal", [{ name: "a", at: "t1" }, { name: "b", at: "t1" }], "t2");
    await st.saveUpload("upload_journal", (prev) => ({ label: "분개장(엑셀)", parts: { ...prev!.parts, a: P("t3") } }));
    expect((await st.loadAll()).upload_journal).toEqual({ label: "분개장(엑셀)", parts: { a: P("t3") }, removed: { b: "t2" } });
  });
  it("클라우드의 파일을 더하되 이 PC에서 지운 것은 되살리지 않는다", async () => {
    const st = makeStore(memoryBackend());
    await st.saveUpload("upload_journal", files("a", "b"));
    await st.removeUpload("upload_journal", [{ name: "a", at: "t1" }], "t2");
    await st.mergeUploads({ upload_journal: files("a", "c"), upload_fundplan: files("p") });
    const all = await st.loadUploads();
    expect(Object.keys(all.upload_journal.parts).sort()).toEqual(["b", "c"]);
    expect(Object.keys(all.upload_fundplan.parts)).toEqual(["p"]);
  });
});

import { indexedDbBackend, updateStored } from "./localstore";
import { trackedBackend, SAVED_AT_KEY } from "./backup/savedAt";
import { viewBackend } from "./cloud";
import { vi } from "vitest";

it("동시 저장한 다른 자료 둘 다 유지", async () => {
  const b = memoryBackend(), st = makeStore(b);
  await Promise.all(["a", "b"].map(k => st.saveUpload(k, { label:k, parts:{ x:{ at:"t", rows:[] } } })));
  expect(Object.keys(await st.loadUploads()).sort()).toEqual(["a", "b"]);
});
it("직접 정한 값과 시각은 함께 보존, 읽기 전용에서는 디스크 변경 없음", async () => {
  const disk = memoryBackend(), b = viewBackend(trackedBackend(disk));
  const add = (k:string) => updateStored(b, "teamTargets", v => (v ?? {}) as Record<string,number>, v => ({...v, [k]:1}));
  await Promise.all([add("a"), add("b")]);
  expect(await disk.get("teamTargets")).toEqual({a:1,b:1});
  expect(Object.keys(await disk.get(SAVED_AT_KEY) as object).sort()).toEqual(["s:teamTargets/a","s:teamTargets/b"]);
  b.viewOnly(new Map());
  await add("c");
  expect(await disk.get("teamTargets")).toEqual({a:1,b:1});
  expect(await b.get("teamTargets")).toHaveProperty("c");
});
it("쓰기 요청 성공 뒤 트랜잭션 취소는 저장 실패", async () => {
  const tx:any = {objectStore:()=>({put:()=>{const q:any={};queueMicrotask(()=>{q.onsuccess?.();tx.onabort?.()});return q}})};
  vi.stubGlobal("indexedDB",{open(){const r:any={result:{close(){},transaction:()=>tx}};queueMicrotask(()=>r.onsuccess());return r}});
  try { await expect(indexedDbBackend().set("demo",1)).rejects.toThrow(); }
  finally { vi.unstubAllGlobals(); }
});

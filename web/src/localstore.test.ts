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
    await st.saveUpload("a", { label: "A", parts: {} });
    await st.replaceAll({ b: { label: "B", parts: {} } });
    expect(Object.keys(await st.loadUploads())).toEqual(["b"]);
  });
  it("확장 자료와 올린 자료를 합친다(이름이 겹치면 확장 것)", () => {
    const m = mergeCaptures({ a: { label: "확장", parts: {} } }, { a: { label: "올림", parts: {} }, b: { label: "B", parts: {} } });
    expect(m.a.label).toBe("확장");
    expect(m.b.label).toBe("B");
  });
});

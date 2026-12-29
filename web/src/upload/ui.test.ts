import { describe, it, expect } from "vitest";
import { uploadFiles, type FileLike } from "./ui";
import { makeStore, memoryBackend } from "../localstore";
import type { Grid } from "./parse";
import page from "../../index.html?raw";
import uiSrc from "./ui.ts?raw";
import checkSrc from "../report/checkSheet.ts?raw";

// 읽기는 가짜로 바꿔 끼운다(칸 표를 바로 준다). 가짜 자료만 쓴다.
const J_HEAD = ["전표일자", "전표번호", "구분", "Code", "계정과목", "차변", "대변", "거래처", "Code", "적요"];
const line = (n: number) => ["2026-10-01", String(n), "", "", "x", 1, "", "", "", ""];
const file = (name: string): FileLike => ({ name, arrayBuffer: async () => new ArrayBuffer(0) });

describe("엑셀 업로드", () => {
  it("파일마다 읽어 저장하고, 같은 자료의 다른 파일과 합친다", async () => {
    const store = makeStore(memoryBackend());
    const grids: Record<string, Grid[]> = {
      "a.xlsx": [[J_HEAD, ...Array.from({ length: 1234 }, (_, i) => line(i))]],
      "b.xlsx": [[J_HEAD, line(1)]],
      "z.xlsx": [[["이름"], ["가"]]],
    };
    const read = async (_: ArrayBuffer, name: string) => grids[name]!;
    const lines = await uploadFiles([file("a.xlsx"), file("z.xlsx")], store, read, () => "t1");
    expect(lines[0]).toBe("a.xlsx: 분개장(엑셀) 1,234행 저장");
    expect(lines[1]).toContain("z.xlsx: 어떤 자료인지 알 수 없습니다");
    await uploadFiles([file("b.xlsx")], store, read, () => "t2");
    const up = (await store.loadUploads()).upload_journal!;
    expect(up.label).toBe("위하고 분개장(엑셀)");
    expect(Object.keys(up.parts)).toEqual(["a.xlsx", "b.xlsx"]);
    expect(up.parts["b.xlsx"]).toEqual({ at: "t2", rows: [expect.objectContaining({ 전표번호: "1" })] });
  });
  it("뜻밖의 오류도 줄 하나로 알린다", async () => {
    const store = makeStore(memoryBackend());
    const lines = await uploadFiles([file("a.xlsx")], store, async () => { throw new Error("깨짐"); }, () => "t");
    expect(lines).toEqual(["a.xlsx: 읽지 못했습니다 (깨짐)"]);
  });
});

describe("올린 것 지우기", () => {
  it("파일 하나만, 또는 그 자료 전부. 다른 자료는 그대로", async () => {
    const store = makeStore(memoryBackend());
    const cap = { label: "x", parts: { a: { at: "1", rows: [] }, b: { at: "2", rows: [] } } };
    await store.replaceAll({ upload_journal: cap, upload_fundplan: cap });
    expect(await store.removeUpload("upload_journal", [{ name: "a", at: "1" }])).toBe(1);
    expect(Object.keys((await store.loadUploads()).upload_journal!.parts)).toEqual(["b"]);
    await store.removeUpload("upload_journal", [{ name: "b", at: "2" }]);   // 마지막 파일이면 자료도 없앤다
    expect(Object.keys(await store.loadUploads())).toEqual(["upload_fundplan"]);
    // 물어보는 사이 다른 탭에서 새로 올린 것(이름은 같아도 시각이 다름)은 지우지 않는다
    expect(await store.removeUpload("upload_fundplan", [{ name: "a", at: "0" }, { name: "b", at: "2" }, { name: "없음", at: "1" }])).toBe(1);
    expect(Object.keys((await store.loadUploads()).upload_fundplan!.parts)).toEqual(["a"]);
    expect(await store.removeUpload("upload_journal", [{ name: "a", at: "1" }])).toBe(0);
  });
});

describe("받는 파일 안내(문제 분석 8-21·8-22)", () => {
  it("읽지 못하는 .xls 는 고르는 칸에 없고, 구분은 표 머리글로 한다고 적는다", () => {
    for (const x of [page, uiSrc, checkSrc]) expect(x).not.toMatch(/accept="[^"]*\.xls[,"]/);
    expect(page).not.toContain("파일 이름으로 자료를 구분");
    expect(page).toContain("표 머리글로 자료를 구분");
  });
});

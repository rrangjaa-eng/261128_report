// CSV 파일 → 칸 표 하나. 예전 인트라넷 목록(예전 프로그램이 화면을 읽어 저장한 CSV)을 올릴 때 쓴다.
// 글자는 UTF-8(앞 BOM 있어도 됨)로 읽고, UTF-8 이 아니면 한글 윈도 글자(CP949)로 읽는다.
import type { Grid } from "./parse";

export function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}

/** 따옴표("…", 안의 "" 는 ") 와 줄바꿈이 든 칸을 읽는다. 끝 빈 줄은 버린다. */
export function parseCsv(text: string): unknown[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && rows[rows.length - 1]!.every((c) => c === "")) rows.pop();
  return rows;
}

export async function readCsv(buf: ArrayBuffer): Promise<Grid[]> {
  return [parseCsv(decodeText(buf))];
}

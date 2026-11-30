import { describe, it, expect } from "vitest";
import { decodeText, parseCsv } from "./csv";
import { parseSheets } from "./parse";

describe("CSV 읽기", () => {
  it("따옴표 칸(쉼표·따옴표·줄바꿈)과 BOM", () => {
    const buf = new TextEncoder().encode('﻿a,b\r\n"1,000","x ""y""\nz"\r\n\r\n').buffer;
    expect(parseCsv(decodeText(buf as ArrayBuffer))).toEqual([["a", "b"], ["1,000", 'x "y"\nz']]);
  });
  it("UTF-8 이 아니면 CP949 로 읽는다", () => {
    const cp949 = new Uint8Array([0xc7, 0xe0, 0xbb, 0xe7]);   // '행사'
    expect(decodeText(cp949.buffer)).toBe("행사");
  });
  it("예전 인트라넷 프로젝트 목록을 알아본다(가짜 자료)", () => {
    const head = ["내부번호", "", "번호", "클라이언트", "행사일 ▲", "행사명", "국", "팀", "등록자", "발행일", "계산서", "사전견적", "견적금액", "실행가", "수익율"];
    const r = parseSheets([[head, ["9", "", "1", "갑사", "2026-02-01~2026-02-01", "[001] 가", "기획팀", "가팀", "나", "2026-02-02", "110", "110", "110", "90", "18.18%"]]], "old_projects_2026.csv");
    expect(r.kind).toBe("upload_old_projects");
    expect(r.rows[0]).toMatchObject({ 내부번호: "9", "행사일▲": "2026-02-01~2026-02-01", 행사명: "[001] 가", 수익율: "18.18%" });
  });
});

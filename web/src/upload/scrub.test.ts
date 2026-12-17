import { describe, expect, it } from "vitest";
import { scrub, scrubRow } from "./scrub";
// @ts-expect-error 확장은 JS(타입 없음). 같은 규칙인지 같은 입력으로 견준다.
import { scrub as extScrub } from "../../../extension/src/lib.js";

// 손으로 만든 값(실제 사람·계좌 아님)
const rows: Record<string, unknown>[] = [
  { nm_trade: "가은행대출_보증기관_123456789012", cd_trade: "00012", da: "20261231" },
  { nm_trade: "나상사_20261231", remark: "800101-1234567 확인", no_res: "x" },
  { nm_trade: "다은행_1234-5678-9012", 계좌번호: "1", email: "a@b", mn: 8001011234567 },
  { nm_trade: "라_123456789", tel_no: "02-000-0000", amt: "1,234,567" },
  { nm_trade: "마_12345678901", 주소: "어딘가", cd_acctit: "10300" },
];

describe("개인정보 거르기: 화면(올린 파일·백업)과 확장이 같은 규칙", () => {
  it.each(rows.map((r, i) => [i, r]))("줄 %i", (_i, r) => {
    expect(scrubRow(r as Record<string, unknown>)).toEqual(extScrub(r));
  });
  it("이름 끝 계좌번호는 지우고 날짜·짧은 번호는 둔다", () => {
    expect(scrubRow(rows[0]!).nm_trade).toBe("가은행대출_보증기관");
    expect(scrubRow(rows[1]!).nm_trade).toBe("나상사_20261231");
    expect(scrubRow(rows[3]!).nm_trade).toBe("라_123456789");
  });
  it("안쪽 칸까지 거른다(확장과 한 함수, 중복 계산 묶음 11)", () => {
    const nested = { a: { email: "x", ok: "800101-1234567" }, list: [{ tel_no: "1", nm: "가_123456789012" }] };
    expect(scrub(nested)).toEqual({ a: { ok: "800101-1******" }, list: [{ nm: "가" }] });
    expect(scrubRow(nested)).toEqual(scrub(nested));
    expect(extScrub).toBe(scrub);
  });
});

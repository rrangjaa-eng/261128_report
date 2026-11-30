import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { renderClosing } from "./view";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number, nm_remark = "") =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark });
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 30_000_000, 0, "<b>거래처</b>"), j("20260110", "2", "10300", "보통예금", 0, 30_000_000),
] } } } };

describe("결산·세금 준비 칸", () => {
  const h = renderClosing(buildClosing(caps, {}, "20261130")!);
  it("세무사 확인 필요 어림값임을 맨 위에 밝힌다", () => { expect(h).toContain("세무사 확인 필요"); });
  it("금액은 펼칠 때만 보이게 접혀 있다", () => { expect(h).toMatch(/^<section class="closing"><details>/); });
  it("법인세 예상: 지금까지와 연말 어림", () => { expect(h).toContain("지금까지"); expect(h).toContain("연말 어림"); expect(h).toContain("더 낼 돈"); });
  it("감면·공제: 판정 네 가지와 조문, 질문 칸", () => {
    expect(h).toContain("확인 필요");
    expect(h).toContain("조세특례제한법 제6조");
    expect(h).toContain('data-q="founded"');
    expect(h).toContain('data-law="조세특례제한법"');
  });
  it("대손충당금은 '쌓으면 세금 −'", () => { expect(h).toContain("쌓으면 세금 −"); });
  it("근거 줄의 글자는 이스케이프한다", () => { expect(h).not.toContain("<b>거래처</b>"); });
});

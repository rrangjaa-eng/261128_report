// 대표 주간 보고 요약의 「통장 간 이체」 한 줄(사용자 2026-12-17 카드 A): 현재 잔액 바로 아래, 지난 7일 장부 실제 이체만.
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoWeek } from "./docs";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("주간 보고 요약 · 통장 간 이체", () => {
  it("현재 잔액 바로 다음 줄에 방향별 건수와 금액", () => {
    const m = makeSample();
    m.bankTransfers = { from: "2026-11-24", to: "2026-11-30", routes: [
      { id: "tr-0", from: "가은행", to: "나은행", count: 2, amount: 50_000_000 },
      { id: "tr-1", from: "나은행", to: "가은행", count: 1, amount: 30_000_000 },
    ] };
    const t = text(renderCeoWeek(m, st()));
    expect(t).toMatch(/현재 잔액\([^)]*\) [^통]*통장 간 이체\(11\/24~11\/30\) 가은행 → 나은행 2건, 나은행 → 가은행 1건 5,000만 \/ 3,000만/);
  });
  it("없으면 「없음」(줄은 그대로)", () => {
    const m = makeSample();
    m.bankTransfers = { from: "2026-11-24", to: "2026-11-30", routes: [] };
    expect(text(renderCeoWeek(m, st()))).toContain("통장 간 이체(11/24~11/30) 없음 0");
  });
});

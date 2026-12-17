// 장부 손익 합계는 calc/profit.ts(plRows·plSum·plValue) 한 곳에서만 낸다(2026-12-17 전수 조사표).
// 예전엔 13곳 넘게 각자 손익 구분(plSection·isRevenue·isCost·kindOf)으로 거른 뒤 차변−대변을 더했다. 같은 셈이 여러 벌이면 한쪽만 고쳐져 숫자가 갈린다.
// 이 검사: 손익 구분을 묻는 파일에 차변·대변 셈이 새로 생기면 실패한다. 아래 ALLOW 는 손익 합계가 아닌 셈(잔액·현금·시산표 대조 등)만, 줄 수까지 고정.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && f !== "calc/profit.ts");

/** 손익 구분을 묻는 글. */
const PL = /plSection\(|isRevenue\(|isCost\(|kindOf\(|=== "(매출|원가|판관비|영업외수익|영업외비용|법인세)"/;
/** 차변·대변 셈: 차변−대변, 대변−차변, 차변이나 대변만 더하기. */
const DC = /\b(debit|dr)\s*-\s*[\w.]*credit\b|\bcredit\s*-\s*[\w.]*debit\b|\+=\s*[\w.]+\.(debit|credit)\b/;

/** 손익 합계가 아닌 차변·대변 셈(파일 → 줄 수, 까닭). 줄이 늘면 실패: 새 셈은 profit.ts 로. */
const ALLOW: Record<string, { n: number; why: string }> = {
  "report/selfaudit.ts": { n: 1, why: "시산표 대조용 계정 잔액" },
  "report/fromCalcParts.ts": { n: 3, why: "통장·예금 잔액과 상대 계정(현금 흐름)" },
  "costs/table.ts": { n: 1, why: "위하고 시산표 줄(분개장 아님) 읽기" },
  "calc/yearview.ts": { n: 1, why: "자산·부채 거래처별 잔액" },
  "calc/recurring.ts": { n: 4, why: "현금·미지급 잔액, 미지급금 세운 전표의 원가 비율" },
  "calc/keys.ts": { n: 3, why: "넣었다 되돌린 줄 찾기(계정 무관)" },
  "calc/prev.ts": { n: 3, why: "작년 분개장 차변·대변 합 맞음, 시산표 잔액" },
  "calc/budget.ts": { n: 1, why: "부가세대급금(자산) 합" },
  "calc/statement.ts": { n: 2, why: "결산표 계정 잔액" },
  "closing/teambudget.ts": { n: 1, why: "지난달 직원 급여(직원 수 한 곳 PR 에서 headcount 로 옮김)" },
  "closing/cashstmt.ts": { n: 6, why: "현금흐름표: 현금 잔액과 상대 계정" },
  "closing/prioryear.ts": { n: 3, why: "작년 말 잔액" },
  "closing/statements.ts": { n: 2, why: "결산표 계정 잔액, 법인세 결산분개 전 선납세금" },
};

describe("장부 손익 합계 한 곳", () => {
  it("calc/profit.ts 밖에서 손익 구분으로 차변·대변을 따로 더하지 않는다", () => {
    const got: Record<string, number> = {};
    for (const f of files) {
      const src = fs.readFileSync(new URL(f, root), "utf8");
      if (!PL.test(src)) continue;
      const n = src.split("\n").filter((l) => DC.test(l)).length;
      if (n) got[f] = n;
    }
    expect(got).toEqual(Object.fromEntries(Object.entries(ALLOW).map(([f, a]) => [f, a.n])));
  });
});

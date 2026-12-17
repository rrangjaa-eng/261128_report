// 장부 손익 합계는 calc/profit.ts(plRows·plSum·plValue) 한 곳에서만 낸다(2026-12-17 전수 조사표).
// 예전엔 13곳 넘게 각자 손익 구분(plSection·isRevenue·isCost·kindOf)으로 거른 뒤 차변−대변을 더했다. 같은 셈이 여러 벌이면 한쪽만 고쳐져 숫자가 갈린다.
// 이 검사: 차변·대변 셈이 새로 생기면 실패한다. 아래 ALLOW 는 손익 합계가 아닌 셈(잔액·현금·시산표 대조 등)만, 줄 수까지 고정.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && f !== "calc/profit.ts");

/** 차변·대변 셈: 차변−대변, 대변−차변, 차변이나 대변만 더하거나 빼기. */
const DC = /\b(debit|dr)\s*-\s*[\w.]*credit\b|\bcredit\s*-\s*[\w.]*debit\b|[+-]=\s*[\w.]+\.(debit|credit)\b/;

/**
 * 차변·대변 셈이 남아도 되는 곳: 손익 합계가 아닌 셈(잔액·현금·시산표·되돌린 줄 찾기·원문 표시)뿐. 파일 → 줄 수, 까닭.
 * 손익 계정 금액(합이든 한 줄이든)은 profit.ts plSum·plRows·plValue 로. 줄이 늘거나 새 파일에 생기면 실패한다.
 * (손익 구분 글자로 고르지 않고 isCode·inGroup 으로 고른 손익 계정 셈도 잡으려고 파일 가리지 않고 전부 센다. 리뷰 지적 2026-12-17.)
 */
const ALLOW: Record<string, { n: number; why: string }> = {
  "report/selfaudit.ts": { n: 1, why: "스스로 점검: 시산표 잔액에 시산표 날 뒤 전표를 차변 + 꼴로 더함(손익 계산과 따로 세는 대조)" },
  "report/fromCalc.ts": { n: 9, why: "근거 줄 원문 표시(차변−대변), 통장·예금 잔액, 미지급 잔액" },
  "report/fromCalcParts.ts": { n: 3, why: "통장·예금 잔액과 상대 계정(현금 흐름)" },
  "costs/table.ts": { n: 1, why: "위하고 시산표 줄(분개장 아님) 읽기" },
  "collectdiff.ts": { n: 2, why: "새로 받은 전표 차변 합(받기 전·후 견주기)" },
  "calc/unplannedpay.ts": { n: 1, why: "미지급 잔액" },
  "calc/receivables.ts": { n: 2, why: "매출채권 잔액" },
  "calc/yearview.ts": { n: 1, why: "자산·부채 거래처별 잔액" },
  "calc/loans.ts": { n: 4, why: "차입금 잔액·빌린·갚은 금액" },
  "calc/cashflow.ts": { n: 8, why: "현금·부가세·미지급 잔액" },
  "calc/openingtrade.ts": { n: 1, why: "거래처별 초기 잔액" },
  "calc/recurring.ts": { n: 4, why: "현금·미지급 잔액, 미지급금 세운 전표의 원가 비율" },
  "calc/keys.ts": { n: 3, why: "넣었다 되돌린 줄 찾기(계정 무관)" },
  "calc/ledger.ts": { n: 3, why: "계정별 원장 잔액" },
  "calc/transfers.ts": { n: 2, why: "통장 간 이체 금액" },
  "calc/prev.ts": { n: 3, why: "작년 분개장 차변·대변 합 맞음, 시산표 잔액" },
  "calc/checks.ts": { n: 4, why: "시산표 잔액, 전표 차변·대변 맞음" },
  "calc/budget.ts": { n: 1, why: "부가세대급금(자산) 합" },
  "calc/reconcile.ts": { n: 1, why: "통장 금액" },
  "calc/statement.ts": { n: 2, why: "위하고 시산표 계정 잔액(손익 계정 포함)을 기준일로 옮기는 셈: 모든 계정을 한 방식으로 굴림(시산표 기준 재무제표)" },
  "closing/corptax.ts": { n: 1, why: "가지급금(자산) 줄" },
  "closing/selfcheck.ts": { n: 1, why: "스스로 점검: 위하고 시산표 줄을 구분별로(분개장 아님)" },
  "closing/teambudget.ts": { n: 1, why: "지난달 직원 급여(직원 수 한 곳 PR 에서 headcount 로 옮김)" },
  "closing/cashstmt.ts": { n: 6, why: "현금흐름표: 현금 잔액과 상대 계정(손익 계정 포함, 전표별 현금 짝)" },
  "closing/statements.ts": { n: 2, why: "모든 계정 잔액(대차 점검이 손익 계정 잔액으로 이익을 따로 셈 — 일부러 독립), 법인세 결산분개 전 선납세금" },
  "closing/prioryear.ts": { n: 3, why: "작년 말 잔액" },
  "closing/surplusbook.ts": { n: 1, why: "잉여금(자본) 증감" },
  "closing/taxes.ts": { n: 3, why: "원천세·미지급 세금 잔액, 낸 세금" },
  "closing/fixedassets.ts": { n: 2, why: "자산 취득 금액, 감가상각누계액(자산 차감) 잔액" },
};

describe("장부 손익 합계 한 곳", () => {
  it("calc/profit.ts 밖에서 손익 계정 금액을 차변·대변으로 따로 셈하지 않는다", () => {
    const got: Record<string, number> = {};
    for (const f of files) {
      const src = fs.readFileSync(new URL(f, root), "utf8");
      const n = src.split("\n").filter((l) => DC.test(l)).length;
      if (n) got[f] = n;
    }
    expect(got).toEqual(Object.fromEntries(Object.entries(ALLOW).map(([f, a]) => [f, a.n])));
  });
});

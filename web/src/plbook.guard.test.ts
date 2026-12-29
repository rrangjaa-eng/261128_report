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
  "report/fromCalc.ts": { n: 6, why: "근거 줄 원문 표시(차변−대변), 통장·예금 잔액, 미지급 잔액" },
  "report/fromCalcParts.ts": { n: 1, why: "통장 줄 하나의 들고 남(근거 줄). 전표 단위 셈은 calc/transfers.ts voucherCash" },
  "report/incoming.ts": { n: 1, why: "매출 전표 한 장의 부가세예수금(부채) 몫" },
  "collectdiff.ts": { n: 2, why: "새로 받은 전표 차변 합(받기 전·후 견주기)" },
  "calc/unplannedpay.ts": { n: 1, why: "미지급 잔액" },
  "calc/invoicegap.ts": { n: 1, why: "프로젝트별 선수금(부채) 잔액. 매출은 plSum 으로 센다" },
  "calc/minusbalance.ts": { n: 1, why: "미지급금·미지급비용·예수금 거래처별 잔액" },
  "calc/oldaccrual.ts": { n: 1, why: "미지급비용 거래처별 잔액(작년부터 그대로인 몫)" },
  "calc/prepaid.ts": { n: 1, why: "선급금(자산)을 낸 것인지 대체한 것인지 가르기" },
  "calc/inflow.ts": { n: 1, why: "자금계획을 받은 뒤 새로 난 매출채권·매입채무(전표·거래처별 순액)" },
  "calc/receivables.ts": { n: 2, why: "매출채권 잔액" },
  "calc/loans.ts": { n: 4, why: "차입금 잔액·빌린·갚은 금액" },
  "calc/cashflow.ts": { n: 7, why: "현금·부가세·미지급 잔액" },
  "calc/openingtrade.ts": { n: 1, why: "거래처별 초기 잔액" },
  "calc/recurring.ts": { n: 2, why: "미지급 잔액, 미지급금 세운 전표의 원가 비율" },
  "calc/cardteam.ts": { n: 4, why: "카드 전표의 차변·대변 합과 그중 카드 몫(미지급금) 비율. 손익 금액은 plRows 값에 이 비율만 곱한다" },
  "calc/keys.ts": { n: 3, why: "넣었다 되돌린 줄 찾기(계정 무관)" },
  "calc/ledger.ts": { n: 3, why: "계정별 원장 잔액" },
  "calc/transfers.ts": { n: 4, why: "전표 하나의 입출금·정기예금 몫(voucherCash), 통장 간 이체 금액" },
  "calc/projects.ts": { n: 1, why: "미지급금을 갚거나 취소한 금액(부채, 아직 남은 미지급금 찾기)" },
  "calc/prev.ts": { n: 2, why: "작년 분개장 차변·대변 합 맞음" },
  "calc/checks.ts": { n: 3, why: "전표 차변·대변 맞음" },
  "calc/budget.ts": { n: 1, why: "부가세대급금(자산) 합" },
  "calc/statement.ts": { n: 5, why: "통장 잔액을 거슬러 세는 날짜별 증감, 원가 대체 전표의 재고자산(진행중행사)이 들어온 만큼 나갔는지와 모두 매출원가로 갔는지, 위하고 시산표 계정 잔액(손익 계정 포함)을 기준일로 옮기는 셈: 모든 계정을 한 방식으로 굴림(시산표 기준 재무제표)" },
  "closing/corptax.ts": { n: 1, why: "가지급금(자산) 줄" },
  "closing/cashstmt.ts": { n: 6, why: "현금흐름표: 현금 잔액과 상대 계정(손익 계정 포함, 전표별 현금 짝)" },
  "closing/statements.ts": { n: 2, why: "선납세금(자산): 앞 해에서 넘어온 잔액, 올해 낸 것, 낸 것의 취소와 그 상대 계정(결산 정리인지 가림. 계정 잔액은 calc/ledger.ts accountBalances)" },
  "closing/prioryear.ts": { n: 1, why: "작년 말 잔액" },
  "closing/schedule.ts": { n: 2, why: "선납세금(자산) 전표 합: 중간예납·미리 뗀 세금, 확정된 법인세의 미지급세금(부채) 대변−차변" },
  "closing/surplusbook.ts": { n: 1, why: "잉여금(자본) 증감" },
  "closing/taxes.ts": { n: 2, why: "원천세·미지급 세금 잔액, 낸 세금" },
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

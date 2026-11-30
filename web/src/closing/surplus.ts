// 이익잉여금처분계산서(어림). "올해 남긴 이익을 주총에서 어떻게 나눌지"를 양식 순서로 보여 준다.
// 전기이월을 모르면 '모름'으로 두고 합계도 내지 않는다(지어내지 않음). 모든 숫자는 세무사 확인 필요 어림값.
import { rule } from "./rules";
import type { Statements } from "./statements";

export interface SurplusInput {
  /** 전기이월 미처분이익잉여금(작년까지 남긴 돈). 모르면 null. */
  carriedForward: number | null;
  /** 올해 순이익 예상. */
  netIncome: number;
  interimDividend?: number;
  capital: number;
  /** 이미 쌓아 둔 이익준비금. */
  legalReserve: number;
  cashDividend: number;
  stockDividend?: number;
  voluntary?: number;
  year: number;
}
export interface SurplusRow { label: string; amount: number | null; plain: string }

const add = (a: number | null, b: number) => (a === null ? null : a + b);

export function surplusPlan(i: SurplusInput) {
  const interim = i.interimDividend ?? 0, stock = i.stockDividend ?? 0, vol = i.voluntary ?? 0;
  // 상법 458조: 현금배당의 1/10 이상을 자본금의 1/2이 찰 때까지 이익준비금으로 쌓는다(주식배당은 빼고).
  const rate = rule<number>("이익준비금비율", i.year).value;
  const room = Math.max(0, i.capital / 2 - i.legalReserve);
  const reserve = Math.min(Math.ceil(i.cashDividend * rate), room);
  const unappropriated = add(i.carriedForward, i.netIncome - interim);
  const transfer = 0;
  const appropriated = reserve + i.cashDividend + stock + vol;
  const next = add(unappropriated, transfer - appropriated);

  const rows: SurplusRow[] = [
    { label: "Ⅰ. 미처분이익잉여금", amount: unappropriated, plain: "이번 주총에서 나눌 수 있는 돈 전체(작년까지 남긴 돈 + 올해 이익 − 중간배당)" },
    { label: "  1. 전기이월 미처분이익잉여금", amount: i.carriedForward, plain: i.carriedForward === null ? "모름 — 작년 재무제표에서 확인해 넣어 주세요" : "작년까지 쓰지 않고 남겨 둔 이익" },
    { label: "  2. 중간배당액(빼기)", amount: interim, plain: "올해 중간에 미리 나눠 준 배당" },
    { label: "  3. 당기순이익", amount: i.netIncome, plain: "올해 번 이익(세금 뺀 뒤, 예상)" },
    { label: "Ⅱ. 임의적립금 이입액", amount: transfer, plain: "예전에 따로 쌓아 둔 돈을 다시 꺼내 쓰는 금액(없으면 0)" },
    { label: "Ⅲ. 이익잉여금 처분액", amount: appropriated, plain: "이번에 쓰거나 따로 떼어 두기로 정하는 돈" },
    { label: "  1. 이익준비금", amount: reserve, plain: room <= 0 ? "자본금의 절반까지 이미 쌓여 더 쌓지 않아도 됨" : "법에 따라 현금배당의 10% 이상을 회사 안에 남겨 둠" },
    { label: "  2. 배당금", amount: i.cashDividend + stock, plain: "주주에게 나눠 주는 돈" },
    { label: "    가. 현금배당", amount: i.cashDividend, plain: "돈으로 주는 배당(15.4% 떼고 지급)" },
    { label: "    나. 주식배당", amount: stock, plain: "새 주식으로 주는 배당" },
    { label: "  3. 임의적립금", amount: vol, plain: "회사가 스스로 정해 따로 떼어 두는 돈(예: 시설 투자용)" },
    { label: "Ⅳ. 차기이월 미처분이익잉여금", amount: next, plain: "쓰지 않고 내년으로 넘기는 돈" },
  ];

  const warnings: string[] = ["모든 숫자는 세무사 확인이 필요한 어림값입니다."];
  if (unappropriated === null) {
    warnings.push("작년까지 남긴 돈(전기이월)을 모름 — 그래서 Ⅰ과 Ⅳ 합계를 내지 않았습니다. 작년 재무제표의 숫자를 넣으면 계산됩니다.");
  } else {
    if (unappropriated < 0) warnings.push("나눌 이익이 없는 상태(결손)입니다. 배당할 수 없고 결손금처리계산서를 써야 할 수 있습니다.");
    if (appropriated > unappropriated + transfer) {
      warnings.push(`처분하려는 돈(${appropriated.toLocaleString()}원)이 나눌 수 있는 돈(${(unappropriated + transfer).toLocaleString()}원)을 넘습니다. 배당·적립을 줄여야 합니다.`);
    }
  }
  if (i.cashDividend > 0 && reserve < Math.ceil(i.cashDividend * rate)) {
    warnings.push("이익준비금이 자본금의 절반에 거의 차서 현금배당의 10%보다 적게 쌓았습니다.");
  }

  const y = i.year, n = y + 1;
  const steps = [
    `${y}년 12월 31일: 장부 마감 — 올해 거래를 모두 넣고 결산합니다.`,
    `${n}년 1월~2월: 세무사와 재무제표와 이 처분계산서(안)를 만듭니다.`,
    `${n}년 3월 31일까지: 정기 주주총회에서 재무제표 승인과 배당·적립을 결의합니다. 그날 장부에 처분 전표를 넣습니다.`,
    `${n}년 3월 31일까지: 법인세 신고·납부(지방소득세는 4월 30일까지).`,
  ];
  if (i.cashDividend > 0) steps.push("주총 뒤 1달 안: 배당금 지급 — 15.4%를 떼고 주고, 다음 달 10일까지 원천세를 신고·납부합니다.");
  return { rows, warnings, steps };
}

/** 장부 잔액에서 전기이월·자본금·이익준비금을 읽는다. 이익잉여금 계정이 없으면 전기이월은 null(모름). */
export function surplusInputsFrom(st: Statements) {
  let carried: number | null = null, capital = 0, legalReserve = 0;
  for (const [code, b] of st.balances) {
    if (b.group !== "자본") continue;
    if (code.startsWith("331")) capital += b.balance;
    else if (code.startsWith("351") || b.name.includes("이익준비금")) legalReserve += b.balance;
    else if (code.startsWith("375") || code.startsWith("377") || b.name.includes("이익잉여금") || b.name.includes("결손금")) {
      carried = (carried ?? 0) + b.balance;
    }
  }
  return { carriedForward: carried, capital, legalReserve };
}

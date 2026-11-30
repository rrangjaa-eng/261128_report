// 계정 방향에 관한 가정을 모두 이 파일 한 곳에 둔다.
//
// 가정 1(계정 종류): 더존(위하고) 계정 체계의 앞 3자리 범위로 정한다.
//   101~250 자산(유동·비유동), 251~330 부채, 331~399 자본, 401~450 매출, 451~900 비용(451~799 원가, 801~900 판관비),
//   901~930 영업외수익, 931~997 영업외비용, 998~999 법인세. 그 밖(001~100)은 모름(null).
//   예외: 이름에 '보증금'이 있으면 범위와 상관없이 자산(예: 96200 임차보증금).
// 가정 2(잔액 부호): 계산 안의 잔액은 언제나 "차변 − 대변". 양수면 차변잔액, 음수면 대변잔액.
//   정상 방향(자산·비용 = 차변, 부채·자본·매출 = 대변)은 보일 때만 sideOf 로 쓴다.
// 가정 3(초기이월 mn_amt 부호): mn_amt 는 그 계정의 정상 방향 잔액으로 적혀 있다고 본다.
//   자산·비용 계정 1,000 → 차변 1,000(+1000), 부채·자본·매출 계정 1,000 → 대변 1,000(-1000).
//   음수 mn_amt 는 정상 방향의 반대 잔액. 방향을 모르는 계정은 해석하지 않는다(null).
//   ※ 실제 위하고 자료로 확인되지 않은 가정. 틀리면 openingToBalance 한 곳만 고치면 된다.

export type Kind = "자산" | "부채" | "자본" | "매출" | "비용" | "영업외수익" | "영업외비용" | "법인세";
export type Side = "debit" | "credit";

/** 5자리 계정코드(+이름) → 종류. 5자리가 아니거나 범위를 모르면 null. */
export function kindOf(code: string, name = ""): Kind | null {
  if (!/^\d{5}$/.test(code)) return null;
  if (name.includes("보증금")) return "자산";
  const p = +code.slice(0, 3);
  if (p >= 101 && p <= 250) return "자산";
  if (p >= 251 && p <= 330) return "부채";
  if (p >= 331 && p <= 399) return "자본";
  if (p >= 401 && p <= 450) return "매출";
  if (p >= 451 && p <= 900) return "비용";
  if (p >= 901 && p <= 930) return "영업외수익";
  if (p >= 931 && p <= 997) return "영업외비용";
  if (p >= 998) return "법인세";
  return null;
}

/** 계정의 정상 방향. 자산·비용·영업외비용·법인세 = 차변, 부채·자본·매출·영업외수익 = 대변, 모르면 null. */
export function sideOf(code: string, name = ""): Side | null {
  const k = kindOf(code, name);
  if (k === null) return null;
  return k === "자산" || k === "비용" || k === "영업외비용" || k === "법인세" ? "debit" : "credit";
}

/** 초기이월 mn_amt → 잔액(차변−대변). 가정 3. 방향을 모르면 null. */
export function openingToBalance(code: string, mnAmt: number, name = ""): number | null {
  const side = sideOf(code, name);
  if (side === null) return null;
  return side === "debit" ? mnAmt : -mnAmt + 0;
}

/** 잔액(차변−대변) → 정상 방향 금액(보이기용). 방향을 모르면 null. */
export function naturalAmount(code: string, balance: number, name = ""): number | null {
  const side = sideOf(code, name);
  if (side === null) return null;
  return side === "debit" ? balance : -balance + 0;
}

// 가정 4(계정 묶음): 앞 3자리로 정한다. 위하고 기본 계정표 기준이며 실제 회사 계정표로 확인 전.
//   묶음을 바꿀 때는 이 표만 고친다.
export const ACCOUNT_ASSUMPTIONS = {
  cash: { label: "현금·예금", prefixes: ["101", "102", "103"] },
  receivable: { label: "외상매출금", prefixes: ["108"] },
  vatReceivable: { label: "부가세대급금", prefixes: ["135"] },
  payable: { label: "외상매입금", prefixes: ["251"] },
  accrued: { label: "미지급금", prefixes: ["253"] },
  withholding: { label: "예수금", prefixes: ["254"] },
  vatPayable: { label: "부가세예수금", prefixes: ["255"] },
  suspense: { label: "가수금", prefixes: ["257"] },
  depreciation: { label: "감가상각비", prefixes: ["518", "818"] },
} as const;
export type Group = keyof typeof ACCOUNT_ASSUMPTIONS;

export function inGroup(code: string, g: Group): boolean {
  return /^\d{5}$/.test(code) && (ACCOUNT_ASSUMPTIONS[g].prefixes as readonly string[]).includes(code.slice(0, 3));
}
export const isRevenue = (code: string) => kindOf(code) === "매출";
export const isExpense = (code: string) => kindOf(code) === "비용";
/** 원가: 451~799 이거나, 비용 계정 이름에 '(도)'(도급원가 표기). 가정. */
export const isCost = (code: string, name: string) => isExpense(code) && (+code.slice(0, 3) <= 799 || name.includes("(도)"));

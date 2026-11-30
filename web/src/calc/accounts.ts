// 계정 방향에 관한 가정을 모두 이 파일 한 곳에 둔다.
//
// 가정 1(계정 종류): 5자리 계정코드의 첫 자리로 종류를 정한다.
//   1xxxx 자산, 2xxxx 부채, 3xxxx 자본, 4xxxx 매출, 5~8xxxx 비용·원가. 그 밖(0, 9 등)은 모름(null).
// 가정 2(잔액 부호): 계산 안의 잔액은 언제나 "차변 − 대변". 양수면 차변잔액, 음수면 대변잔액.
//   정상 방향(자산·비용 = 차변, 부채·자본·매출 = 대변)은 보일 때만 sideOf 로 쓴다.
// 가정 3(초기이월 mn_amt 부호): mn_amt 는 그 계정의 정상 방향 잔액으로 적혀 있다고 본다.
//   자산·비용 계정 1,000 → 차변 1,000(+1000), 부채·자본·매출 계정 1,000 → 대변 1,000(-1000).
//   음수 mn_amt 는 정상 방향의 반대 잔액. 방향을 모르는 계정은 해석하지 않는다(null).
//   ※ 실제 위하고 자료로 확인되지 않은 가정. 틀리면 openingToBalance 한 곳만 고치면 된다.

export type Kind = "자산" | "부채" | "자본" | "매출" | "비용";
export type Side = "debit" | "credit";

/** 5자리 계정코드 → 종류. 5자리가 아니거나 첫 자리를 모르면 null. */
export function kindOf(code: string): Kind | null {
  if (!/^\d{5}$/.test(code)) return null;
  switch (code[0]) {
    case "1": return "자산";
    case "2": return "부채";
    case "3": return "자본";
    case "4": return "매출";
    case "5": case "6": case "7": case "8": return "비용";
    default: return null;
  }
}

/** 계정의 정상 방향. 자산·비용 = 차변, 부채·자본·매출 = 대변, 모르면 null. */
export function sideOf(code: string): Side | null {
  const k = kindOf(code);
  if (k === null) return null;
  return k === "자산" || k === "비용" ? "debit" : "credit";
}

/** 초기이월 mn_amt → 잔액(차변−대변). 가정 3. 방향을 모르면 null. */
export function openingToBalance(code: string, mnAmt: number): number | null {
  const side = sideOf(code);
  if (side === null) return null;
  return side === "debit" ? mnAmt : -mnAmt + 0;
}

/** 잔액(차변−대변) → 정상 방향 금액(보이기용). 방향을 모르면 null. */
export function naturalAmount(code: string, balance: number): number | null {
  const side = sideOf(code);
  if (side === null) return null;
  return side === "debit" ? balance : -balance + 0;
}

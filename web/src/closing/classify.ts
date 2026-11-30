// 결산용 계정 묶음. 더존 계정코드 앞 3자리 범위(옛 프로그램 credit.py _kind 와 같음).
// 계산 쪽 calc/accounts.ts 는 자산·부채 정도만 나누고, 여기는 유동·비유동, 원가·판관비까지 나눈다.
// 예외: 이름에 '보증금'이 있으면 앞자리가 9여도 비유동자산(예: 96200 임차보증금).

export type Group =
  | "유동자산" | "비유동자산" | "유동부채" | "비유동부채" | "자본"
  | "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용" | "법인세";

const RANGES: [number, number, Group][] = [
  [101, 175, "유동자산"], [176, 250, "비유동자산"], [251, 290, "유동부채"], [291, 330, "비유동부채"],
  [331, 399, "자본"], [401, 450, "매출"], [451, 799, "원가"], [800, 900, "판관비"],
  [901, 930, "영업외수익"], [931, 997, "영업외비용"], [998, 999, "법인세"],
];

export function groupOf(code: string, name = ""): Group | null {
  if (!/^\d{5}$/.test(code)) return null;
  const n = Number(code.slice(0, 3));
  if (n >= 400 && name.includes("보증금")) return "비유동자산";
  for (const [lo, hi, g] of RANGES) if (n >= lo && n <= hi) return g;
  return null;
}

/** 차변이 정상 방향인 묶음(자산·원가·비용). */
export const debitNormal = (g: Group) =>
  g === "유동자산" || g === "비유동자산" || g === "원가" || g === "판관비" || g === "영업외비용" || g === "법인세";

/** 계정 코드 앞 3자리가 목록 중 하나인가. */
export const codeIn = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p));

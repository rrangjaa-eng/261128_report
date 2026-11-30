// 결산용 계정 묶음. 종류(자산·부채·…)는 계산 쪽 calc/accounts.ts kindOf 를 그대로 따르고(한 곳),
// 여기서는 결산에 필요한 만큼만 더 나눈다: 유동·비유동, 원가·판관비·영업외비용, 법인세(998~999).
// 범위(더존 앞 3자리): 자산 101~175 유동 / 176~250·962 비유동, 부채 251~290 유동 / 291~330 비유동,
//   비용 451~799 원가 / 800~900 판관비 / 931~997 영업외비용 / 998~999 법인세(영업외수익 901~930, calc/accounts.ts).
import { kindOf } from "../calc/accounts";

export type Group =
  | "유동자산" | "비유동자산" | "유동부채" | "비유동부채" | "자본"
  | "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용" | "법인세";

export function groupOf(code: string, _name = ""): Group | null {
  const k = kindOf(code);
  if (k === null) return null;
  const n = Number(code.slice(0, 3));
  switch (k) {
    case "자산": return n <= 175 ? "유동자산" : "비유동자산";
    case "부채": return n <= 290 ? "유동부채" : "비유동부채";
    case "자본": case "매출": case "영업외수익": return k;
    case "비용": return n <= 799 ? "원가" : n <= 900 ? "판관비" : n <= 997 ? "영업외비용" : "법인세";
  }
}

/** 차변이 정상 방향인 묶음(자산·원가·비용). */
export const debitNormal = (g: Group) =>
  g === "유동자산" || g === "비유동자산" || g === "원가" || g === "판관비" || g === "영업외비용" || g === "법인세";

/** 계정 코드 앞 3자리가 목록 중 하나인가. */
export const codeIn = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p));

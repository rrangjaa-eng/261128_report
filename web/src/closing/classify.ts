// 결산용 계정 묶음. 종류(자산·부채·…)는 계산 쪽 calc/accounts.ts kindOf 를 그대로 따르고(한 곳),
// 여기서는 결산에 필요한 만큼만 더 나눈다: 유동·비유동, 원가·판관비·영업외비용, 법인세(998~999).
// 범위는 calc/accounts.ts 가정 6(유동·비유동)·plSection(원가·판관비·영업외비용·법인세) 한 곳.
import { isNonCurrentAsset, isNonCurrentLiab, kindOf, plSection } from "../calc/accounts";

export type Group =
  | "유동자산" | "비유동자산" | "유동부채" | "비유동부채" | "자본"
  | "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용" | "법인세";

export function groupOf(code: string, _name = ""): Group | null {
  const k = kindOf(code);
  if (k === null) return null;
  switch (k) {
    case "자산": return isNonCurrentAsset(code) ? "비유동자산" : "유동자산";
    case "부채": return isNonCurrentLiab(code) ? "비유동부채" : "유동부채";
    case "자본": case "매출": case "영업외수익": return k;
    case "비용": return plSection(code) as "원가" | "판관비" | "영업외비용" | "법인세";
  }
}

/** 차변이 정상 방향인 묶음(자산·원가·비용). */
export const debitNormal = (g: Group) =>
  g === "유동자산" || g === "비유동자산" || g === "원가" || g === "판관비" || g === "영업외비용" || g === "법인세";


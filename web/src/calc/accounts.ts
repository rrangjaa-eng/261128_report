// 계정 방향에 관한 가정을 모두 이 파일 한 곳에 둔다.
//
// 가정 1(계정 종류): 위하고(더존) 계정코드 5자리 중 앞 세 자리 범위로 종류를 정한다.
//   101~250 자산, 251~330 부채, 331~400 자본, 401~450 매출, 451~900 비용·원가,
//   901~950 영업외수익, 951~999 영업외비용(비용). 예외: 962 임차보증금은 자산.
//   (2026-11-30 실제 시산표: 208 차량운반구는 자산, 962 임차보증금은 자산 — 첫 자리 규칙은 틀렸음)
// 가정 2(잔액 부호): 계산 안의 잔액은 언제나 "차변 − 대변". 양수면 차변잔액, 음수면 대변잔액.
//   정상 방향(자산·비용 = 차변, 부채·자본·매출·영업외수익 = 대변)은 sideOf 로 쓴다.
//   차감 계정(이름에 '누계액'·'충당금')은 자산이어도 대변.
// 가정 3(초기이월 mn_amt 부호): mn_amt 는 그 계정의 정상 방향 잔액으로 적혀 있다.
//   (2026-11-30 실제 자료: 부호를 뒤집어야 맞는 계정은 종류를 잘못 본 208 하나뿐이었음)
// 가정 4(세목): 위하고 시산표는 앞 세 자리 묶음(예: 64300)에 세목(64301~)을 합쳐 보인다. 대사는 groupOf 로 묶어서 한다.

export type Kind = "자산" | "부채" | "자본" | "매출" | "비용" | "영업외수익";
export type Side = "debit" | "credit";

const ASSET_EXTRA = new Set(["962"]); // 9로 시작하지만 자산(임차보증금)

/** 5자리 계정코드 → 앞 세 자리 묶음. 5자리가 아니면 null. */
export function groupOf(code: string): string | null {
  return /^\d{5}$/.test(code) ? code.slice(0, 3) : null;
}

/** 5자리 계정코드 → 종류. 모르면 null. */
export function kindOf(code: string): Kind | null {
  const g = groupOf(code);
  if (g === null) return null;
  if (ASSET_EXTRA.has(g)) return "자산";
  const n = Number(g);
  if (n >= 101 && n <= 250) return "자산";
  if (n >= 251 && n <= 330) return "부채";
  if (n >= 331 && n <= 400) return "자본";
  if (n >= 401 && n <= 450) return "매출";
  if (n >= 451 && n <= 900) return "비용";
  if (n >= 901 && n <= 950) return "영업외수익";
  if (n >= 951 && n <= 999) return "비용";
  return null;
}

const isContra = (name?: string) => !!name && /누계액|충당금/.test(name);

/** 계정의 정상 방향. 자산·비용 = 차변(차감 계정은 대변), 부채·자본·매출·영업외수익 = 대변, 모르면 null. */
export function sideOf(code: string, name?: string): Side | null {
  const k = kindOf(code);
  if (k === null) return null;
  if (k === "자산" && isContra(name)) return "credit";
  return k === "자산" || k === "비용" ? "debit" : "credit";
}

/** 초기이월 mn_amt → 잔액(차변−대변). 가정 3. 방향을 모르면 null. */
export function openingToBalance(code: string, mnAmt: number, name?: string): number | null {
  const side = sideOf(code, name);
  if (side === null) return null;
  return side === "debit" ? mnAmt : -mnAmt + 0;
}

/** 잔액(차변−대변) → 정상 방향 금액(보이기용). 방향을 모르면 null. */
export function naturalAmount(code: string, balance: number, name?: string): number | null {
  const side = sideOf(code, name);
  if (side === null) return null;
  return side === "debit" ? balance : -balance + 0;
}

// 가정 5(계산용 묶음): 앞 세 자리로 정한다(세목 xxx01~ 도 상위 묶음에 들어감). 위하고 기본 계정표 기준.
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
  const p = groupOf(code);
  return p !== null && (ACCOUNT_ASSUMPTIONS[g].prefixes as readonly string[]).includes(p);
}
export const isRevenue = (code: string) => kindOf(code) === "매출";
/** 비용 계정(원가·판관비·영업외비용). */
export const isExpense = (code: string) => kindOf(code) === "비용";
/** 원가: 451~799 이거나, 451~900 비용 계정 이름에 '(도)'(도급원가 표기). 가정. */
export function isCost(code: string, name: string): boolean {
  const p = Number(groupOf(code));
  return p >= 451 && (p <= 799 || (p <= 900 && name.includes("(도)")));
}
/** 손익 구분: 매출·원가·판관비(801~900)·영업외수익·영업외비용(951~). 세목은 상위 묶음을 따른다. */
export type PLSection = "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용";
export function plSection(code: string, name = ""): PLSection | null {
  const k = kindOf(code);
  if (k === "매출" || k === "영업외수익") return k;
  if (k !== "비용") return null;
  if (isCost(code, name)) return "원가";
  return Number(groupOf(code)) <= 900 ? "판관비" : "영업외비용";
}

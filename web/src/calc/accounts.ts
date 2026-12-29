// 계정 방향에 관한 가정을 모두 이 파일 한 곳에 둔다.
//
// 가정 1(계정 종류): 위하고(더존) 계정코드 5자리 중 앞 세 자리 범위로 종류를 정한다.
//   101~250 자산, 251~330 부채, 331~400 자본, 401~450 매출, 451~900 비용·원가,
//   901~930 영업외수익, 931~999 영업외비용(비용, 998~999 법인세 포함). 예외: 962 임차보증금은 자산.
//   (2026-11-30 실제 시산표: 208 차량운반구는 자산, 962 임차보증금은 자산 — 첫 자리 규칙은 틀렸음)
//   (영업외 경계 930/931: 예전 프로그램이 실제 장부로 쓰던 값 — 931 이자비용·960 잡손실이 영업외비용, 901·922·930 이 영업외수익.
//    ceo_report/convert.py nonop_*_codes, credit.py 범위. 예전 이 파일의 950/951 경계는 931 이자비용을 수익으로 셌음.)
// 가정 2(잔액 부호): 계산 안의 잔액은 언제나 "차변 − 대변". 양수면 차변잔액, 음수면 대변잔액.
//   정상 방향(자산·비용 = 차변, 부채·자본·매출·영업외수익 = 대변)은 sideOf 로 쓴다.
//   차감 계정(CONTRA_CODES: 대손충당금·감가상각누계액 코드)은 자산이어도 대변. 이름은 보지 않는다.
// 가정 3(초기이월 mn_amt 부호): mn_amt 는 그 계정의 정상 방향 잔액으로 적혀 있다.
//   (2026-11-30 실제 자료: 부호를 뒤집어야 맞는 계정은 종류를 잘못 본 208 하나뿐이었음)
// 가정 4(세목): 위하고 시산표는 앞 세 자리 묶음(예: 64300)에 세목(64301~)을 합쳐 보인다. 대사는 groupOf 로 묶어서 한다.

export type Kind = "자산" | "부채" | "자본" | "매출" | "비용" | "영업외수익";
export type Side = "debit" | "credit";

const ASSET_EXTRA = new Set(["962"]); // 9로 시작하지만 자산(임차보증금)

// 한 번 다시 계산할 때 장부 줄마다 수백만 번 불려(2026-12-16 점검 실측 약 440만 번) 계정코드별로 한 번만 가린다. 코드 가짓수는 수백 개.
const groupMemo = new Map<string, string | null>();
/** 5자리 계정코드 → 앞 세 자리 묶음. 5자리가 아니면 null. */
export function groupOf(code: string): string | null {
  let g = groupMemo.get(code);
  if (g === undefined) { g = /^\d{5}$/.test(code) ? code.slice(0, 3) : null; groupMemo.set(code, g); }
  return g;
}
/** 계정 묶음 코드(시산표 위 계정): 앞 세 자리 + 00. 다섯 자리가 아니면 코드 + 00. 비용표·시산표 대조·초기이월 점검이 모두 이것으로 묶는다. */
export const parentCode = (code: string): string => `${groupOf(code) ?? code}00`;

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
  if (n >= 901 && n <= 930) return "영업외수익";
  if (n >= 931 && n <= 999) return "비용";
  return null;
}

// 계정 판단은 계정코드로만 한다(이름은 보이기용). 더존 기본 계정표 앞 세 자리. 회사가 따로 만든 계정은
// accountNameChecks 가 '코드와 이름이 안 맞는 계정'으로 정합성 점검에 띄우므로, 보고 이 표에 더한다.
// 계정 묶음은 이 표 한 곳에만 둔다(땜빵 조사 묶음 3). 다른 파일은 코드 글자("253" 등)를 쓰지 않고 isCode·inAny·codesOf 로 묻는다(accountCodes.test 가 막음).
export const ACCOUNT_CODES = {
  // ── 자산 ──
  cash: { label: "현금·예금", prefixes: ["101", "102", "103"] },
  /** 정기예금·적금: 잔액(현금)에는 넣지 않고, 보통예금과 오간 돈은 들어온·나간 돈에서 빼 따로 보인다(사용자 결정 2026-11-30). */
  deposit: { label: "정기예금·적금", prefixes: ["105"] },
  shortSecurities: { label: "단기매매증권", prefixes: ["107"] },
  receivable: { label: "외상매출금", prefixes: ["108"] },
  notesReceivable: { label: "받을어음", prefixes: ["110"] },
  shortLoanLent: { label: "단기대여금", prefixes: ["114"] },
  otherReceivable: { label: "미수금", prefixes: ["120"] },
  prepayment: { label: "선급금", prefixes: ["131"] },
  officerLoan: { label: "가지급금", prefixes: ["134"] },
  vatReceivable: { label: "부가세대급금", prefixes: ["135"] },
  prepaidTax: { label: "선납세금", prefixes: ["136"] },
  allowance: { label: "대손충당금", prefixes: ["109", "111", "113", "115", "117", "121", "132"] },
  land: { label: "토지", prefixes: ["201"] },
  building: { label: "건물", prefixes: ["202"] },
  vehicle: { label: "차량운반구", prefixes: ["208"] },
  tools: { label: "공구와기구", prefixes: ["210"] },
  fixtures: { label: "비품", prefixes: ["212"] },
  accumDep: { label: "감가상각누계액", prefixes: ["203", "205", "207", "209", "211", "213"] },
  /** 임차보증금: 232(기타비유동)와 이 회사 장부의 962(9로 시작하지만 자산, ASSET_EXTRA). */
  leaseDeposit: { label: "임차보증금", prefixes: ["232", "962"] },
  // ── 부채 ──
  payable: { label: "외상매입금", prefixes: ["251"] },
  notesPayable: { label: "지급어음", prefixes: ["252"] },
  accrued: { label: "미지급금", prefixes: ["253"] },
  withholding: { label: "예수금", prefixes: ["254"] },
  vatPayable: { label: "부가세예수금", prefixes: ["255"] },
  suspense: { label: "가수금", prefixes: ["257"] },
  advanceReceived: { label: "선수금", prefixes: ["259"] },
  shortLoan: { label: "단기차입금", prefixes: ["260"] },
  taxPayable: { label: "미지급세금", prefixes: ["261"] },
  accruedExpense: { label: "미지급비용", prefixes: ["262"] },
  currentLongDebt: { label: "유동성장기부채", prefixes: ["264"] },
  dividendPayable: { label: "미지급배당금", prefixes: ["265"] },
  bonds: { label: "사채", prefixes: ["291"] },
  longLoan: { label: "장기차입금", prefixes: ["293"] },
  // ── 자본 ──
  capitalStock: { label: "자본금", prefixes: ["331"] },
  legalReserve: { label: "이익준비금", prefixes: ["351"] },
  voluntaryReserve: { label: "임의적립금", prefixes: ["352", "353", "354", "355", "356", "357", "358", "359"] },
  interimDividend: { label: "중간배당금", prefixes: ["372"] },
  retained: { label: "이익잉여금·결손금", prefixes: ["375", "376", "377", "378"] },
  /** 손익(400): 위하고가 손익을 모아 두는 계정. */
  soldCost: { label: "매출원가", prefixes: ["451", "452", "453", "454", "455", "456", "457", "458", "459"] },
  plSummary: { label: "손익", prefixes: ["400"] },
  // ── 비용 ── 원가(5·6·7xx)와 판관비(8xx)가 끝 두 자리를 같이 쓴다(813 접대비 ↔ 613 접대비(도)).
  // 급여(801~806·808)는 쓰임이 갈려 넷으로 나눈다. 묶어 쓸 때는 SALARY, 직원 인건비는 STAFF_WAGE.
  officerPay: { label: "임원급여", prefixes: ["801"] },
  staffPay: { label: "직원급여", prefixes: ["802"] },
  staffOtherPay: { label: "상여금·제수당·잡급", prefixes: ["803", "804", "805"] },
  retirePay: { label: "퇴직급여", prefixes: ["806", "808"] },
  entertain: { label: "접대비(기업업무추진비)", prefixes: ["513", "613", "713", "813"] },
  /** 계절 비용: 수도광열비·전력비·세금과공과(직전 달 실제로 예상, recurring.ts). */
  utilities: { label: "수도광열비·전력비·세금과공과", prefixes: ["815", "816", "817"] },
  // 감가상각비는 원가 묶음마다 끝 두 자리 18(518 제조·618 도급·668 보관·718 분양·768 운송)과 판관비 818.
  depreciation: { label: "감가상각비", prefixes: ["518", "618", "668", "718", "768", "818"] },
  badDebtCost: { label: "대손상각비", prefixes: ["835"] },
  rent: { label: "지급임차료", prefixes: ["819"] },
  insurance: { label: "보험료", prefixes: ["821"] },
  vehicleCost: { label: "차량유지비", prefixes: ["522", "622", "722", "822"] },
  rnd: { label: "경상연구개발비", prefixes: ["523", "623", "723", "823"] },
  // ── 영업외 ──
  interestIncome: { label: "이자수익", prefixes: ["901"] },
  dividendIncome: { label: "배당금수익", prefixes: ["903"] },
  subsidy: { label: "정부지원금수익", prefixes: ["922"] },
  interestExpense: { label: "이자비용", prefixes: ["931"] },
  donation: { label: "기부금", prefixes: ["933"] },
} as const;
export type CodeSet = keyof typeof ACCOUNT_CODES;
/** 계정코드(5자리, 또는 앞 세 자리) → 앞 세 자리. 아니면 null. */
const prefixOf = (code: string): string | null => groupOf(code) ?? (/^\d{3}$/.test(code) ? code : null);
// 코드마다 드는 묶음도 한 번만 가린다(groupMemo 와 같은 까닭: 장부 줄마다 묶음을 물어 한 번 열 때 수백만 번 불림).
const setsMemo = new Map<string, ReadonlySet<CodeSet>>();
function setsOf(code: string): ReadonlySet<CodeSet> {
  const p = prefixOf(code);
  const v = new Set((Object.keys(ACCOUNT_CODES) as CodeSet[]).filter((s) => p !== null && (ACCOUNT_CODES[s].prefixes as readonly string[]).includes(p)));
  setsMemo.set(code, v);
  return v;
}
export const isCode = (code: string, set: CodeSet): boolean => (setsMemo.get(code) ?? setsOf(code)).has(set);
/** 여러 묶음 중 하나에 드는지. */
export const inAny = (code: string, sets: readonly CodeSet[]): boolean => sets.some((s) => isCode(code, s));
/** 결산표에 한 줄씩 늘어놓을 때의 계정 이름: 외상매출금 계정은 장부 이름이 달라도 외상매출금임을 적고(「외상매출금(수입수수료미수금)」),
 *  같은 이름이 둘이면 구분(sec: 원가·판관비)으로 가르고(「행사진행비(판관비)」), 구분이 없거나 같으면 코드 앞 세 자리를 붙인다(「퇴직급여(806)」).
 *  대표 연간 보고 붙임·결산 손익계산서·계정별 비용·경영 살핌이 모두 이것을 쓴다(문제 분석 5-14). */
export function rowNames(rows: readonly { code: string; name: string; sec?: string }[]): string[] {
  const ar = ACCOUNT_CODES.receivable.label;
  const count = (k: (r: (typeof rows)[number]) => string) => { const m = new Map<string, number>(); for (const r of rows) m.set(k(r), (m.get(k(r)) ?? 0) + 1); return m; };
  const byName = count((r) => r.name), bySec = count((r) => `${r.name}|${r.sec ?? ""}`);
  return rows.map((r) => {
    if (isCode(r.code, "receivable") && !r.name.includes(ar)) return `${ar}(${r.name})`;
    if (byName.get(r.name)! < 2) return r.name;
    const code = bySec.get(`${r.name}|${r.sec ?? ""}`)! < 2 ? "" : r.code.slice(0, 3);
    return `${r.name}(${[r.sec, code].filter(Boolean).join(" ")})`;
  });
}
/** 결산 때 한 해 몫을 한 번 넣는 비용(감가상각비·대손상각비): 매달 되풀이로 보지 않고, 결산이 한 해 금액을 따로 넣는다(사용자 2026-12-28 「대손상각비도 감가상각비처럼」).
 *  연말 예상의 남은 판관비(closing/remaining.ts)와 계정별 연말 예상(costs/table.ts)이 함께 묻는다. */
export const isYearEndCost = (code: string): boolean => inAny(code, ["depreciation", "badDebtCost"]);
/** 묶음들의 앞 세 자리(표·초기이월 행을 고를 때). */
export const codesOf = (sets: readonly CodeSet[]): string[] => sets.flatMap((s) => ACCOUNT_CODES[s].prefixes as readonly string[]);

// 함께 쓰는 묶음(여러 화면이 같은 뜻으로 쓰는 것만).
/** 매출채권: 외상매출금·받을어음·미수금. */
export const TRADE_RECEIVABLE: readonly CodeSet[] = ["receivable", "notesReceivable", "otherReceivable"];
/** 차입금: 단기차입금·유동성장기부채·사채·장기차입금. */
export const LOANS: readonly CodeSet[] = ["shortLoan", "currentLongDebt", "bonds", "longLoan"];
/** 장기 차입: 사채·장기차입금. */
export const LONG_LOANS: readonly CodeSet[] = ["bonds", "longLoan"];
/** 갚을 돈(거래처별): 외상매입금·미지급금·미지급비용. */
export const PAYABLES: readonly CodeSet[] = ["payable", "accrued", "accruedExpense"];
/** 외상 채무(거래처별 잔액·자금계획 이음): 외상매입금·미지급금. 미지급비용(262)은 넣지 않는다. */
export const TRADE_PAYABLES: readonly CodeSet[] = ["payable", "accrued"];
/** 미지급금·미지급비용(253·262): 카드·급여·보수·업체 대금처럼 비용을 먼저 세우고 나중에 내는 것. */
export const OWED: readonly CodeSet[] = ["accrued", "accruedExpense"];
/** 거래처에 줄 채무 원전표(외상매입금·지급어음·미지급금 251~253): 미지급 근거 서랍이 쓴다. 미지급비용(262)은 넣지 않는다. */
export const AP_LINES: readonly CodeSet[] = ["payable", "notesPayable", "accrued"];
/** 급여·상여·퇴직급여(801~806·808). */
export const SALARY: readonly CodeSet[] = ["officerPay", "staffPay", "staffOtherPay", "retirePay"];
/** 직원 인건비(직원급여·상여·제수당·잡급 802~805). 임원급여(801)는 뺀다: 결산 팀 예산 인건비·고용 공제 인원이 함께 쓴다. */
export const STAFF_WAGE: readonly CodeSet[] = ["staffPay", "staffOtherPay"];
/** 임원·직원 급여(801·802): 주주·임원 화면의 사람별 지급액. */
export const OFFICER_STAFF_PAY: readonly CodeSet[] = ["officerPay", "staffPay"];
const isContra = (code: string) => isCode(code, "allowance") || isCode(code, "accumDep");

/** 계정의 정상 방향. 자산·비용 = 차변(차감 계정은 대변), 부채·자본·매출·영업외수익 = 대변, 모르면 null. name 은 쓰지 않음(호출 호환용). */
export function sideOf(code: string, _name?: string): Side | null {
  const k = kindOf(code);
  if (k === null) return null;
  if (k === "자산" && isContra(code)) return "credit";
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

// 가정 5(계산용 묶음): 앞 세 자리로 정한다(세목 xxx01~ 도 상위 묶음에 들어감). 위하고 기본 계정표 기준. 묶음은 ACCOUNT_CODES 한 표.
export type Group = CodeSet;
export const inGroup = (code: string, g: Group): boolean => isCode(code, g);
export const isRevenue = (code: string) => kindOf(code) === "매출";
/** 비용 계정(원가·판관비·영업외비용). */
export const isExpense = (code: string) => kindOf(code) === "비용";
/** 원가: 451~799(5xx 제조·6xx 도급(이름 끝 '(도)')·7xx 분양). 코드로만. name 은 쓰지 않음(호출 호환용). */
export function isCost(code: string, _name = ""): boolean {
  const p = Number(groupOf(code));
  return p >= 451 && p <= 799;
}
/** 손익 구분: 매출·원가·판관비(801~900)·영업외수익(901~930)·영업외비용(931~997)·법인세(998~999). 세목은 상위 묶음을 따른다. */
export type PLSection = "매출" | "원가" | "판관비" | "영업외수익" | "영업외비용" | "법인세";
export function plSection(code: string, _name = ""): PLSection | null {
  const k = kindOf(code);
  if (k === "매출" || k === "영업외수익") return k;
  if (k !== "비용") return null;
  if (isCost(code)) return "원가";
  const n = Number(groupOf(code));
  return n <= 900 ? "판관비" : n <= 997 ? "영업외비용" : "법인세";
}

// 가정 6(유동·비유동, 더존 앞 세 자리): 자산 101~175 유동 / 176~ 비유동(962 임차보증금 포함), 부채 251~290 유동 / 291~ 비유동.
//   유형·무형·기타비유동(2xx)은 201~250. 결산표(closing/classify.ts)·현금흐름표(closing/cashstmt.ts)·투자 공제(closing/credits.ts)가 함께 쓴다.
/** 비유동자산(176~, 962 포함). */
export function isNonCurrentAsset(code: string): boolean {
  return kindOf(code) === "자산" && Number(groupOf(code)) >= 176;
}
/** 재고자산(146~175: 상품·원재료·재공품·진행중행사 등). */
export function isInventory(code: string): boolean {
  const n = Number(groupOf(code));
  return kindOf(code) === "자산" && n >= 146 && n <= 175;
}
/** 비유동부채(291~). */
export function isNonCurrentLiab(code: string): boolean {
  return kindOf(code) === "부채" && Number(groupOf(code)) >= 291;
}
/** 유형·무형·기타비유동 자산(201~250, 차감 계정 포함). 962 임차보증금은 넣지 않는다. */
export function isFixedAsset(code: string): boolean {
  const n = Number(groupOf(code));
  return kindOf(code) === "자산" && n >= 201 && n <= 250;
}

// ── 코드와 이름이 안 맞는 계정(정합성 점검에 보임) ─────────────────
// 계산은 코드만 쓰고, 이 점검은 "코드표가 이 회사 계정과 맞나"를 사람이 보게 하려고 이름을 본다(계산에는 안 씀).
const NAME_HINTS: { set: CodeSet | "cost"; re: RegExp }[] = [
  { set: "allowance", re: /대손충당금/ },
  { set: "accumDep", re: /감가상각누계액|상각누계액/ },
  { set: "officerLoan", re: /가지급금/ },
  { set: "vehicle", re: /차량운반구/ },
  { set: "legalReserve", re: /이익준비금/ },
  { set: "retained", re: /이익잉여금|결손금/ },
  { set: "entertain", re: /접대비|기업업무추진비/ },
  { set: "vehicleCost", re: /차량유지비/ },
  { set: "rnd", re: /연구개발비|경상연구/ },
  { set: "dividendIncome", re: /배당금수익/ },
  { set: "donation", re: /기부금/ },
  { set: "interestExpense", re: /이자비용/ },
  { set: "cost", re: /\(도\)/ },
];
const inSet = (code: string, set: CodeSet | "cost") => (set === "cost" ? isCost(code) : isCode(code, set));
const labelOf = (set: CodeSet | "cost") => (set === "cost" ? "원가(451~799)" : ACCOUNT_CODES[set].label);

export interface NameCheck { code: string; name: string; problem: string }
/** 계정(코드·이름) 목록 → 코드표와 이름이 엇갈리는 계정. 이름이 '충당금'인데 코드가 차감 계정 표에 없거나, 코드는 표에 있는데 이름이 다른 것. */
export function accountNameChecks(accounts: { code: string; name: string }[]): NameCheck[] {
  const out: NameCheck[] = [];
  const seen = new Set<string>();
  for (const { code, name } of accounts) {
    if (!groupOf(code) || seen.has(code)) continue;
    seen.add(code);
    for (const h of NAME_HINTS) {
      const byName = h.re.test(name), byCode = inSet(code, h.set);
      if (byName && !byCode) out.push({ code, name, problem: `이름은 ${labelOf(h.set)}인데 코드가 그 표에 없음 — 계산은 코드대로 함` });
      // 세목(xxx01~)은 이름이 자유라 '코드는 표에 있는데 이름이 다름'은 묶음 계정(xxx00)만 본다.
      else if (!byName && byCode && h.set !== "cost" && code.endsWith("00") && name) out.push({ code, name, problem: `코드는 ${labelOf(h.set)} 표에 있는데 이름이 다름` });
    }
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * 초기이월(전기 말 잔액)에는 자산·부채·자본 계정만 있다. 코드 범위로는 손익(매출·비용·영업외수익)인데 초기이월에 잔액이 있는 계정은
 * 실제로는 자산·부채일 가능성이 크다(예: 962 임차보증금처럼 9로 시작하는 자산). 그대로 두면 그 계정에 넣은 돈이 비용·수익으로 세어진다.
 * 계산은 바꾸지 않고 정합성 점검에 띄운다 — 보고 kindOf 의 예외(ASSET_EXTRA)에 더한다.
 */
export function openingKindChecks(opening: { account: string; name: string; amount: number }[]): NameCheck[] {
  const out: NameCheck[] = [];
  const seen = new Set<string>();
  for (const o of opening) {
    const k = kindOf(o.account);
    if (o.amount === 0 || seen.has(o.account) || (k !== "매출" && k !== "비용" && k !== "영업외수익")) continue;
    seen.add(o.account);
    out.push({ code: o.account, name: o.name, problem: `초기이월에 잔액이 있는데 코드 범위로는 ${k} 계정 — 자산·부채라면 이 계정 금액이 손익에 잘못 들어감(계정 종류 확인)` });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}


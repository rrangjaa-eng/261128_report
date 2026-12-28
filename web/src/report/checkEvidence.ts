// 점검마다 근거(2026-12-08 사용자: 「앞으로 점검건은 전부 근거를 누르면 화면에서 볼 수 있게」).
// 계산 모듈이 준 근거(facts·tables)에 「견준 것」과 「쓴 자료(이름·행 수·받은 때)」를 붙인다.
// 새 점검이 여기 규칙에 없으면 「견준 것」이 비어 checkEvidence.test 가 막는다.
import { linesOf } from "../calc/how";
import type { Evidence } from "../calc/checks";
import type { Captures } from "../localstore";
import type { Check } from "./model";
import { heldCheck, isCollectCheck } from "./checkActs";
import { AR_DAYS } from "../calc/inflow";
import { ALL_SOURCES } from "../view";
import { COLLECT_GROUPS, REPORTS, useText } from "../collectPlan";
import { seoulWhen } from "../calc/util";
import { dataParts, receivedAt } from "../profile";
import { cnt } from "../calc/money";
import { heldFor, type Hold, type SourceId } from "../calc/freshness";

/** at = 자료 표(dataSheet.ts)에서 이 점검을 보일 받는 묶음(collectPlan key). 없으면 첫 자료(src[0])의 묶음, null = 자료 하나로 가를 수 없음. */
interface Rule { test: RegExp; how: string; src: string[]; at?: string | null }
const J = "wehago_journal", JP = "wehago_journal_prev", TB = "wehago_trial_balance", TBP = "wehago_trial_balance_prev", PL = "wehago_plan", PLD = "wehago_plan_detail";
// 지급요청·프로젝트는 올해 ± 1년 목록(확장 0.11.19)을 함께 쓴다.
const IP = "intranet_projects", IPN = "intranet_projects_next", IPP = "intranet_projects_prev", PAY = "intranet_payments", PAYD = "intranet_payment_details", OP = "wehago_opening", LO = "wehago_loans";
const PAYS = [PAY, "intranet_payments_prev", "intranet_payments_next"];

// 위에서부터 처음 맞는 규칙 하나(제목은 화면 점검 목록의 title 그대로).
export const RULES: Rule[] = [
  { test: /^위하고 시산표와 매출·비용·이익/, how: "분개장으로 계산한 올해 매출·비용·이익 ↔ 위하고 합계잔액시산표의 같은 항목", src: [J, TB] },
  { test: /^시산표와 계정 잔액/, how: "분개장 + 초기이월로 계산한 계정별 잔액 ↔ 위하고 합계잔액시산표 계정 잔액", src: [J, OP, TB] },
  { test: /^전표 차변·대변 합/, how: "전표마다 차변 합 ↔ 대변 합", src: [J] },
  { test: /^수집 행 수/, how: "자료마다 받은 행 수 ↔ 위하고·인트라넷 화면이 알려 준 전체 행 수", src: [] },
  { test: /^분개장 최신 여부/, how: "분개장 마지막 전표일·받은 때 ↔ 오늘", src: [J] },
  { test: /^팀별 매출 합/, how: "팀(부서 코드)별 매출 합 ↔ 분개장 매출 전체", src: [J] },
  { test: /^팀별 이익 합/, how: "팀(부서 코드)별 이익 합 ↔ 분개장 손익 전체", src: [J] },
  { test: /^프로젝트별 원가·매출 합/, how: "프로젝트별 매출·원가 합 ↔ 분개장 매출·원가 전체", src: [J] },
  { test: /^거래처별 미수 합/, how: "거래처별 미수 합 ↔ 외상매출금 계정 잔액", src: [J, OP, JP] },
  { test: /^자금계획·지급 요청·실제 출금 대조/, how: "지급 요청 ↔ 위하고 자금계획 ↔ 장부 출금 전표", src: [...PAYS, PL, PLD, J] },
  { test: /^지급 요청 거래처 코드 검색/, how: "지급 요청 거래처 이름 ↔ 분개장·자금계획의 위하고 거래처(코드)", src: [...PAYS, J, PL] },
  { test: /^중복 입력 의심 전표/, how: "같은 날·같은 거래처·같은 금액인데 전표번호가 다른 전표", src: [J] },
  { test: /^장부의 미지급 채무 · 자금계획에 없음/, how: "거래처별 미지급 잔액(분개장) ↔ 아직 안 끝난 자금계획 지급", src: [J, JP, OP, PL, PLD], at: "plan" },
  { test: /^입금까지 걸린 날/, how: `거래처별 매출일 → 실제 입금일 ↔ 가정(매출일 + ${AR_DAYS}일)`, src: [J, JP] },
  { test: /^작년 분개장/, how: "작년 분개장이 1~12월 모두 들어왔는지(달별 전표 수)", src: [JP] },
  { test: /^작년 말 잔액과 올해 초기이월/, how: "작년 말 시산표 계정 잔액·작년 분개장의 거래처별 합 ↔ 올해 초기이월", src: [TBP, JP, OP] },
  { test: /^중복 행/, how: "받은 자료 안에서 똑같은 행", src: [J, PL, ...PAYS, IP], at: null },
  { test: /^읽기 실패 행/, how: "날짜·금액을 읽지 못해 계산에서 빠진 행", src: [J, PL, ...PAYS], at: null },
  { test: /^계정코드 표와 이름/, how: "분개장 계정코드 ↔ 계정 코드 표의 이름", src: [J, TB] },
  { test: /^잇는 키 · 차입금현황/, how: "차입금현황 대출 ↔ 분개장 차입금 거래처(코드)", src: [LO, J, JP] },
  { test: /^잇는 키 · 거래처별초기이월/, how: "거래처별 초기이월 행 ↔ 거래처코드", src: [OP, JP] },
  { test: /^잇는 키 · 자금계획/, how: "자금계획 줄 ↔ 분개장(원전표·거래처코드)", src: [PL, PLD, J] },
  { test: /^잇는 키 · 지급 요청/, how: "지급 요청 ↔ 인트라넷 프로젝트(프로젝트 번호)·금액 읽기", src: [...PAYS, IP] },
  { test: /^잇는 키 · .*→ 예전 인트라넷/, how: "분개장 프로젝트 ↔ 직접 올린 예전 인트라넷 목록", src: [J], at: null },
  { test: /^잇는 키 · .*인트라넷/, how: "분개장 프로젝트 코드 ↔ 인트라넷 프로젝트(지금·예전)", src: [J, IP, IPN, IPP], at: "proj" },
  { test: /^잇는 키 · /, how: "분개장 행 ↔ 코드(거래처·프로젝트·부서)", src: [J] },
  { test: /^예전 인트라넷/, how: "예전 인트라넷 프로젝트 매출 ↔ 장부 프로젝트 매출", src: [J], at: null },
  { test: /^내년 인트라넷 목록/, how: "내년 목록으로 받은 프로젝트 ↔ 올해 목록", src: [IP, IPN, IPP], at: "projnext" },
  { test: /^지급 요청 · 같은 견적 번호 두 줄/, how: "같은 견적 번호(quo_num) 지급요청 줄끼리 금액·거래처·프로젝트·지급요청일", src: [...PAYS] },
  { test: /^빠진 행 · .*지급 요청/, how: "목록 번호 1 ~ 가장 큰 번호 ↔ 받은 행 번호", src: [...PAYS] },
  { test: /^빠진 행 · .*내년/, how: "목록 번호 1 ~ 가장 큰 번호 ↔ 받은 행 번호", src: [IPN] },
  { test: /^빠진 행 · /, how: "목록 번호 1 ~ 가장 큰 번호 ↔ 받은 행 번호", src: [IP, IPP] },
  { test: /^지급 요청 · 원장 금액과 다름/, how: "같은 건(거래처코드·프로젝트 코드)의 지급요청서 금액 ↔ 자금계획(원장) 금액", src: [...PAYS, PL, PLD] },
  { test: /^지급 요청 · 출금 전표를 코드·날짜로 정함/, how: "같은 거래처·같은 금액 출금 전표가 여럿일 때 프로젝트 코드·지급요청일로 하나를 고름", src: [...PAYS, J] },
  { test: /^대표 승인 완료된 지급 요청 · 장부에서 미확인/, how: "대표 승인 끝난 지급 요청 ↔ 장부 출금 전표", src: [...PAYS, J] },
  { test: /^지급 요청 · 처음 보는 승인 글자/, how: "지급 요청 결재 칸 글자 ↔ 알고 있는 승인 글자", src: [...PAYS] },
  { test: /^대표 승인 완료된 지급 요청 · 자금계획에 남음/, how: "대표 승인 끝난 지급 요청 ↔ 아직 남은 자금계획 지급", src: [...PAYS, PL] },
  { test: /^지난 지급 요청 · 출금 미확인/, how: "지급요청일이 지난 요청 ↔ 장부 출금 전표", src: [...PAYS, J] },
  { test: /^지급 요청 · 연도 바로잡음/, how: "지급요청일 연도 ↔ 같은 행의 등록일", src: [...PAYS] },
  { test: /^행사 끝났는데 장부에 전표 없음/, how: "행사 뒤 30일이 지난 프로젝트 코드 ↔ 분개장 매출·원가 전표", src: [J, JP, IP] },
  { test: /^마이너스로 \d+일 넘게 남은 채무/, how: "거래처별 미지급금·미지급비용·예수금 잔액(초기이월 + 전표)이 0보다 작아진 날 ↔ 장부일", src: [J, JP, OP] },
  { test: /^\d+일 넘게 원가로 안 바뀐 선급금/, how: "선급금 전표 ↔ 같은 거래처의 원가 대체 전표, 낸 날·행사 끝난 날 ↔ 장부일", src: [J, JP, IP] },
  { test: /^지급 요청 · 날짜 확인 필요/, how: "지급요청일 글자 ↔ 날짜로 읽을 수 있는지", src: [...PAYS] },
  { test: /^지급 요청 상세/, how: "지급 요청 목록 ↔ 지급 요청 상세", src: [...PAYS, PAYD] },
  { test: /^0원 자금계획 행/, how: "자금계획 행 중 입금·출금 금액이 없는 행", src: [PL] },
  { test: /^겹쳐 받은 행/, how: "기간이 겹치게 받은 자료의 같은 행", src: [J, PL] },
  { test: /^지난 자금계획 지급 · 기납부분 제외/, how: "예정일이 지난 자금계획 지급 ↔ 장부에서 이미 지급한 전표", src: [PL, J] },
  { test: /^직접 정한 것/, how: "본인이 점검에서 직접 정한 것(거래처 잇기·짝·금액 확인·확인함)", src: [] },
  { test: /^지켜보는 중·판단 못 함/, how: "거래처·프로젝트·지급 요청마다 장부 ↔ 인트라넷·자금계획(판단 규칙: 기다리는 기간·기준일)", src: [J, IP, ...PAYS], at: null },
  { test: /^시스템이 스스로 끝낸 것/, how: "지급 요청 거래처 ↔ 같은 프로젝트·같은 금액의 장부 원가, 인트라넷 승인 ↔ 프로젝트 차이의 원인", src: [J, PL], at: null },
  { test: /^같은 건 두 번/, how: "같은 건이 한 표에 두 번 들어갔는지(표마다)", src: [] },
];

const fmtAt = (iso: string) => {
  const w = iso ? seoulWhen(iso) : null;
  return w === null ? "" : w + " 받음";
};
/** 자료 한 줄: 「위하고 분개장 · 12,345행 · 12월 8일 09:10 받음」. 없으면 「… · 받은 자료 없음」. */
export function sourceLine(c: Captures, key: string): string {
  const name = c[key]?.label || ALL_SOURCES[key] || key;
  const parts = dataParts(c[key]).map(([, p]) => p);
  if (!parts.length) return `${name} · 받은 자료 없음`;
  const rows = parts.reduce((t, p) => t + (p.rows?.length ?? 0), 0);
  const at = receivedAt(c[key]);
  return [name, `${cnt(rows)}행`, fmtAt(at)].filter(Boolean).join(" · ");
}

export const ruleOf = (title: string) => RULES.find((r) => r.test.test(title));
/** 점검이 말하는 자료의 받는 묶음(collectPlan key). null = 자료 하나로 가를 수 없음. */
export function groupOf(title: string): string | null {
  const r = ruleOf(title);
  return r?.at !== undefined ? r.at : COLLECT_GROUPS.find((g) => g.sources.includes(r?.src[0] ?? ""))?.key ?? null;
}

/** 점검이 닿는 보고: 받는 묶음 하나로 가를 수 있으면 그 묶음의 것, 아니면 쓰는 자료들의 것을 합친다(자료 하나로 가를 수 없는 점검은 모든 보고). */
export function reachOf(title: string): string {
  const key = groupOf(title), src = ruleOf(title)?.src ?? [], gs = COLLECT_GROUPS.filter((g) => (key ? g.key === key : g.sources.some((s) => src.includes(s))));
  const use = REPORTS.map((r) => r.id).filter((id) => !gs.length || gs.some((g) => g.use.includes(id)));
  return useText({ use: use.length ? use : ["closing"] });
}

/** 자료 이름 → 오래됨을 보는 자료(freshness.ts). 해마다 한 번 받는 자료(작년 분개장·초기이월 등)는 날수로 보지 않는다. */
const AGED: Record<string, SourceId> = { [J]: "book", [PL]: "plan", [PLD]: "plan", [PAY]: "requests", [IP]: "projects" };
/** 기대는 자료가 보류된 점검: 맞지 않는다고 하지 않고 「미확인」으로 두고 까닭을 단다. 줄·자세한 글(확인함 값)은 그대로.
 *  자료마다 보류한 점검 수·처리할 건수를 단 holds 를 돌려준다(첫 화면 보류 줄이 숨긴 줄의 수를 말하게). */
export function holdChecks(checks: Check[], holds: readonly Hold[]): Hold[] {
  const by = new Map(holds.map((h) => [h, { checks: 0, rows: 0 }]));
  for (const k of checks) {
    const r = ruleOf(k.title);
    if (!r || isCollectCheck(k.title) || k.status === "ok") continue;   // 받은 자료 자체를 보는 점검은 오래돼도 하는 말이 맞다
    const h = heldFor(r.src.flatMap((s) => AGED[s] ?? []), holds);
    if (!h.length) continue;
    k.held = linesOf(...h.map((x) => x.why));
    if (k.status === "fail") k.heldFail = true;
    const rows = (k.rows ?? []).filter((x) => (x._fix || x._seen) && heldCheck(k, x)).length;
    for (const x of h) { const n = by.get(x)!; n.checks++; n.rows += rows; }
    k.status = "unknown";
    k.brief = `판단 보류 · ${h.map((x) => x.name).join("·")} 다시 모으기\n${k.held}`;
  }
  return holds.map((h) => ({ ...h, ...by.get(h)! }));
}

/** 모든 점검에 근거를 붙인다(계산 모듈이 준 것은 그대로 두고 앞에 「견준 것」, 뒤에 쓴 자료). */
export function attachEvidence(checks: Check[], c: Captures): void {
  for (const k of checks) {
    const r = ruleOf(k.title);
    const ev: Evidence = k.evidence ?? { facts: [], tables: [] };
    const has = ev.facts.some(([h]) => h === "견준 것");
    k.evidence = { facts: has || !r ? ev.facts : [["견준 것", r.how], ...ev.facts], tables: ev.tables };
    if (r) k.sources = r.src.filter((s) => s in ALL_SOURCES).map((s) => sourceLine(c, s));
  }
}

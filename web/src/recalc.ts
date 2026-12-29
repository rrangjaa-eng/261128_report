// 「다시 계산」 한 곳(사용자 2026-12-01: "데이터나 값이 업데이트되면 다른 항목들도 실시간으로 바뀌어야").
// 모은 자료, 점검에서 직접 정한 것, 최소 보유현금·팀 목표, 결산 답, 금요일 출금 체크 중 무엇이 바뀌든
// 이 함수 하나를 거쳐 그 값을 쓰는 모든 화면을 같은 값으로 다시 그린다. 화면마다 따로 계산해 어긋나는 일을 막는다.
// 새 메뉴(index.html 의 #page-…)를 만들면 RECALC_PAGES 에 무엇을 다시 그리는지 적어야 한다(recalc.test.ts 가 막음).
import type { Captures } from "./localstore";
import type { CheckFixes } from "./calc/fixes";
import { failed } from "./failNote";
import { pacer } from "./slowly";

/** 무엇이 바뀌었나. data=모은 자료(수집·엑셀 업로드·백업 되살리기), fixes=점검에서 직접 정한 것,
 *  settings=최소 보유현금·팀 목표, closing=결산 질문 답, payouts=금요일 출금 체크,
 *  accounts=거래처 계좌(/api/accounts, 지급 화면이 읽고 고침 — 본인 확인표 거래처 잇기 후보(계좌 일치)에 씀),
 *  worklog=업무일지(읽어 오거나 고침 — 경영 살핌 운영 효율 마가 셈),
 *  notes=경영 살핌에 직접 넣은 칸(WATCH_NOTES, 정부지원금 조건 — 경영 살핌만 씀). */
export type Change = "data" | "fixes" | "settings" | "closing" | "payouts" | "accounts" | "worklog" | "notes";
export const CHANGES: Change[] = ["data", "fixes", "settings", "closing", "payouts", "accounts", "worklog", "notes"];

export interface RecalcCtx { all: Captures; fixes: CheckFixes; change: Change }
export interface Step {
  /** 화면·계산 이름(아래 NEEDS 의 열쇠). */
  name: string;
  run: (ctx: RecalcCtx) => void | Promise<void>;
}

/** 단계마다 어떤 바뀜에 다시 그리나. 값이 영향을 줄 수 없는 것만 뺀다(이유를 적음). */
export const NEEDS: Record<string, Change[]> = {
  "자료": ["data"],                                         // 받은 자료 표: 받은 때·받기
  "맞춰 본 결과": ["data", "fixes", "settings", "payouts", "closing", "accounts"],   // 같은 표의 맞춰 본 결과: 본인 확인표 점검을 읽으므로 그 단계와 같은 때, 그 뒤에
  "지급": ["data", "payouts"],                              // 대량이체: 자금계획 원문 + 금요일 출금 체크
  "업무일지": ["data", "fixes"],                            // 지급요청 사실(직접 넣은 지급요청일)·장부 전표
  "비용표": ["data"],                                       // 분개장·시산표만 씀(정리한 줄은 경영 살핌이 이어 씀)
  "자금계획 변동": ["data"],                                // 자금계획 상세·목록 + 분개장(없어진 줄 구분) + 서버 줄 기록. 직접 정한 값과 무관
  "결산": ["data", "fixes", "settings"],                             // 장부·시산표·초기이월 + 최소 보유현금·팀 목표·차입금 만기(배당 판단·예산) + 점검에서 직접 이은 프로젝트·거래처(fixes). 결산 답은 결산 칸이 스스로 다시 그림
  "본인 확인표": ["data", "fixes", "settings", "payouts", "closing", "accounts"],   // closing: 법인세 납부 일정(결산 칸 연말 어림)이 자금 예상 출금에 듦. accounts: 거래처 잇기 후보(계좌 일치)
  "경영 살핌": ["data", "fixes", "settings", "closing", "worklog", "notes"],   // 비용표 줄 + 결산 남은 달 예상(결산과 같은 바뀜·closing) + 본인 확인표 손익분기 + 업무일지(운영 효율 마) + 직접 넣은 칸(notes)
  "대표 보고": ["data", "fixes", "settings", "payouts", "closing"],
  "현황 숫자": ["data", "fixes", "settings", "payouts", "closing"],
};

/** 쪽(#page-…)마다 다시 그리는 단계 이름. 메뉴가 늘면 여기 적고 main.ts 에 단계를 단다. */
export const RECALC_PAGES: Record<string, string[]> = {
  // 쪽 8개(위 메뉴와의 짝은 shell.ts MENUS). 본인 확인표는 부분마다 오늘 할 일·자금 현황·손익·프로젝트·자료 수집에 나눠 달린다(shell.ts).
  today: ["본인 확인표", "업무일지", "대표 보고", "결산", "현황 숫자"],   // 보고 전 확인표(대표 보고 모델 + 결산의 법인세 예상)와 그 밖의 할 일
  log: ["업무일지"],
  money: ["본인 확인표", "지급", "자금계획 변동"],
  results: ["본인 확인표", "비용표"],
  reports: ["대표 보고"],            // 경영관리 보고는 대표 보고와 같은 모델로 함께 그린다(reportPage.show)
  closing: ["결산"],
  watch: ["비용표", "결산", "본인 확인표", "경영 살핌"],
  data: ["자료", "맞춰 본 결과", "현황 숫자", "본인 확인표"],
};

/** 단계 목록으로 「다시 계산」 함수를 만든다. 여러 번 불려도 차례로(앞 계산이 끝난 뒤) 돌아 서로 덮거나 건너뛰지 않는다.
 *  skip: 이미 스스로 다시 그린 단계(예: 본인 확인표가 직접 정한 것을 저장하며 다시 계산함). */
export function makeRecalc(steps: Step[], get: () => { all: Captures | null; fixes: CheckFixes }) {
  const names = new Set(steps.map((s) => s.name));
  const missing = [...new Set([...Object.values(RECALC_PAGES).flat(), ...Object.keys(NEEDS)])].filter((n) => !names.has(n));
  if (missing.length) throw new Error(`재계산 단계가 빠졌습니다: ${missing.join(", ")}`);
  const unknown = steps.filter((s) => !NEEDS[s.name]).map((s) => s.name);
  if (unknown.length) throw new Error(`언제 다시 그릴지(NEEDS) 정하지 않은 단계: ${unknown.join(", ")}`);
  let chain: Promise<unknown> = Promise.resolve();
  const runOnce = async (change: Change, skip: string[]): Promise<string[]> => {
    const { all, fixes } = get();   // 차례가 왔을 때의 최신 자료·직접 정한 것
    if (!all) return [];
    const ran: string[] = [], rest = pacer();
    for (const s of steps) {
      if (skip.includes(s.name) || !NEEDS[s.name]!.includes(change)) continue;
      try { await s.run({ all, fixes, change }); ran.push(s.name); } catch (e) { failed(`「${s.name}」 화면을 다시 계산하지 못했습니다`)(e); }
      await rest();   // 단계 사이에 메뉴 누름을 먼저 받는다
    }
    return ran;
  };
  /** 돌린 단계 이름을 돌려준다. */
  return (change: Change, skip: string[] = []): Promise<string[]> => {
    const p = chain.then(() => runOnce(change, skip));
    chain = p.catch(() => {});
    return p;
  };
}

// 자료 살펴보기 화면의 HTML. 자료 요약(renderOverview)은 값(금액 등)을 받지 않는다.
import { MOVED_SOURCES } from "./collectPlan";
import type { LastTries } from "./collectRun";
import { escapeHtml as esc } from "./escape";
import type { Summary } from "./profile";
import { seoulWhen } from "./calc/util";
import { cnt, pctT } from "./calc/money";

/** 확장이 모으는 자료(확장 extension/src/lib.js 의 SOURCES 와 같은 순서·이름, 시험이 맞춰 봄). */
export const ALL_SOURCES: Record<string, string> = {
  wehago_journal: "위하고 분개장",
  wehago_journal_prev: "위하고 작년 분개장",
  wehago_plan: "위하고 자금계획(목록)",
  wehago_plan_detail: "위하고 자금계획(상세)",
  wehago_trial_balance: "위하고 합계잔액시산표",
  wehago_trial_balance_prev: "위하고 작년 말 시산표",
  wehago_loans: "위하고 차입금현황",
  wehago_fixed_assets: "위하고 고정자산관리대장",
  wehago_bs: "위하고 재무상태표",
  wehago_surplus: "위하고 이익잉여금처분계산서",
  wehago_opening: "위하고 거래처별초기이월",
  wehago_opening_trade: "위하고 거래처별초기이월(계정별 거래처)",
  wehago_opening_prev: "위하고 작년 거래처별초기이월",
  wehago_opening_trade_prev: "위하고 작년 거래처별초기이월(계정별 거래처)",
  wehago_card: "위하고 신용카드(카드사 매입)",
  wehago_payroll: "위하고 급여 달별 합계", wehago_staff: "위하고 사원별 공제 조건", wehago_biz_income: "위하고 사업소득 달별 합계", wehago_other_income: "위하고 기타소득 달별 합계", wehago_wht_filings: "위하고 원천세 신고 목록",
  intranet_projects: "인트라넷 프로젝트 목록",
  intranet_projects_next: "인트라넷 프로젝트 목록(내년)",
  intranet_projects_prev: "인트라넷 프로젝트 목록(작년)",
  intranet_payments: "인트라넷 지급 요청",
  intranet_payments_next: "인트라넷 지급 요청(내년)",
  intranet_payments_prev: "인트라넷 지급 요청(작년)",
  intranet_payment_details: "인트라넷 지급 요청 상세",
};

export const when = (iso: string) => seoulWhen(iso) ?? "";

const metaOf = (s: Summary) => {
  const meta = [`${cnt(s.rows)}줄`];
  if (s.dateRange) meta.push(`${s.dateRange.from} ~ ${s.dateRange.to}`);
  if (s.updatedAt) meta.push(`${when(s.updatedAt)} 모음`);
  return meta.join(" · ");
};

/** 자료 화면: 자료마다 접힌 한 줄(이름·줄 수·기간·모은 때), 펼치면 칸 표. */
function section(s: Summary) {
  const rows = s.columns.map((c) =>
    `<tr><td>${esc(c.name)}</td><td>${c.kind}</td><td class="n">${pctT(c.filled, 0)}</td></tr>`).join("");
  return `<details class="src-cols" name="src-cols"><summary><b>${esc(s.label)}</b><span class="meta">${esc(metaOf(s))}</span></summary>
<table><thead><tr><th>항목</th><th>종류</th><th class="n">채움</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

/** 정해 둔 자료 전부 + 그 밖에 올린 자료. 따로 받지 않고 해가 바뀔 때 옮겨 두는 자리는 있을 때만(없는 것이 정상이라 「아직 없음」으로 세지 않는다). */
const sourceList = (summaries: Summary[]) => {
  const by = new Map(summaries.map((s) => [s.source, s]));
  const base = Object.entries(ALL_SOURCES).map(([key, label]) => ({ key, label, s: by.get(key) })).filter((x) => x.s || !MOVED_SOURCES.has(x.key));
  // 엑셀로 올린 자료처럼 기본 목록 밖의 것은 있을 때만 뒤에 붙인다.
  const extra = summaries.filter((s) => !Object.hasOwn(ALL_SOURCES, s.source)).map((s) => ({ key: s.source, label: s.label, s }));
  return [...base, ...extra];
};

export function renderOverview(summaries: Summary[]): string {
  const items = sourceList(summaries).map(({ label, s }) => s ? section(s)
    : `<div class="src-cols is-empty"><b>${esc(label)}</b><span class="meta">아직 없음</span></div>`);
  return `<div class="src-grid">${items.join("\n")}</div>`;
}

export interface RunStep { label: string; state: string; note: string }
/** last = 단계마다 마지막으로 받아 본 결과(확장 0.11.47부터). */
export interface RunStatus { running: boolean; stopping?: boolean; finishedAt: string; steps: RunStep[]; last?: LastTries; byAuto?: boolean; auto?: AutoState }
/** 매시간 자동 수집 상태(확장 0.11.48부터, extension/src/autorun.js). ready = 확장이 회사를 기억해 시작할 수 있나. */
export interface AutoState { on: boolean; ready: boolean; last: string; next: string }

/** 수집 중단(사용자 2026-12-08) 뒤 위 줄 한 줄: 끝난 단계는 새 자료, 받던·남은 단계는 예전 자료 그대로. 멈춘 단계가 없으면 빈 글자. */
export function stopNote(steps: RunStep[]): string {
  const stopped = steps.filter((s) => s.state === "멈춤").length;
  if (!stopped) return "";
  const done = steps.filter((s) => s.state === "끝" || s.state === "일부 못 함").length;
  return `수집을 멈췄습니다. ${done ? `끝난 ${done}단계는 새 자료로 바꿨고, ` : ""}나머지 ${stopped}단계는 예전 자료 그대로입니다.`;
}

/** 자료 화면 제목 옆 상태 글: line 은 그 자리에 보이는 짧은 한 줄(60자까지), more 는 까닭·덧붙임. */
export interface Status { line: string; more?: string }
const why = (e: string) => (e ? `까닭: ${e}` : "");
/** 상태 글 모두 한 곳. 새 글도 여기에 짧은 한 줄로 더한다(view.test.ts 가 길이를 막음). */
export const STATUS = {
  linked: { line: "확장 연결됨" } as Status,
  comparing: { line: "내 구글 클라우드에 더 최근 자료가 있는지 견주는 중입니다…" } as Status,
  merged: { line: "다른 PC에서 받은 더 최근 자료를 내 구글 클라우드에서 가져와 보여 줍니다." } as Status,
  noExt: { line: "확장이 없습니다. 아래 「확장 다운로드」로 설치한 뒤 새로고침하세요.", more: "급할 때는 「엑셀 업로드·백업」 탭에서 올리세요." } as Status,
  oldExt: { line: "확장이 예전 것입니다. 아래 「확장 다운로드」로 바꾼 뒤 새로고침하세요." } as Status,
  compareFailed: (e: string): Status => ({ line: "최신 자료를 확인하지 못해 이 PC에 있는 자료로 보여 줍니다. 새로고침해 보세요.", more: `다른 PC에서 받은 자료가 빠졌을 수 있습니다. ${why(e)}`.trim() }),
  uploadsFailed: (e: string): Status => ({ line: "올린 엑셀을 읽지 못해 마지막으로 읽은 자료로 보여 줍니다. 새로고침해 보세요.", more: why(e) }),
  extFailed: (e: string, had: boolean): Status => ({ line: had ? "확장이 답하지 않아 마지막으로 받은 자료로 보여 줍니다. 새로고침해 보세요." : "확장에서 자료를 받지 못했습니다. 새로고침해 보세요.", more: why(e) }),
  oneNeedsNew: (ver: string): Status => ({ line: "항목별 받기는 새 확장에서 됩니다. 아래 「확장 다운로드」로 바꾼 뒤 새로고침하세요.", more: `확장 0.11.0부터 됩니다(설치 ${ver || "확인 안 됨"}). 위 「자료 수집」(전부 받기)은 지금도 됩니다.` }),
  noLink: (e: string): Status => ({ line: "확장과 연결하지 못했습니다. 크롬 확장 관리에서 켜져 있는지 보고 새로고침하세요.", more: why(e) }),
  collectLost: { line: "수집하던 확장이 답하지 않습니다. 새로고침해서 어디까지 받았는지 보세요.", more: "받던 단계의 예전 자료는 그대로 있습니다." } as Status,
  collectCut: { line: "수집이 도중에 끊겼습니다. 받은 때를 보고 빠진 것만 다시 받으세요.", more: "크롬이 확장을 다시 시작했습니다. 받던 단계의 예전 자료는 그대로 있습니다." } as Status,
  already: { line: "지금 다른 수집이 진행 중이라 누르신 자료는 받지 않았습니다. 끝난 뒤 다시 누르세요.", more: "매시간 자동 수집이거나 다른 탭에서 시작한 수집입니다." } as Status,
  notStarted: (e = ""): Status => ({ line: "수집을 시작하지 못했습니다. 잠시 뒤 다시 누르세요.", more: why(e) }),
  viewFailed: (e: string): Status => ({ line: "클라우드 자료를 받지 못했습니다. 연결되면 저절로 다시 받습니다.", more: `이 기기에는 수집 확장이 없어 내 구글 클라우드 자료로 보여 줍니다. ${why(e)}`.trim() }),
  viewOnly: (at: string): Status => ({ line: `읽기 전용 보기: 클라우드 자료(${at} 저장), 바꾼 값은 저장되지 않습니다.`, more: "이 기기에는 수집 확장이 없어 내 구글 클라우드에 올려 둔 자료를 보여 줍니다." }),
};
/** 한 줄 글은 그대로, 덧붙임은 PC에서는 숨기고(마우스를 올리면 보임) 휴대폰에서는 이어서 보인다(styles/20-layout.css .st-more). */
export const statusHtml = (s: Status): string => esc(s.line) + (s.more ? `<span class="st-more"> ${esc(s.more)}</span>` : "");

/** 자료 수집 진행: 단계마다 한 줄(이름 · 상태 · 설명). */
export function renderRun(st: RunStatus): string {
  if (!st.steps.length) return "";
  const li = st.steps.map((s) =>
    `<li class="step ${esc(s.state.replace(/\s+/g, "-"))}"><span class="step-label">${esc(s.label)}</span>` +
    `<span class="step-state">${esc(s.state)}</span>${s.note ? `<span class="step-note">${esc(s.note)}</span>` : ""}</li>`).join("");
  return `<ol class="run">${li}</ol>`;
}

// ── 현황 맨 위 숫자 줄 ──────────────────────────────────────────
/** 위 줄 자료 기준 시각을 정하는 핵심 자료(제안서 2차 5-2 4번, 2026-12-11). 하나만 오래돼도 「오래됨」이 뜨게 가장 오래된 것을 기준으로. */
export const CORE_SOURCES: [string, string][] = [["wehago_journal", "분개장"], ["wehago_plan", "자금계획"], ["intranet_payments", "지급요청서"]];
export interface HomeFigures { coreAt: string; core: { label: string; at: string }[]; have: number; total: number; lastAt: string; payable: number | null; lawNeeds?: number }

export function homeFigures(summaries: Summary[], payable: number | null, lawNeeds = 0): HomeFigures {
  // 「자료별 항목」 표와 같은 목록(sourceList).
  const list = sourceList(summaries), total = list.length, have = list.filter((x) => x.s).length;
  const lastAt = summaries.map((s) => s.updatedAt).filter(Boolean).sort().at(-1) ?? "";
  const core = CORE_SOURCES.map(([k, label]) => ({ label, at: summaries.find((s) => s.source === k)?.updatedAt ?? "" }));
  const coreAt = core.map((c) => c.at).filter(Boolean).sort()[0] ?? lastAt;
  return { coreAt, core, have, total, lastAt, payable, lawNeeds };
}


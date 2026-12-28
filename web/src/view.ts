// 자료 살펴보기 화면의 HTML. 자료 요약(renderOverview)은 값(금액 등)을 받지 않는다.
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

/** 정해 둔 자료 전부 + 그 밖에 올린 자료. */
const sourceList = (summaries: Summary[]) => {
  const by = new Map(summaries.map((s) => [s.source, s]));
  const base = Object.entries(ALL_SOURCES).map(([key, label]) => ({ label, s: by.get(key) }));
  // 엑셀로 올린 자료처럼 기본 목록 밖의 것은 있을 때만 뒤에 붙인다.
  const extra = summaries.filter((s) => !Object.hasOwn(ALL_SOURCES, s.source)).map((s) => ({ label: s.label, s }));
  return [...base, ...extra];
};

export function renderOverview(summaries: Summary[]): string {
  const items = sourceList(summaries).map(({ label, s }) => s ? section(s)
    : `<div class="src-cols is-empty"><b>${esc(label)}</b><span class="meta">아직 없음</span></div>`);
  return `<div class="src-grid">${items.join("\n")}</div>`;
}

export interface RunStep { label: string; state: string; note: string }
export interface RunStatus { running: boolean; stopping?: boolean; finishedAt: string; steps: RunStep[] }

/** 수집 중단(사용자 2026-12-08) 뒤 위 줄 한 줄: 끝난 단계는 새 자료, 받던·남은 단계는 예전 자료 그대로. 멈춘 단계가 없으면 빈 글자. */
export function stopNote(steps: RunStep[]): string {
  const stopped = steps.filter((s) => s.state === "멈춤").length;
  if (!stopped) return "";
  const done = steps.filter((s) => s.state === "끝" || s.state === "일부 못 함").length;
  return `수집을 멈췄습니다. ${done ? `끝난 ${done}단계는 새 자료로 바꿨고, ` : ""}나머지 ${stopped}단계는 예전 자료 그대로입니다.`;
}

/** 지금 모으기 진행: 단계마다 한 줄(이름 · 상태 · 설명). */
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
  // 「모은 자료」 표(renderSources)와 같은 셈: 정해 둔 자료 + 그 밖에 올린 자료.
  const extra = summaries.filter((s) => !Object.hasOwn(ALL_SOURCES, s.source)).length;
  const total = Object.keys(ALL_SOURCES).length + extra;
  const have = Object.keys(ALL_SOURCES).filter((k) => summaries.some((s) => s.source === k)).length + extra;
  const lastAt = summaries.map((s) => s.updatedAt).filter(Boolean).sort().at(-1) ?? "";
  const core = CORE_SOURCES.map(([k, label]) => ({ label, at: summaries.find((s) => s.source === k)?.updatedAt ?? "" }));
  const coreAt = core.map((c) => c.at).filter(Boolean).sort()[0] ?? lastAt;
  return { coreAt, core, have, total, lastAt, payable, lawNeeds };
}


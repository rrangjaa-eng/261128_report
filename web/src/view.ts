// 자료 살펴보기 화면의 HTML. 값(금액 등)은 받지 않으므로 보일 수도 없다.
import type { Summary } from "./profile";

/** 확장이 모으는 자료 8가지(확장 extension/src/lib.js 의 SOURCES 와 같은 순서·이름, 시험이 맞춰 봄). */
export const ALL_SOURCES: Record<string, string> = {
  wehago_journal: "위하고 분개장",
  wehago_plan: "위하고 자금계획(목록)",
  wehago_plan_detail: "위하고 자금계획(상세)",
  wehago_trial_balance: "위하고 합계잔액시산표",
  wehago_loans: "위하고 차입금현황",
  wehago_opening: "위하고 거래처별초기이월",
  intranet_projects: "인트라넷 프로젝트 목록",
  intranet_payments: "인트라넷 지급 요청",
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
};

function section(s: Summary) {
  const meta = [`${s.rows.toLocaleString("ko-KR")}줄`];
  if (s.dateRange) meta.push(`${s.dateRange.from} ~ ${s.dateRange.to}`);
  if (s.updatedAt) meta.push(`${when(s.updatedAt)} 모음`);
  const rows = s.columns.map((c) =>
    `<tr><td>${esc(c.name)}</td><td>${c.kind}</td><td class="n">${Math.round(c.filled * 100)}%</td></tr>`).join("");
  return `<section><h2>${esc(s.label)}</h2><p class="meta">${esc(meta.join(" · "))}</p>
<table><thead><tr><th>칸</th><th>종류</th><th class="n">채움</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

export function renderOverview(summaries: Summary[]): string {
  const by = new Map(summaries.map((s) => [s.source, s]));
  const base = Object.entries(ALL_SOURCES).map(([key, label]) => {
    const s = by.get(key);
    return s ? section(s) : `<section class="empty"><h2>${esc(label)}</h2><p class="meta">아직 없음</p></section>`;
  });
  // 엑셀로 올린 자료처럼 기본 목록 밖의 것은 있을 때만 뒤에 붙인다.
  const extra = summaries.filter((s) => !Object.hasOwn(ALL_SOURCES, s.source)).map(section);
  return [...base, ...extra].join("\n");
}

export interface RunStep { label: string; state: string; note: string }
export interface RunStatus { running: boolean; finishedAt: string; steps: RunStep[] }

/** 지금 모으기 진행: 단계마다 한 줄(이름 · 상태 · 설명). */
export function renderRun(st: RunStatus): string {
  if (!st.steps.length) return "";
  const li = st.steps.map((s) =>
    `<li class="step ${esc(s.state.replace(/\s+/g, "-"))}"><span class="step-label">${esc(s.label)}</span>` +
    `<span class="step-state">${esc(s.state)}</span>${s.note ? `<span class="step-note">${esc(s.note)}</span>` : ""}</li>`).join("");
  return `<ol class="run">${li}</ol>`;
}

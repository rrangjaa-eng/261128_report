// 자료 살펴보기 화면의 HTML. 자료 요약(renderOverview)은 값(금액 등)을 받지 않는다.
// 정합성 점검(renderIntegrity)만 어긋난 계정의 금액을 펼쳐 볼 때 보인다.
import type { Summary } from "./profile";
import type { IntegrityReport } from "./calc/integrity";
import { share } from "./calc/keys";
import { collectPlan, seoulDay, BUNDLES, bundleGroups } from "./collectPlan";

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
  wehago_card: "위하고 신용카드(카드사 매입)",
  wehago_payroll: "위하고 급여 달별 합계", wehago_biz_income: "위하고 사업소득 달별 합계", wehago_other_income: "위하고 기타소득 달별 합계", wehago_wht_filings: "위하고 원천세 신고 목록",
  intranet_projects: "인트라넷 프로젝트 목록",
  intranet_projects_next: "인트라넷 프로젝트 목록(내년)",
  intranet_payments: "인트라넷 지급 요청",
  intranet_payment_details: "인트라넷 지급 요청 상세",
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
};

const metaOf = (s: Summary) => {
  const meta = [`${s.rows.toLocaleString("ko-KR")}줄`];
  if (s.dateRange) meta.push(`${s.dateRange.from} ~ ${s.dateRange.to}`);
  if (s.updatedAt) meta.push(`${when(s.updatedAt)} 모음`);
  return meta.join(" · ");
};

/** 자료 화면: 자료마다 접힌 한 줄(이름·줄 수·기간·모은 때), 펼치면 칸 표. */
function section(s: Summary) {
  const rows = s.columns.map((c) =>
    `<tr><td>${esc(c.name)}</td><td>${c.kind}</td><td class="n">${Math.round(c.filled * 100)}%</td></tr>`).join("");
  return `<details class="src-cols" name="src-cols"><summary><b>${esc(s.label)}</b><span class="meta">${esc(metaOf(s))}</span></summary>
<table><thead><tr><th>항목</th><th>종류</th><th class="n">채움</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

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
  return `<details class="block more src-cols" open><summary><b>자료별 항목</b> <span class="meta">항목 이름·종류·채움 비율. 값은 보이지 않습니다.</span></summary><div class="src-grid">${items.join("\n")}</div></details>`;
}

/** 자료 수집 › 수집 자료 표(사용자 2026-12-08 시안): 함께 받는 자료를 묶은 12줄. 줄마다 받는 주기(추천)·상태·마지막 수집·다음·받기.
 *  위에 받을 때 된 수와 「받을 때 된 것 받기」·매일·매주·매달 묶음 받기(전부는 위 「자료 수집」 단추). 엑셀로 올린 자료처럼 확장 밖 자료는 받기 없이 뒤에.
 *  now: 기준 시각(테스트용). 주기 규칙은 collectPlan.ts. */
const md = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
/** notes: 자료별 한 줄(엑셀 분개장을 계산에 쓴 달 등). */
export function renderSources(summaries: Summary[], now: number = Date.now(), notes: Record<string, string> = {}): string {
  const list = sourceList(summaries);
  const have = list.filter((x) => x.s).length;
  const by = new Map(summaries.map((x) => [x.source, x]));
  const plan = collectPlan(Object.fromEntries(summaries.map((x) => [x.source, x.updatedAt])), new Date(now));
  const today = seoulDay(now);
  const due = plan.filter((r) => r.due);
  const tr = plan.map((r) => {
    const rows = r.sources.reduce((n, k) => n + (by.get(k)?.rows ?? 0), 0);
    const got = r.sources.some((k) => by.has(k));
    return `<tr class="${r.due ? "is-missing" : ""}"><td class="what"><b>${esc(r.label)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}`
      + `<span class="m-line"><span class="${r.due ? "m-bad" : ""}">${r.due ? "받을 때" : "최신"}</span> · ${esc(r.everyLabel)} · ${r.last ? `마지막 ${esc(when(r.last))}` : "아직 없음"}</span></td>`
      + `<td class="c">${esc(r.everyLabel)}</td><td class="c${r.due ? " bad" : ""}">${r.due ? "받을 때" : "최신"}</td>`
      + `<td class="c">${r.last ? esc(when(r.last)) : "아직 없음"}</td><td class="c">${r.next === today ? "오늘" : esc(md(r.next))}</td>`
      + `<td class="n">${got ? rows.toLocaleString("ko-KR") : "-"}</td>`
      + `<td class="act"><button type="button" class="btn sm${r.due ? " pri" : ""}" data-collect-steps="${r.steps.join(",")}">받기</button></td></tr>`;
  });
  // 확장 밖 자료(엑셀로 올린 것 등): 받기 없이 올린 때·행만.
  const extra = summaries.filter((x) => !Object.hasOwn(ALL_SOURCES, x.source)).map((x) =>
    `<tr class="is-upload"><td class="what"><b>${esc(x.label)}</b><span class="m-line">올린 자료 · ${esc(when(x.updatedAt))}${notes[x.source] ? ` · ${esc(notes[x.source]!)}` : ""}</span></td><td class="c">—</td><td class="c">올린 자료</td><td class="c">${esc(when(x.updatedAt))}</td><td class="c">—</td><td class="n">${x.rows.toLocaleString("ko-KR")}</td><td class="act"></td></tr>`);
  const head = `<div class="src-due">${due.length ? `<b>받을 때 된 자료 ${due.length}개</b><span class="names">${esc(due.map((r) => r.label.replace(/^(위하고|인트라넷) /, "")).join(", "))}</span>` : "<b>모두 최신</b>"}`
    + `<span class="sp"></span>${due.length ? `<button type="button" class="btn sm pri" data-collect-due="${due.flatMap((r) => r.steps).join(",")}">받을 때 된 것 받기(${due.length})</button>` : ""}<span class="bundles">${BUNDLES.map((b) => { const gs = bundleGroups(b.every);
      return `<button type="button" class="btn sm" data-collect-bundle="${b.every}" data-collect-steps="${gs.flatMap((g) => g.steps).join(",")}" title="${esc(gs.map((g) => g.label.replace(/^(위하고|인트라넷) /, "")).join(", "))}">${b.label}(${gs.length})</button>`; }).join("")}</span></div>`;
  return `<section class="block src-block"><h2 class="vh">수집 자료 ${have} / ${list.length}</h2>${head}
<table class="sources"><thead><tr><th>자료</th><th class="c">받는 주기(추천)</th><th class="c">상태</th><th class="c">마지막 수집</th><th class="c">다음</th><th class="n">행</th><th class="n">처리</th></tr></thead><tbody>${tr.join("")}${extra.join("")}</tbody></table></section>`;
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

// ── 정합성 점검 칸 ──────────────────────────────────────────────
// 모은 자료로 브라우저 안에서 계산한 점검 결과. 금액은 어긋난 계정 표를 펼칠 때만 보인다.

const STATE = { ok: "통과", fail: "불일치", unknown: "미확인" } as const;
const TABLE_MAX = 30;
const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("ko-KR"));
const isoDay = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

const RANK: Record<string, number> = { fail: 0, unknown: 1, note: 2, ok: 3 };
function checkLine(cls: string, state: string, title: string, note: string, more = "") {
  return `<li data-rank="${RANK[cls] ?? 3}" class="check is-${cls}"><span class="check-state">${esc(state)}</span><span class="check-title">${esc(title)}</span>` +
    `<span class="check-note">${esc(note)}</span>${more}</li>`;
}

function mismatchTable(r: IntegrityReport) {
  const rows = r.mismatches.slice(0, TABLE_MAX).map((m) =>
    `<tr class="mm${m.flip ? " is-flip" : ""}"><td>${esc(m.account)} ${esc(m.name)}<span class="mm-kind">${esc(m.kind ?? "분류 미확인")}${m.flip ? " · 부호 반대" : ""}</span></td>` +
    `<td class="n">${num(m.computed)}</td><td class="n">${num(m.trial)}</td><td class="n">${num(m.diff)}</td></tr>`).join("");
  const cut = r.mismatches.length > TABLE_MAX ? ` ${r.mismatches.length}개 중 ${TABLE_MAX}개만 보입니다(차이 큰 순).` : "";
  return `<details class="check-more"><summary>어긋난 계정 ${r.mismatches.length}개 보기</summary>` +
    `<p class="meta">잔액은 차변 +, 대변 −.${cut}</p>` +
    `<table><thead><tr><th>계정</th><th class="n">계산 잔액</th><th class="n">시산표</th><th class="n">차이</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

export function renderIntegrity(r: IntegrityReport): string {
  const meta: string[] = [];
  meta.push(r.meta.asOf ? `시산표 기준일 ${isoDay(r.meta.asOf)}${r.meta.asOfFrom ? `(${r.meta.asOfFrom})` : ""}` : "시산표 기준일 미확인");
  meta.push(r.meta.openingPart ? `초기이월 ${r.meta.openingPart}` : "초기이월 없음");
  meta.push(`분개장 ${r.meta.journalLines.toLocaleString("ko-KR")}행`);

  const items = r.checks.map((c) => {
    let more = "";
    if (c.id === "trial-balance" && r.mismatches.length) {
      if (r.flip && r.flip.of) {
        const pct = Math.round((r.flip.matched / r.flip.of) * 100);
        const kinds = (["자산", "부채", "자본", "매출", "비용", "영업외수익"] as const).filter((k) => r.flip!.kinds[k]).map((k) => [k, r.flip!.kinds[k]] as const).map(([k, n]) => `${k} ${n}`).join(", ");
        more += `<p class="check-sub">어긋난 ${r.flip.of}개 중 ${r.flip.matched}개(${pct}%)는 초기이월 부호를 뒤집으면 맞습니다${kinds ? ` — ${esc(kinds)}` : ""}.</p>`;
      }
      more += mismatchTable(r);
    }
    return checkLine(c.status, STATE[c.status], c.title, c.detail, more);
  });

  items.push(r.duplicates
    ? checkLine("note", "제외", "중복 행", `같은 행 ${r.duplicates.toLocaleString("ko-KR")}행을 한 번만 셌습니다.`)
    : checkLine("ok", STATE.ok, "중복 행", "없습니다."));
  const reasons = r.unreadable.slice(0, TABLE_MAX).map((u) => `<li>${esc(u.source)}: ${esc(u.reason)}</li>`).join("");
  items.push(r.unreadable.length
    ? checkLine("fail", "누락", "읽기 실패 행", `${r.unreadable.length.toLocaleString("ko-KR")}행이 계산에서 빠졌습니다.`,
      `<details class="check-more"><summary>사유 보기</summary><ul class="check-reasons">${reasons}</ul></details>`)
    : checkLine("ok", STATE.ok, "읽기 실패 행", "없습니다."));

  // 잇는 키 점검: 자료끼리 코드·번호로 이어지는 비율. 모두 이어지면 통과, 자료가 없으면 확인 못 함, 아니면 못 이은 것 목록.
  for (const l of r.links ?? []) {
    const state = !l.of ? "unknown" : l.ok === l.of ? "ok" : "fail";
    const note = l.of ? `${l.ok.toLocaleString("ko-KR")} / ${l.of.toLocaleString("ko-KR")} (${share(l)}) · 키: ${l.key}${l.note ? ` · ${l.note}` : ""}` : `자료 없음${l.note ? ` · ${l.note}` : ""}`;
    const more = l.misses.length
      ? `<details class="check-more"><summary>미연결 보기</summary><ul class="check-reasons">${l.misses.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></details>` : "";
    items.push(checkLine(state === "fail" ? "fail" : state, state === "fail" ? "못 이음 있음" : STATE[state], l.title, note, more));
  }
  const nc = r.nameChecks ?? [];
  items.push(nc.length
    ? checkLine("fail", "확인", "계정코드 표와 이름", `${nc.length}개 계정이 코드 표와 이름이 엇갈립니다. 계산은 코드대로 했습니다.`,
      `<details class="check-more"><summary>계정 보기</summary><ul class="check-reasons">${nc.map((x) => `<li>${esc(x.code)} ${esc(x.name)}: ${esc(x.problem)}</li>`).join("")}</ul></details>`)
    : checkLine("ok", STATE.ok, "계정코드 표와 이름", "엇갈리는 계정이 없습니다."));

  // 문제 있는 줄을 위로(어긋남·빠짐 → 확인 못 함 → 뺌 → 통과). 같은 등급은 원래 순서.
  const sorted = items.map((h, i) => ({ h, i, r: Number(/data-rank="(\d)"/.exec(h)![1]) })).sort((a, b) => a.r - b.r || a.i - b.i);
  const n = (r: number) => sorted.filter((x) => x.r === r).length;
  const parts = [n(0) && `오류 ${n(0)}`, n(1) && `미확인 ${n(1)}`, `통과 ${n(3)}`].filter(Boolean).join(" · ");
  return `<section class="block checks"><div class="block-head"><h2>정합성 점검</h2><span class="count${n(0) ? " is-bad" : ""}">${esc(parts)}</span></div>` +
    `<p class="meta">${esc(meta.join(" · "))}</p><ul class="check-list">${sorted.map((x) => x.h).join("")}</ul></section>`;
}

// ── 현황 맨 위 숫자 줄 ──────────────────────────────────────────
/** 위 줄 자료 기준 시각을 정하는 핵심 자료(제안서 2차 5-2 4번, 2026-12-11). 하나만 오래돼도 「오래됨」이 뜨게 가장 오래된 것을 기준으로. */
export const CORE_SOURCES: [string, string][] = [["wehago_journal", "분개장"], ["wehago_plan", "자금계획"], ["intranet_payments", "지급요청서"]];
export interface HomeFigures { coreAt: string; core: { label: string; at: string }[]; have: number; total: number; lastAt: string; problems: number | null; unknown: number | null; payable: number | null; lawNeeds?: number }

export function homeFigures(summaries: Summary[], r: IntegrityReport | null, payable: number | null, lawNeeds = 0): HomeFigures {
  // 「모은 자료」 표(renderSources)와 같은 셈: 정해 둔 자료 + 그 밖에 올린 자료.
  const extra = summaries.filter((s) => !Object.hasOwn(ALL_SOURCES, s.source)).length;
  const total = Object.keys(ALL_SOURCES).length + extra;
  const have = Object.keys(ALL_SOURCES).filter((k) => summaries.some((s) => s.source === k)).length + extra;
  const lastAt = summaries.map((s) => s.updatedAt).filter(Boolean).sort().at(-1) ?? "";
  const core = CORE_SOURCES.map(([k, label]) => ({ label, at: summaries.find((s) => s.source === k)?.updatedAt ?? "" }));
  const coreAt = core.map((c) => c.at).filter(Boolean).sort()[0] ?? lastAt;
  if (!r) return { coreAt, core, have, total, lastAt, problems: null, unknown: null, payable, lawNeeds };
  // 정합성 점검 칸(renderIntegrity) 머리의 「문제·확인 못 함」과 같은 셈: 못 읽은 줄, 못 이은 키, 계정코드 이름 엇갈림까지.
  const links = r.links ?? [];
  const problems = r.checks.filter((c) => c.status === "fail").length + (r.unreadable.length ? 1 : 0)
    + links.filter((l) => l.of && l.ok !== l.of).length + ((r.nameChecks ?? []).length ? 1 : 0);
  const unknown = r.checks.filter((c) => c.status === "unknown").length + links.filter((l) => !l.of).length;
  return { coreAt, core, have, total, lastAt, problems, unknown, payable, lawNeeds };
}

export function renderHomeFigures(f: HomeFigures): string {
  const fig = (label: string, sub: string, value: string, cls = "", href = "") =>
    `<div class="fig${cls}">${href ? `<a href="${href}">` : ""}<dt>${esc(label)}<small>${esc(sub)}</small></dt><dd>${value}</dd>${href ? "</a>" : ""}</div>`;
  return `<dl class="figs">${[
    fig("수집 자료", f.lastAt ? `${when(f.lastAt)} 모음` : "아직 안 모음", `${f.have} / ${f.total}`, f.have < f.total ? " is-warn" : ""),
    fig("점검 문제", f.problems === null ? "점검할 자료 없음" : `미확인 ${f.unknown}`, f.problems === null ? "—" : `${f.problems}건`, f.problems ? " is-bad" : ""),
    fig("법인세 추가 납부세액", f.lawNeeds ? `연말 추정 · 세법 기준 ${f.lawNeeds}개 확인 필요` : "연말 추정", f.payable === null ? "—" : `${(Math.round(f.payable) || 0).toLocaleString("ko-KR")}원`, f.lawNeeds ? " is-warn" : "", "#closing"),
  ].join("")}</dl>`;
}

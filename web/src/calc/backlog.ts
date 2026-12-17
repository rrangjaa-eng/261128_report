// 수주 잔고 보기(제안 15): 프로젝트마다 사전 견적(인트라넷) − 장부 매출(분개장) = 남은 수주 금액.
// 참고 표일 뿐이다. 견적은 확정 매출이 아니므로 자금 전망·대표 보고 숫자에 넣지 않는다.
// 입력은 ReportModel 이 이미 가진 값만 쓴다(projects·teams). 이름으로 잇지 않고 프로젝트 번호(코드)만 쓴다.
import type { Project, ReportModel, Won } from "../report/model";
import { esc } from "../report/format";
import { amt, cnt } from "./money";

export interface BacklogRow {
  /** 프로젝트 번호(코드). */
  code: string; name: string; teamId: string; team: string;
  /** 인트라넷 견적금액(없으면 사전견적), 부가세 뺀 공급가액. */
  quote: Won;
  /** 장부 매출(공급가액): 올해 + 해를 넘긴 프로젝트의 작년 몫. */
  revenue: Won;
  /** 남은 수주 = max(0, 견적 − 장부 매출). */
  remain: Won;
  /** 장부 매출이 견적보다 큰 만큼(없으면 0). 남은 수주에는 넣지 않고 따로 보인다. */
  over: Won;
  /** 진행률(%) = 장부 매출 ÷ 견적 × 100. 100 넘을 수 있음. */
  progress: number;
}
export interface BacklogTeam { teamId: string; team: string; rows: BacklogRow[]; quote: Won; revenue: Won; remain: Won; over: Won }
export interface Backlog {
  teams: BacklogTeam[];
  total: { quote: Won; revenue: Won; remain: Won; over: Won; count: number };
  /** 끝난 프로젝트 수(뺌). */
  doneCount: number;
  /** 끝나지 않았지만 견적이 없는 프로젝트 수(뺌). */
  noQuoteCount: number;
  /** 견적보다 장부 매출이 큰 프로젝트 수. */
  overCount: number;
  how: string;
}

/**
 * m.projects 는 planRevenue(= 견적금액, 없으면 사전견적, 둘 다 없으면 0)·actualRevenue(올해 장부 매출)·prior(작년 몫)·done 을 가진다(fromCalc.ts projectsOut).
 * 견적 금액은 부가세를 뺀 금액이다: 인트라넷 견적을 ×1.1 해서 입금으로 세는 fromCalc.ts 「계산서 안 낸 매출」, 용어 설명 closing/remainview.ts 「견적 = 부가세를 뺀 금액」.
 * 그래서 공급가액인 장부 매출과 부가세 조정 없이 바로 뺀다. 끝난 프로젝트(done)와 견적 0(없음)은 뺀다.
 */
export function backlog(m: Pick<ReportModel, "projects" | "teams">): Backlog {
  const teamName = (id: string) => m.teams.find((t) => t.id === id)?.name ?? "";
  const by = new Map<string, BacklogTeam>();
  let doneCount = 0, noQuoteCount = 0, overCount = 0;
  for (const p of m.projects) {
    if (p.done) { doneCount++; continue; }
    if (!(p.planRevenue > 0)) { noQuoteCount++; continue; }
    const revenue = whole(p), diff = p.planRevenue - revenue;
    const row: BacklogRow = {
      code: p.id, name: p.name, teamId: p.teamId, team: teamName(p.teamId) || "팀 모름",
      quote: p.planRevenue, revenue, remain: Math.max(0, diff), over: Math.max(0, -diff),
      progress: (revenue / p.planRevenue) * 100,
    };
    if (row.over > 0) overCount++;
    let t = by.get(p.teamId);
    if (!t) by.set(p.teamId, t = { teamId: p.teamId, team: row.team, rows: [], quote: 0, revenue: 0, remain: 0, over: 0 });
    t.rows.push(row);
    t.quote += row.quote; t.revenue += row.revenue; t.remain += row.remain; t.over += row.over;
  }
  const teams = [...by.values()].sort((a, b) => a.team.localeCompare(b.team, "ko"));
  for (const t of teams) t.rows.sort((a, b) => b.remain - a.remain || a.code.localeCompare(b.code));
  const sum = (k: "quote" | "revenue" | "remain" | "over") => teams.reduce((s, t) => s + t[k], 0);
  return {
    teams, doneCount, noQuoteCount, overCount,
    total: { quote: sum("quote"), revenue: sum("revenue"), remain: sum("remain"), over: sum("over"), count: teams.reduce((s, t) => s + t.rows.length, 0) },
    how: "남은 수주 = 인트라넷 견적(견적금액, 없으면 사전견적; 부가세 제외한 금액) − 장부 매출(분개장 매출, 공급가액; 해를 넘긴 프로젝트는 작년분 포함). "
      + "프로젝트 번호(코드)로만 연결합니다. 진행률 = 장부 매출 ÷ 견적. 장부 매출이 견적보다 크면 남은 수주는 0으로 보고 초과분을 따로 적습니다. "
      + `완료된 프로젝트 ${cnt(doneCount)}개와 견적이 없는 프로젝트 ${cnt(noQuoteCount)}개는 제외했습니다. `
      + "참고 표일 뿐입니다. 견적은 확정 매출이 아니므로 자금 전망·대표 보고 숫자에는 반영하지 않습니다.",
  };
}

const whole = (p: Project) => p.actualRevenue + (p.prior?.revenue ?? 0);

const pctText = (x: number) => `${x.toFixed(1)}%`;

/** 표 HTML. 팀별 소계와 합계. 숫자 칸은 td.n, 계산 방법은 details.how. */
export function renderBacklog(b: Backlog): string {
  const n = (v: Won) => `<td class="n">${amt(v)}</td>`;
  const body = b.teams.map((t) => {
    const rows = t.rows.map((r) =>
      `<tr><td class="c-code">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.team)}</td>${n(r.quote)}${n(r.revenue)}`
      + `<td class="n">${amt(r.remain)}${r.over > 0 ? `<span class="sub">견적 초과 ${amt(r.over)}</span>` : ""}</td><td class="n">${pctText(r.progress)}</td></tr>`).join("");
    const sub = `<tr class="sum"><th colspan="3">${esc(t.team)} 소계 (${cnt(t.rows.length)}개)</th>${n(t.quote)}${n(t.revenue)}${n(t.remain)}<td class="n">${t.quote ? pctText((t.revenue / t.quote) * 100) : "–"}</td></tr>`;
    return rows + sub;
  }).join("");
  const T = b.total;
  const foot = `<tr class="sum"><th colspan="3">합계 (${cnt(T.count)}개)</th>${n(T.quote)}${n(T.revenue)}${n(T.remain)}<td class="n">${T.quote ? pctText((T.revenue / T.quote) * 100) : "–"}</td></tr>`;
  const note = `<p class="meta">완료된 프로젝트 ${cnt(b.doneCount)}개, 견적이 없는 프로젝트 ${cnt(b.noQuoteCount)}개는 제외했습니다.`
    + (b.overCount ? ` 장부 매출이 견적보다 큰 프로젝트 ${cnt(b.overCount)}개(초과 ${amt(T.over)})는 남은 수주를 0으로 봅니다.` : "") + `</p>`;
  return `<h3>수주 잔고 (참고)</h3>`
    + `<p class="meta">견적에는 올랐지만 아직 장부 매출로 잡히지 않은 금액입니다. 참고용이며 자금 전망·대표 보고 숫자에는 반영하지 않습니다(견적은 확정 매출이 아님).</p>`
    + note
    + `<table><thead><tr><th>프로젝트 번호</th><th>이름</th><th>팀</th><th class="n">견적</th><th class="n">장부 매출</th><th class="n">남은 수주</th><th class="n">진행률</th></tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`
    + `<details class="how"><summary>계산 방법</summary><p class="meta">${esc(b.how)}</p></details>`;
}

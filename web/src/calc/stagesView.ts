// 프로젝트 진행 단계·멈춘 곳 표(HTML 문자열). 계산은 stages.ts. 새 CSS 없음(기존 표·찾기 거르기 표를 씀).
import { esc } from "../report/format";
import { table } from "../report/docs";
import { ftAttrs, ftSort, ftWrap } from "../report/filterTable";
import { STAGE_ORDER, STALL_KINDS, type StageResult, type StallKind } from "./stages";
import { toIso } from "./util";
import { amt, cnt } from "./money";

const iso = toIso;
const how = (t: string) => `<details class="how"><summary>계산 방법</summary><p class="meta">${esc(t)}</p></details>`;

export function stagesView(s: StageResult): string {
  const stalled = s.rows.filter((r) => r.stalled).length;
  const summary = `<p class="meta">진행 중 프로젝트 ${cnt(s.included)}개를 반영했습니다${s.includeDone ? "(완료된 프로젝트 포함)" : ` · 완료된 프로젝트 ${cnt(s.excludedDone)}개는 제외했습니다`}. `
    + `기준일(장부일) ${iso(s.asOf)}, 마지막 움직임 뒤 ${s.stallDays}일 이상이면 멈춤 · 멈춘 프로젝트 ${cnt(stalled)}개.</p>`;
  const kinds = s.byKind.length
    ? table(["정체 유형", "용어 설명", "권장 행동", "수|n"], s.byKind.map(({ kind, n }) => {
      const k = STALL_KINDS[kind];
      return `<tr><td>${esc(k.label)}</td><td>${esc(k.plain)}</td><td>${esc(k.todo)}</td><td class="n">${cnt(n)}</td></tr>`;
    }))
    : `<p>멈춘 프로젝트가 없습니다.</p>`;

  const chips = [{ k: "all", label: "전체", n: s.rows.length }, { k: "stalled", label: "정체", n: stalled },
    ...s.byKind.map(({ kind, n }) => ({ k: kind, label: STALL_KINDS[kind].label, n })),
    ...STAGE_ORDER.map((st) => ({ k: `st-${st}`, label: st, n: s.rows.filter((r) => r.stage === st).length }))].filter((c) => c.k === "all" || c.n);
  const teams = [...new Set(s.rows.map((r) => r.team))].map((t) => [t, t || "팀 없음"] as [string, string]);
  const rows = s.rows.map((r) => {
    const k = r.kind ? STALL_KINDS[r.kind as StallKind] : null;
    const keys = [`st-${r.stage}`, ...(r.stalled ? ["stalled"] : []), ...(r.kind ? [r.kind] : [])];
    const dayCell = r.days === null ? "모름" : `${cnt(r.days)}${r.provisional ? `<span class="sub">잠정 구간</span>` : ""}`;
    // 유형 설명·권장 행동은 표 위 「멈춘 유형 설명」에 있다. 줄마다 되풀이하면 줄이 3~4줄로 높아져 칸 이름만 두고 설명은 말풍선(title)으로.
    const kindCell = k ? `<span title="${esc(`${k.plain} 권장: ${k.todo}`)}">${esc(k.label)}</span>` : r.stalled === false ? "진행 중" : "—";
    return `<tr id="r-stage-${esc(r.code)}"${ftAttrs({ k: keys, g: r.team, q: `${r.code} ${r.name} ${r.team} ${r.stage} ${k?.label ?? ""}`,
      s: { code: r.code, name: r.name, team: r.team, stage: STAGE_ORDER.indexOf(r.stage), quote: r.quote, rev: r.revenue, cost: r.cost, last: r.lastMove, days: r.days, kind: k?.label ?? null } })}>`
      + `<td class="c-code">${esc(r.code)}</td><td class="c-name">${esc(r.name)}</td><td data-l="팀">${esc(r.team || "—")}</td>`
      + `<td data-l="단계" title="${esc(r.stageWhy)}">${esc(r.stage)}<span class="sub">${esc(r.stageWhy)}</span></td>`
      + `<td class="n" data-l="견적">${r.quote === null ? "—" : amt(r.quote)}</td><td class="n" data-l="장부 매출">${amt(r.revenue)}</td><td class="n" data-l="장부 원가">${amt(r.cost)}</td>`
      + `<td data-l="마지막 움직임">${r.lastMove ? `${iso(r.lastMove)}<span class="sub">${esc(r.lastMoveFrom ?? "")}</span>` : "—"}</td>`
      + `<td class="n" data-l="멈춘 지(일)">${dayCell}</td><td data-l="정체 유형">${kindCell}${how(r.how)}</td></tr>`;
  });
  const tbl = table([ftSort("번호", "code", 1), ftSort("이름", "name", 1), ftSort("팀", "team", 1), ftSort("단계", "stage", 1),
    `${ftSort("견적", "quote")}|n`, `${ftSort("장부 매출", "rev")}|n`, `${ftSort("장부 원가", "cost")}|n`, ftSort("마지막 움직임", "last"), `${ftSort("멈춘 지(일)", "days")}|n`, ftSort("정체 유형", "kind", 1)], rows);
  return `<section id="r-o-stages">
<p class="meta">프로젝트마다 지금 어느 단계인지(견적 → 원가 → 매출 계산서)와, 마지막 전표·지급요청 뒤 오래 움직임이 없는 곳을 장부와 지급요청으로만 봅니다.</p>
${summary}
${s.byKind.length ? `<details class="how stage-kinds"><summary>정체 유형 설명·권장 행동</summary>${kinds}</details>` : kinds}
${how(s.how)}
${ftWrap("stages", { chips, find: "번호·이름·팀·단계", limit: 30, stack: true, group: teams.length > 1 ? { label: "팀", options: teams } : undefined }, tbl)}
</section>`;
}

// 프로젝트 화면 한 장(사용자 승인 2026-12-25): 월간 보고에 들어가는 「이익이 다른 곳」 · 전체 표 · 작년 표. 줄을 누르면 바로 아래에서 까닭과 전표를 본다.
// 숫자와 판정은 읽기만 한다: 차이 = 대표 보고 모델의 profitGap(calc/profitgap.ts), 확인이 안 끝난 것 = summary.ts gapRows(현황·확인표와 같은 수).
import type { PrevYearProject, ProfitGapModel, ProfitGapRow, Project, ReportModel } from "./model";
import { budgetOf, hasBudget, ledgerCost, ledgerProfit, ledgerRevenue, projectBudget, projectRates, shownProjects } from "./derive";
import { profitRatio, projectMargin, projectMarginPct, marginRatio } from "../calc/profit";
import { esc, md } from "./format";
import { ftAttrs, ftSort, ftWrap, type FtChip } from "./filterTable";
import { caret, lowerTable, pair, sheetBox, sub, type LowerRow, type Span } from "./sheet";
import { evBtn, evRow } from "./ownRow";
import { table, teamName } from "./docs";
import { CLUE_RULES } from "../calc/gapclues";
import { payLabel } from "../calc/payreq";
import { amt, cnt, pct, pctPt, signedAmt, signedWonT, unknownNote, wonT } from "../calc/money";
import { REOPENED } from "../calc/judge";
import { heldBy } from "../calc/freshness";
import { GAP_CAUSES, gapTotals } from "../calc/profitgap";
import { gapRows } from "../summary";

/** 전체 표의 계산 방법: 표 아래 「계산 방법」 줄과 근거 서랍이 함께 읽는다. */
const PROJ_HOW = "예산 = 인트라넷 실행가와 사전견적 × 원가율 중 큰 쪽(실행가는 쓸 때마다 늘어 미리 보는 예산으로 모자라서). 팀장 승인(정산 끝)이 난 프로젝트는 남은 예산을 예상 출금에 반영하지 않습니다. 원가율 = 1 − 팀 목표 수익률, 없으면 그 팀 완료된 프로젝트의 장부 원가 ÷ 장부 매출(3개 이상), 없으면 회사 전체 같은 비율, 없으면 70%. 남은 예산 = 예산 − 사용액 − 요청(완료된 프로젝트는 0)이고, 부가세를 더해 자금 전망에 '예상' 지출로 따로 들어갑니다. 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출(위하고 장부의 프로젝트 행, 해를 넘긴 프로젝트는 작년분 포함). 장부 매출이나 장부 원가가 아직 없으면 —. 전표는 매출 +, 원가 −로 보여 합계가 지금까지 이익입니다. 인트라넷 목록의 프로젝트는 팀장 승인까지 완료된 것만 반영합니다.";
/** 이익 차이의 계산 방법. */
const GAP_HOW = "기준은 장부입니다. 인트라넷 이익(견적금액, 없으면 사전견적 − 실행가)은 대어 보는 값으로만 쓰고 보고 숫자에는 반영하지 않습니다. 장부 이익 = 프로젝트 코드가 붙은 장부 매출 − 장부 원가(해를 넘긴 것은 작년분 포함). 장부 원가가 0원 이하면 장부 수익률은 —. 수익 금액 차이 = 장부 이익 − 인트라넷 이익(+면 장부 이익이 더 큼). 이 차이를 원인별로 나누며 더하면 원 단위로 같습니다. 지급요청은 같은 프로젝트 코드·금액의 원가 전표가 없는 것만, 부가세를 뺀(÷1.1) 금액으로 원가 차이가 남는 만큼만 반영합니다. 한 프로젝트에 원인이 여럿이면 금액을 나눠 반영해 프로젝트 수는 겹칩니다. 수익률 = 이익 ÷ 견적(인트라넷) 또는 장부 매출(장부).";

/** 팀 목표(매출·수익률) 넣는 칸. 수익률은 프로젝트 예산의 원가율에도 쓰여 프로젝트 화면에 둔다(사용자 2026-12-04 「찾기 편한 곳으로」). */
function teamGoalForm(m: ReportModel): string {
  const goalOf = (t: ReportModel["teams"][number]) => t.targetYear;
  const real = m.teams.filter((t) => t.id !== "unknown");
  return real.length ? `<div class="no-print" id="r-team-goal">
<form class="own-goals" id="own-targets" data-year="${m.asOf.slice(0, 4)}">${real.map((t) => `<label><span>${esc(t.name)} 매출</span><input name="${esc(t.id)}" inputmode="numeric" autocomplete="off" value="${goalOf(t) ? amt(goalOf(t)) : ""}" placeholder="없음"><span>원</span></label><label><span>${esc(t.name)} 수익률</span><input name="${esc(t.id)}:rate" inputmode="decimal" autocomplete="off" value="${t.targetRate != null ? t.targetRate : ""}" placeholder="없음"><span>%</span></label>`).join("")}<button type="submit" class="tool-btn">저장</button><span class="meta own-targets-msg" role="status"></span></form>
<p class="meta">수익률 목표는 프로젝트 예산(사전견적 × (1 − 목표 수익률))에도 사용합니다. 매출: 한 해 매출 목표(대표 보고는 연 목표 대비 올해 누계 실적만 보입니다). 수익률: 팀 총이익률 목표(%). 팀 총이익 = 매출 − 원가 − 판관비 중 프로젝트 코드가 붙은 것. 월간 대표 보고 팀 표에서 실제와 비교합니다.</p></div>` : "";
}

const CLUE = new Map(CLUE_RULES.map((c) => [c.key, c]));
/** 건별 추정 원인(calc/gapclues.ts, 사용자 2026-12-08): 앞 3개는 늘 보이고 나머지는 「다른 추정」으로 접는다. 원인마다 근거(장부 줄·요청)를 펼쳐 본다. */
function clueList(cs: ProfitGapRow["clues"], show = 3): string {
  if (!cs.length) return "";
  const one = (c: (typeof cs)[number]) => {
    const r = CLUE.get(c.rule);
    const ev = [...c.lines.map((l) => `<tr><td>${md(l.date)}</td><td>${esc(l.project)}</td><td class="c-name">${esc(l.account)}<span class="sub">${esc(l.trade)}</span></td><td class="n">${amt(l.amount)}</td></tr>`),
      ...c.reqs.map((q) => `<tr><td>요청 ${esc(payLabel(q.no, q.id))}</td><td></td><td class="c-name">${esc(q.partner)}</td><td class="n">${amt(q.amount)}</td></tr>`)];
    const head = `<b>${esc(r?.name ?? c.rule)}</b> <span class="clue-amt">${amt(c.amount)}</span> <span class="clue-side">${esc(r?.side ?? "")}</span><span class="clue-text">${esc(c.text)}</span>`;
    return `<li class="clue">${ev.length ? `<details><summary>${head} <span class="clue-ev">근거 ${ev.length}</span></summary><table class="ev clue-tb"><thead><tr><th>일자·번호</th><th>프로젝트</th><th>계정 · 거래처</th><th class="n">금액(원)</th></tr></thead><tbody>${ev.join("")}</tbody></table></details>` : `<div class="clue-plain">${head}</div>`}</li>`;
  };
  const a = cs.slice(0, show), b = cs.slice(show);
  return `<ol class="gap-clues">${a.map(one).join("")}</ol>${b.length ? `<details class="clue-more"><summary>다른 추정 ${cnt(b.length)}개</summary><ol class="gap-clues">${b.map(one).join("")}</ol></details>` : ""}`;
}

const bridge = (r: ProfitGapRow): string => `<table class="ev gap-bridge"><tbody>
<tr><td>인트라넷 이익 <span class="sub">견적 ${amt(r.quote)} − 실행가 ${amt(r.budget)}</span></td><td class="n">${amt(r.iProfit)}</td></tr>
${[...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map((p) => `<tr><td>${p.amount > 0 ? "더함" : "제외"} · ${esc(p.name)}</td><td class="n">${signedAmt(p.amount)}</td></tr>`).join("")}
<tr><th>= 장부 이익 <span class="sub">장부 매출 ${amt(r.revenue)} − 장부 원가 ${amt(r.cost)}</span></th><td class="n"><b>${amt(r.bProfit)}</b></td></tr>
<tr><td>수익 금액 차이(장부 − 인트라넷) = 위 더함·제외의 합</td><td class="n">${signedAmt(r.diff)}</td></tr>
</tbody></table>${r.note ? `<p class="meta">${esc(r.note)}</p>` : ""}`;

// ───────── 이익이 다른 곳 ─────────

const STAYS = new Map<string, string>(GAP_CAUSES.map((c) => [c.key, c.stays])), TODO = new Map<string, string>(GAP_CAUSES.map((c) => [c.key, c.todo]));
/** 장부나 인트라넷을 고치면 없어지는 원인(원인을 못 찾은 것도 사람이 봐야 한다). */
const isFix = (key: string) => STAYS.get(key) === "수정하면 없어짐" || key === "unknown";
const COMING = ["시간이 지나면 없어짐", "자료를 받으면 없어짐"];
const biggest = (r: ProfitGapRow) => [...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

const GROUPS = [
  { k: "fix", name: "장부나 인트라넷을 고치면 맞춰지는 곳" }, { k: "come", name: "계산서나 전표가 오면 맞춰지는 곳" }, { k: "why", name: "까닭이 적혀 있는 곳" },
  { k: "unsure", name: "자료가 모자라 판단하지 못한 곳" }, { k: "wait", name: "계산서나 팀장 승인을 기다리는 곳" }, { k: "done", name: "확인이 끝난 곳" },
] as const;
/** 다른 곳 표의 묶음. 이미 내린 판정(r.v)과 원인의 성질(GAP_CAUSES.stays)만 읽는다. 여기서 새로 판단하지 않는다. */
export function gapGroup(r: ProfitGapRow): (typeof GROUPS)[number] {
  const s = r.v?.state, of = (k: (typeof GROUPS)[number]["k"]) => GROUPS.find((g) => g.k === k)!;
  if (s === "끝남") return of("done");
  if (s === "지켜보는 중") return of("wait");
  if (s === "판단 못 함") return of("unsure");
  if (r.v?.rule === REOPENED || r.parts.some((p) => isFix(p.key))) return of("fix");
  return of(COMING.includes(STAYS.get(biggest(r)[0]?.key ?? "") ?? "") ? "come" : "why");
}

const day = (iso: string | undefined) => (iso ? md(iso) : "—");
const nTd = (label: string, html: string, cls = "") => `<td class="n${cls}" data-l="${label}">${html}</td>`;
const sumTd = (label: string, col: string, cls = "", attrs = "") => `<td class="n${cls}" data-l="${label}" data-ft-sum="${col}"${attrs}></td>`;
/** 소계 줄의 이름 칸: 누르면 그 묶음을 펴고 접는다(filterTable.ts). */
const ghName = (unit: string, miss = "") => `<td><button type="button" class="cs-b" aria-expanded="false"><span data-ft-g></span></button><small><span data-ft-n></span>${unit}${miss}</small></td>`;
/** 전체 표 소계·합계의 이름 칸: 인트라넷과 비교하지 않은 수(이익 합에는 들고 차이 합에는 안 든다). */
const MISS = `<span data-ft-miss="diff" data-ft-label="비교 안 함"></span>`;
const th = (label: string, cls = "") => `<th${cls ? ` class="${cls}"` : ""}>${label}</th>`;

/** listed = 전체 표에 그 프로젝트 줄이 있음(팀장 승인 전은 없음). */
function gapBody(r: ProfitGapRow, listed: boolean): string {
  const state = r.v?.state === "끝남" ? (r.v.rule === "settled" ? "시스템이 끝냄" : "확인함") : r.v?.state === "지켜보는 중" || r.v?.state === "판단 못 함" ? r.v.why : "";
  return `<p>${esc([r.code, r.approval, r.closed ? "완료" : "", state].filter(Boolean).join(" · "))}. 수익률은 인트라넷 ${pct(profitRatio(r.quote, r.iProfit))}, 장부 ${pct(projectMargin(r.revenue, r.cost))}입니다.${listed ? ` <a href="#own/proj-${encodeURIComponent(r.id)}">장부 전표</a>` : ""}</p>
<div class="gap-why cs-calc">${clueList(r.clues)}${bridge(r)}</div>`;
}

function gapTable(rep: ReportModel, g: ProfitGapModel, m: ReportModel): string {
  const listed = new Set(shownProjects(m.projects).map((x) => x.id));
  const diffs = g.rows.filter((r) => r.diff).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code)), same = g.rows.filter((r) => !r.diff);
  const was = rep.prevMonth?.gaps, cols = was ? 7 : 6;
  const n = (f: (r: ProfitGapRow) => boolean) => diffs.filter(f).length;
  const chips: FtChip[] = [{ k: "all", label: "전체", n: diffs.length }, { k: "fix", label: "수정하면 없어짐", n: n((r) => r.parts.some((p) => isFix(p.key))) },
    ...[...CLUE_RULES.map((c) => ({ k: `c-${c.key}`, label: c.name, n: n((r) => r.clues.some((x) => x.rule === c.key)) })), ...g.summary.map((c) => ({ k: c.key, label: c.name, n: n((r) => r.parts.some((p) => p.key === c.key)) }))].sort((a, b) => b.n - a.n)].filter((c) => c.k === "all" || c.n);
  const rows = diffs.map((r) => {
    const grp = gapGroup(r), nd = grp.k === "fix", parts = biggest(r), why = parts.map((p) => `${p.name} ${signedAmt(p.amount)}`).join(" · "), x = `g-${esc(r.id)}`;
    const act = nd ? parts.find((p) => isFix(p.key)) : undefined;
    const k = [...r.parts.map((p) => p.key), ...r.clues.map((c) => `c-${c.rule}`), ...(r.parts.some((p) => isFix(p.key)) ? ["fix"] : [])];
    const attrs = ` id="r-gap-${esc(r.id)}" data-code="${esc(r.code)}"${ftAttrs({ k, q: `${r.name} ${r.code} ${r.approval} ${why} ${r.clues.map((c) => `${CLUE.get(c.rule)?.name ?? ""} ${c.text}`).join(" ")}`,
      s: { name: r.name, ev: r.event ?? null, ip: r.iProfit, bp: r.bProfit, diff: r.diff, abs: Math.abs(r.diff), was: was ? was[r.id] ?? null : null }, by: { state: `${GROUPS.indexOf(grp)}|${grp.name}` } })}`;
    const say = act ? `<b>${esc(TODO.get(act.key) ?? "")}.</b> ` : r.v?.rule === REOPENED ? "<b>다시 연 것입니다.</b> " : "";
    return pair(x, `<td>${caret(esc(r.name), x)}${sub(r.code)}</td><td class="d" data-l="행사">${day(r.event)}</td>${nTd("인트라넷 이익", amt(r.iProfit))}${nTd("장부 이익", amt(r.bProfit))}${nTd("이익 차이", signedAmt(r.diff), " tot")}${was ? nTd("지난달 차이", signedAmt(was[r.id])) : ""}<td class="wy">${say}${esc(why)}</td>`, cols, gapBody(r, listed.has(r.id)), attrs, `kid${nd ? " nd" : ""}`);
  }).join("");
  const fixed = (label: string, xs: ProfitGapRow[], open = "") => { const t = gapTotals(xs);
    return `<tr class="sum"><td>${open || label}<small>${cnt(xs.length)}곳</small></td><td></td>${nTd("인트라넷 이익", amt(t.iProfit))}${nTd("장부 이익", amt(t.bProfit))}${nTd("이익 차이", signedAmt(t.diff), " tot")}${was ? "<td></td>" : ""}<td class="wy"></td></tr>`; };
  const sums = `${sumTd("인트라넷 이익", "ip")}${sumTd("장부 이익", "bp")}${sumTd("이익 차이", "diff", " tot", " data-ft-sign")}${was ? "<td></td>" : ""}<td class="wy"></td>`;
  return `<div id="r-gap-rows" data-how="${esc(GAP_HOW)}">${ftWrap("gap", { chips, chipMax: 3, moreLabel: "다른 원인", find: "이름·번호·원인", ph: "이름·번호·원인", limit: 40,
    by: { options: [{ k: "state", label: "확인할 것" }], head: `<tr class="ft-gh sum">${ghName("곳")}<td></td>${sums}</tr>` } },
  `<table class="csh csh-g${was ? " csh-g7" : ""}"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("행사", "ev", 1), "d")}${th(ftSort("인트라넷 이익", "ip"), "n")}${th(ftSort("장부 이익", "bp"), "n")}${th(ftSort("이익 차이", "abs"), "n tot")}${was ? th(ftSort("지난달 차이", "was"), "n") : ""}${th("확인할 것과 다른 까닭", "wy")}</tr></thead><tbody>${rows}</tbody>
<tfoot><tr class="sum"><td>이익이 다른 곳<small><span data-ft-n></span>곳</small></td><td></td>${sums}</tr>${same.length ? fixed("이익이 맞는 곳", same) : ""}${fixed("비교한 곳 모두", g.rows)}</tfoot></table>`)}</div>`;
}

// ───────── 전체 표 ─────────

/** 이 프로젝트의 이익 차이. 모델이 비교한 값(다른 곳 표의 줄, 관리팀 승인까지 끝나 표에서 뺀 줄)만 읽고, 비교하지 않은 것(행사 시작 전·전표 없음·견적 없음)은 null.
 *  why = 다른 곳 표에 까닭 줄이 있음(링크를 걸 수 있음). */
function gapOf(x: Project, g: ProfitGapModel | null | undefined): { ip: number | null; diff: number | null; why: boolean } {
  const r = g?.rows.find((q) => q.id === x.id), c = r ?? g?.excluded.rows.find((q) => q.id === x.id);
  return { ip: c ? c.iProfit : x.planRevenue ? x.planRevenue - x.planCost : null, diff: c ? c.diff : null, why: !!r?.diff };
}
const monthKey = (iso?: string) => (iso ? `${999999 - Number(iso.slice(0, 7).replace("-", ""))}|${iso.slice(0, 4)}년 ${+iso.slice(5, 7)}월` : "999999|행사일 없음");
const clientKey = (c: string) => (c ? `1|${c}` : "2|거래처 없음");

function projBody(m: ReportModel, x: Project, ip: number | null, why: boolean): string {
  const b = projectBudget(x), ref = `proj-${x.id}`, est = x.estBudget != null && x.estBudget > x.planCost;
  const left = !hasBudget(x) || x.done ? "—" : x.leadDone ? "— (팀장 승인)" : amt(b.remain, "모름");
  const tr = (label: string, note: string, v: string) => `<tr><td>${label}${sub(note)}</td><td class="n">${v}</td></tr>`;
  const ev = evRow(m, ref, 1);
  return `<p>${esc([x.id, x.client, teamName(m, x.teamId), x.done ? "완료" : "진행 중"].filter(Boolean).join(" · "))}.${why ? ` <a href="#own/gap-${encodeURIComponent(x.id)}">이익 차이 까닭</a>` : ""}</p>
<div class="cs-two"><div class="cs-calc"><table><tbody>${tr("인트라넷 이익", x.planRevenue ? `견적 ${amt(x.planRevenue)} − 실행가 ${amt(x.planCost)}` : "견적 없음", amt(ip))}${tr("장부 이익", `매출 ${amt(ledgerRevenue(x))} − 원가 ${amt(ledgerCost(x))}`, amt(ledgerProfit(x)))}${tr("예산", est ? x.estHow ?? "사전견적 × 원가율" : "실행가", hasBudget(x) ? amt(budgetOf(x)) : "—")}${tr("승인 전 지급 요청", "", `${amt(x.requested)}${unknownNote(x.requestUnknown ?? 0)}`)}${tr("남은 예산", "", left)}${x.prior ? `${tr("작년 매출", "장부 매출에 더함", amt(x.prior.revenue))}${tr("작년 원가", "장부 원가에 더함", amt(x.prior.cost))}` : ""}</tbody></table></div>
<div class="cs-calc">${ev ? `${evBtn(m, ref)}<table><tbody>${ev}</tbody></table>` : `<p class="meta">올해 장부 전표가 없습니다.</p>`}</div></div>`;
}

function allTable(m: ReportModel): string {
  const ps = shownProjects(m.projects), heads = 11;
  const rows = ps.map((x) => ({ x, rate: projectRates(x).ledger, ...gapOf(x, m.profitGap) }));
  const n = (f: (q: (typeof rows)[number]) => boolean) => rows.filter(f).length, low = (q: (typeof rows)[number]) => q.rate != null && q.rate < 10;
  const body = rows.map((q) => {
    const { x, ip, diff, rate } = q, ref = `proj-${x.id}`, rev = ledgerRevenue(x), cost = ledgerCost(x), k = [x.done ? "done" : "run", ...(low(q) ? ["low"] : [])], team = m.teams.findIndex((t) => t.id === x.teamId);
    const attrs = ` id="r-${esc(ref)}" data-code="${esc(x.id)}"${ftAttrs({ k, g: x.teamId, q: `${x.name} ${x.id} ${x.client} ${teamName(m, x.teamId)}`,
      s: { name: x.name, ev: x.event ?? null, quote: x.planRevenue, rev, plan: x.planCost, cost, ip, bp: ledgerProfit(x), diff, abs: diff == null ? null : Math.abs(diff), rate, pay: x.requested, payu: x.requestUnknown ?? 0 },
      by: { month: monthKey(x.event), team: `${team < 0 ? 99 : team}|${teamName(m, x.teamId) || "팀 없음"}`, client: clientKey(x.client) } })}`;
    const pay = x.requested ? `${amt(x.requested)}${unknownNote(x.requestUnknown ?? 0)}` : x.requestUnknown ? unknownNote(x.requestUnknown).slice(3) : "—";
    return pair(esc(ref), `<td>${caret(esc(x.name), esc(ref))}${sub(x.client)}</td><td class="d" data-l="행사">${day(x.event)}</td>${nTd("견적", x.planRevenue ? amt(x.planRevenue) : "—")}${nTd("장부 매출", amt(rev))}${nTd("실행가", x.planCost ? amt(x.planCost) : "—")}${nTd("장부 원가", amt(cost))}${nTd("인트라넷 이익", amt(ip))}${nTd("장부 이익", amt(ledgerProfit(x)))}${nTd("이익 차이", diff === 0 ? "맞음" : signedAmt(diff), " tot")}${nTd("수익률", pctPt(rate), rate != null && rate < 0 ? " bad" : "")}${nTd("낼 금액", pay)}`, heads, projBody(m, x, ip, q.why), attrs, "kid");
  }).join("");
  const sums = `<td></td>${sumTd("견적", "quote")}${sumTd("장부 매출", "rev")}${sumTd("실행가", "plan")}${sumTd("장부 원가", "cost")}${sumTd("인트라넷 이익", "ip", "", " data-ft-known")}${sumTd("장부 이익", "bp")}${sumTd("이익 차이", "diff", " tot", " data-ft-sign data-ft-known")}<td class="n" data-l="수익률" data-ft-margin="rev,cost"></td>${sumTd("낼 금액", "pay", "", ' data-ft-unk="payu"')}`;
  return `<div data-how="${esc(PROJ_HOW)}">${ftWrap("proj", { ph: "이름·번호·거래처", find: "이름·번호·거래처·팀", limit: 40,
    chips: [{ k: "all", label: "전부", n: rows.length }, { k: "run", label: "진행 중", n: n((q) => !q.x.done) }, { k: "done", label: "완료", n: n((q) => q.x.done) }, { k: "low", label: "수익률 10% 아래", n: n(low) }],
    group: { label: "팀", options: m.teams.filter((t) => ps.some((x) => x.teamId === t.id)).map((t) => [t.id, t.name] as [string, string]) },
    by: { options: [{ k: "month", label: "행사 달" }, { k: "team", label: "팀" }, { k: "client", label: "거래처" }], head: `<tr class="ft-gh sum">${ghName("개", MISS)}${sums}</tr>` } },
  `<table class="csh csh-p"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("행사", "ev", 1), "d")}${([["견적", "quote"], ["장부 매출", "rev"], ["실행가", "plan"], ["장부 원가", "cost"], ["인트라넷 이익", "ip"], ["장부 이익", "bp"]] as const).map(([l, c]) => th(ftSort(l, c), "n")).join("")}${th(ftSort("이익 차이", "abs"), "n tot")}${th(ftSort("수익률", "rate", 1), "n")}${th(ftSort("낼 금액", "pay"), "n")}</tr></thead><tbody>${body}</tbody>
<tfoot><tr class="sum"><td>합계<small><span data-ft-n></span>개${MISS}</small></td>${sums}</tr></tfoot></table>`)}</div>`;
}

// ───────── 작년 표 ─────────

/** 작년 분개장 줄로만 센 그해 매출·원가(사용자 2026-12-02 결정: 연도 고르기). */
const prevHow = (y: string) => `${y}년 분개장 행의 프로젝트 항목 두 번째 [코드]로 연결합니다(올해 표와 같은 키). 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출(장부 원가가 0원 이하면 —). 견적·예산은 지금 인트라넷에 같은 코드가 있으면 그것, 없으면 올려 둔 예전 인트라넷 목록(코드가 글자 그대로 같을 때만)이고 참고만 합니다. 프로젝트 항목이 빈 행과 연말 결산 대체 전표는 어느 프로젝트에도 반영하지 않습니다.`;
function prevTable(m: ReportModel, pv: NonNullable<ReportModel["projectsPrev"]>): { lead: string; html: string } {
  const rows = pv.rows.map((x) => ({ x, rate: projectMarginPct(x.revenue, x.cost) })).sort((a, b) => a.x.code.localeCompare(b.x.code)), thisYear = m.asOf.slice(0, 4);
  const sum = (f: (x: PrevYearProject) => number) => rows.reduce((a, q) => a + f(q.x), 0), rev = sum((x) => x.revenue), cost = sum((x) => x.cost);
  const n = (f: (q: (typeof rows)[number]) => boolean) => rows.filter(f).length, loss = (q: (typeof rows)[number]) => q.rate != null && q.rate < 0, low = (q: (typeof rows)[number]) => q.rate != null && q.rate < 10;
  const body = rows.map((q) => {
    const { x, rate } = q, ref = `projp-${x.id}`, ev = evRow(m, ref, 1);
    const attrs = ` id="r-${esc(ref)}" data-code="${esc(x.code)}"${ftAttrs({ k: [...(loss(q) ? ["loss"] : []), ...(low(q) ? ["low"] : []), ...(x.carried ? ["carried"] : [])], q: `${x.name} ${x.code} ${x.client} ${x.team}`,
      s: { name: x.name, team: x.team, rev: x.revenue, cost: x.cost, rate, quote: x.quote, bud: x.budget }, by: { team: x.team ? `1|${x.team}` : "2|팀 없음", client: clientKey(x.client) } })}`;
    const more = `<p>${esc([x.code, x.client].filter(Boolean).join(" · "))}. 견적 ${amt(x.quote)}, 예산 ${amt(x.budget)}.${x.carried ? ` ${thisYear}년에도 장부 행이 있어 올해 표에는 작년분까지 더해 나옵니다.` : ""}</p><div class="cs-calc">${ev ? `${evBtn(m, ref)}<table><tbody>${ev}</tbody></table>` : `<p class="meta">장부 전표가 없습니다.</p>`}</div>`;
    return pair(esc(ref), `<td>${caret(esc(x.name), esc(ref))}${sub(x.code)}</td><td data-l="팀">${esc(x.team || "—")}</td>${nTd("장부 매출", amt(x.revenue))}${nTd("장부 원가", amt(x.cost))}${nTd("장부 이익", amt(x.revenue - x.cost), " tot")}${nTd("수익률", pctPt(rate), loss(q) ? " bad" : "")}${nTd("견적", amt(x.quote))}${nTd("예산", amt(x.budget))}`, 8, more, attrs, "kid");
  }).join("");
  const sums = `<td></td>${sumTd("장부 매출", "rev")}${sumTd("장부 원가", "cost")}<td class="n tot" data-l="장부 이익" data-ft-less="rev,cost"></td><td class="n" data-l="수익률" data-ft-margin="rev,cost"></td>${sumTd("견적", "quote", "", " data-ft-known")}${sumTd("예산", "bud", "", " data-ft-known")}`;
  return { lead: `${pv.year}년 장부(1/1~12/31)의 프로젝트 ${cnt(rows.length)}개 · 매출 ${wonT(rev)} · 장부 원가 ${wonT(cost)} · 수익률 ${pct(marginRatio(rev, cost))}. 해를 넘긴 프로젝트는 ${pv.year}년 몫만 보입니다.`,
    html: `<div data-how="${esc(prevHow(pv.year))}">${ftWrap("projp", { ph: "이름·번호·거래처", find: "이름·번호·거래처·팀", limit: 40,
      chips: [{ k: "all", label: "전부", n: rows.length }, { k: "loss", label: "손실", n: n(loss) }, { k: "low", label: "수익률 10% 아래", n: n(low) }, { k: "carried", label: `${thisYear}년에도 이어짐`, n: n((q) => !!q.x.carried) }],
      by: { options: [{ k: "team", label: "팀" }, { k: "client", label: "거래처" }], head: `<tr class="ft-gh sum">${ghName("개")}${sums}</tr>` } },
    `<table class="csh csh-q"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("팀", "team", 1))}${th(ftSort("장부 매출", "rev"), "n")}${th(ftSort("장부 원가", "cost"), "n")}${th("장부 이익", "n tot")}${th(ftSort("수익률", "rate", 1), "n")}${th(ftSort("견적", "quote"), "n")}${th(ftSort("예산", "bud"), "n")}</tr></thead><tbody>${body}</tbody><tfoot><tr class="sum"><td>합계<small><span data-ft-n></span>개</small></td>${sums}</tr></tfoot></table>`)}</div>` };
}

// ───────── 원인·팀 목표 ─────────

function lower(m: ReportModel): string {
  const g = m.profitGap, year = m.asOf.slice(0, 4), goal = teamGoalForm(m), hasGoal = m.teams.some((t) => t.targetYear || t.targetRate != null), xs: LowerRow[] = [];
  if (g) {
    const diffRows = g.rows.filter((r) => r.diff), { iProfit: sI, bProfit: sB } = gapTotals(g.rows), un = g.unassigned, ex = g.excluded, top = [...g.summary].sort((a, b) => b.n - a.n)[0];
    const clueN = CLUE_RULES.map((c) => { const hit = diffRows.filter((r) => r.clues.some((x) => x.rule === c.key)); return { key: c.key, n: hit.length, amount: hit.reduce((a, r) => a + r.clues.filter((x) => x.rule === c.key).reduce((b, x) => b + x.amount, 0), 0) }; }).filter((c) => c.n);
    xs.push({ x: "pj-cause", label: "원인별로 모은 차이", text: top ? `원인 ${cnt(g.summary.length)}가지. 가장 많은 것은 「${top.name}」 ${cnt(top.n)}곳입니다.` : "다른 곳이 없습니다.", body: `<div id="r-gap" class="cs-calc"><p>비교한 ${cnt(g.rows.length)}개의 인트라넷 이익은 ${wonT(sI)}, 장부 이익은 ${wonT(sB)}, 차이는 <b>${signedWonT(sB - sI)}</b>입니다.${ex.n ? ` 관리팀 승인까지 끝난 ${cnt(ex.n)}개는 정산이 끝나 뺐습니다.` : ""}</p>
${table(["원인", "프로젝트|n", "수익 금액 차이|n"], g.summary.map((c) => `<tr><td>${c.stays === "수정하면 없어짐" ? `<span class="warn">${esc(c.name)}</span>` : esc(c.name)}<span class="sub">${esc(c.stays)} · ${esc(c.todo)}</span></td><td class="n">${cnt(c.n)}</td><td class="n">${signedAmt(c.amount)}</td></tr>`),
  `<tr><th>합계 = 장부 이익 ${amt(sB)} − 인트라넷 이익 ${amt(sI)}</th><td class="n">${cnt(diffRows.length)}</td><td class="n">${signedAmt(sB - sI)}</td></tr>`)}<p class="meta">${esc(GAP_HOW)}</p></div>` });
    xs.push({ x: "pj-kinds", label: "원인을 짚는 규칙", text: `규칙 ${cnt(CLUE_RULES.length)}가지 가운데 ${cnt(clueN.length)}가지가 이번에 걸렸습니다.`, body: `<div id="r-gap-clues"><div id="r-gap-kinds">${table(["구분", "원인", "무엇을 보고 짚나", "프로젝트|n", "영향 금액|n"], CLUE_RULES.map((c) => { const x = clueN.find((y) => y.key === c.key); return `<tr${x ? "" : ` class="clue-zero"`}><td>${esc(c.side)}</td><td>${esc(c.name)}</td><td class="c-name">${esc(c.how)}</td><td class="n">${x ? cnt(x.n) : "—"}</td><td class="n">${x ? amt(x.amount) : "—"}</td></tr>`; }))}</div></div>` });
    xs.push({ x: "pj-etc", label: "회사 이익과 다른 까닭", text: "장부를 다 정리해도 프로젝트 이익의 합과 회사 영업이익은 다릅니다.", body: `<div class="cs-calc">${table(["무엇", "차이 사유"], [
  `<tr><td>판관비(급여·사무실·공통 경비)</td><td>인트라넷 이익에는 없음. 회사 영업이익은 프로젝트 이익에서 이것을 더 제외한 금액이라, 장부가 다 맞아도 인트라넷 이익이 늘 더 큼. 금액은 「매출·이익」의 판매비와관리비</td></tr>`,
  `<tr><td>프로젝트 코드가 없는 원가·매출</td><td>회사 전체에는 있지만 프로젝트별 이익에서는 빠짐: 원가 ${wonT(un.cost)} · 매출 ${wonT(un.revenue)}(${cnt(un.lines)}행). 어느 프로젝트분인지 알 수 없어 위에 나누지 않음. 위하고에서 프로젝트를 반영하면 다음 수집부터 자동으로 이어짐</td></tr>`,
  `<tr><td>기간</td><td>인트라넷은 프로젝트 전체를 한 번에, 장부는 전표 날짜의 해에 반영. 해를 넘긴 프로젝트는 작년 분개장분을 더해 비교</td></tr>`,
  `<tr><td>장부에만 있는 손익</td><td>프로젝트가 아닌 매출·원가, 감가상각, 이자 같은 것은 인트라넷에 없음</td></tr>`,
])}</div>` });
    if (g.uncompared.length) xs.push({ x: "pj-un", label: "비교하지 않은 프로젝트", text: `${cnt(g.uncompared.length)}개. 행사 시작 전이거나 견적·전표가 없는 것입니다.`, body: `<ul class="check-list">${g.uncompared.map((u) => `<li>${esc(u.name)} · ${esc(u.reason)}</li>`).join("")}</ul>` });
  }
  if (goal) xs.push({ x: "pj-goal", label: "팀 목표", text: `${year}년 매출·수익률 목표를 ${hasGoal ? "고칩니다" : "넣습니다. 아직 비어 있습니다"}.`, body: goal });
  if (m.extra?.stages) xs.push({ x: "pj-stage", label: "진행 단계", text: "프로젝트마다 어느 단계에 있고 어디서 멈췄는지 봅니다.", body: `<div id="r-o-stage">${m.extra.stages}</div>` });
  if (m.extra?.backlog) xs.push({ x: "pj-backlog", label: "수주 잔고", text: "견적 가운데 아직 매출로 잡히지 않은 금액입니다(참고).", body: `<div id="r-o-backlog">${m.extra.backlog}</div>` });
  xs.push({ x: "pj-how", label: "계산 방법", text: "예산, 남은 예산, 수익률을 어떻게 셌는지 봅니다.", body: `<p>${esc(PROJ_HOW)}</p>${m.projectsPrev?.rows.length ? `<p>${esc(prevHow(m.projectsPrev.year))}</p>` : ""}` });
  return lowerTable(xs);
}

/** rep = 지금 낼 월간 보고의 모델(이익이 다른 곳), m = 본인 모델(전체 표·작년 표·아래 목록). */
export function renderProj(rep: ReportModel, m: ReportModel): string {
  const g = rep.profitGap, held = heldBy("gap", rep.holds ?? []), diffN = g ? gapTotals(g.rows).diffN : 0, left = gapRows(g).length, fix = g?.rows.filter((r) => r.diff && gapGroup(r).k === "fix").length ?? 0;
  const lead = !g ? "분개장과 인트라넷 프로젝트 목록을 수집하면 나옵니다."
    : held.length ? `${held.map((h) => `${h.name} ${h.state}`).join(", ")}라 판단을 미뤘습니다. 자료를 다시 받으면 판단합니다.`
    : !diffN ? "비교한 곳은 모두 이익이 맞습니다."
    : `이익이 다른 ${cnt(diffN)}곳 가운데 확인이 안 끝난 것은 ${cnt(left)}곳입니다.${fix ? ` 노란 줄 ${cnt(fix)}곳은 고치면 맞춰집니다.` : " 고칠 것은 없습니다."}`;
  const bad = g && !g.balanced ? " 원인별 합이 차이와 어긋난 줄이 있습니다." : "", pv = m.projectsPrev?.rows.length ? m.projectsPrev : null, p = pv && prevTable(m, pv), n = shownProjects(m.projects).length;
  const spans: Span[] = [
    { k: "d", name: "이익이 다른 곳", title: "월간 보고에 들어가는 프로젝트 이익 차이", lead: lead + bad, html: g ? gapTable(rep, g, m) : `<p class="meta">인트라넷 프로젝트 목록이 없어 비교하지 못했습니다.</p>` },
    { k: "all", name: "전체 표", title: `${m.asOf.slice(0, 4)}년 프로젝트 ${cnt(n)}개`, lead: "견적·실행가는 인트라넷, 매출·원가는 장부 값입니다. 해를 넘긴 프로젝트는 작년분까지 더했습니다.", html: allTable(m) },
    ...(pv && p ? [{ k: "p", name: `${pv.year}년`, title: `${pv.year}년 프로젝트`, lead: p.lead, html: p.html }] : []),
    { k: "etc", name: "원인·팀 목표", title: "원인별로 모아 보기와 팀 목표", lead: "차이를 원인별로 모은 표, 팀 목표 넣기, 진행 단계와 수주 잔고입니다.", html: lower(m) },
  ];
  return sheetBox("r-o-proj", spans, `<a class="btn pri" href="#report/month">월간 보고 열기</a>`, "");
}

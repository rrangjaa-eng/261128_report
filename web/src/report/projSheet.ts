// 프로젝트 화면 한 장(사용자 승인 2026-12-25): 월간 보고에 들어가는 「이익이 다른 곳」 · 「계산서가 다른 곳」 · 전체 표 · 작년 표. 줄을 누르면 바로 아래에서 까닭과 전표를 본다.
// 숫자와 판정은 읽기만 한다: 차이 = 대표 보고 모델의 profitGap(calc/profitgap.ts), 확인이 안 끝난 것 = summary.ts gapRows(현황·확인표와 같은 수).
import type { InvoiceGapModel, PrevYearProject, ProfitGapModel, ProfitGapRow, Project, ReportModel } from "./model";
import { budgetOf, hasBudget, ledgerCost, ledgerProfit, ledgerRevenue, projectBudget, projectRates, shownProjects } from "./derive";
import { profitRatio, projectMargin, projectMarginPct, marginRatio } from "../calc/profit";
import { esc } from "./format";
import { ftAttrs, ftSort, ftWrap, type FtChip } from "./filterTable";
import { caret, day, ghName, lowerTable, nTd, pair, sheetBox, sub, sumTd, th, type LowerRow, type Span } from "./sheet";
import { evBtn, evRow } from "./ownRow";
import { table, teamName } from "./docs";
import { CLUE_RULES } from "../calc/gapclues";
import { payLabel } from "../calc/payreq";
import { amt, cnt, pct, pctPt, signedAmt, signedWonT, unknownNote, wonT } from "../calc/money";
import { askWhy, howBox, howSrc, howTable, type How, say, howRows, sayHtml } from "../calc/how";
import { REOPENED } from "../calc/judge";
import { heldBy, type JudgeKind } from "../calc/freshness";
import { BUDGET_LEFT_HOW, SPENT_HOW } from "../calc/budget";
import { AUTO_ENDED, GAP_CAUSES, gapTotals } from "../calc/profitgap";
import { gapRows } from "../summary";

/** 전체 표의 계산 방법: 표 아래 「계산 방법」 줄과 근거 서랍이 함께 읽는다. */
const PROJ_HOW: How = [
  ["예산", "실행가와 「사전견적 × 원가율」 중 큰 쪽", "실행가는 쓸 때마다 늘어 미리 보는 예산으로 모자람"],
  ["원가율 1순위", "1 − 팀 목표 수익률"],
  ["원가율 2순위", "그 팀 완료된 프로젝트의 장부 원가 ÷ 장부 매출", "3개 이상 있을 때"],
  ["원가율 3순위", "회사 전체의 같은 비율", "그것도 없으면 70%"],
  ["남은 예산", BUDGET_LEFT_HOW, "완료된 프로젝트는 0"],
  ["쓴 금액", SPENT_HOW],
  ["자금 전망", "남은 예산에 부가세를 더해 「예상」 지출로 따로 넣음", "팀장 승인(정산 끝)이 난 프로젝트는 넣지 않음"],
  ["수익률", "(장부 매출 − 장부 원가) ÷ 장부 매출", "장부 매출이나 장부 원가가 아직 없으면 —"],
  ["장부 금액", "위하고 장부의 프로젝트 행", "해를 넘긴 프로젝트는 재작년·작년분 포함"],
  ["전표 부호", "매출 +, 원가 −", "합계가 지금까지 이익"],
  ["보이는 프로젝트", "인트라넷 목록에서 팀장 승인까지 완료된 것만"],
];
/** 이익 차이의 계산 방법. */
const GAP_HOW: How = [
  ["기준", "장부", "인트라넷 이익은 대어 보는 값으로만 쓰고 보고 숫자에는 반영하지 않음"],
  ["인트라넷 이익", "견적금액 − 실행가", "견적금액이 없으면 사전견적"],
  ["장부 이익", "장부 매출 − 장부 원가", "프로젝트 코드가 붙은 행, 해를 넘긴 것은 재작년·작년분 포함"],
  ["= 이익 차이", "장부 이익 − 인트라넷 이익", "+면 장부 이익이 더 큼"],
  ["원인별 금액", "차이를 원인마다 나눔", "모두 더하면 차이와 원 단위로 같음"],
  ["지급 요청", "같은 프로젝트 코드·금액의 원가·판관비 전표가 없는 것만", "부가세를 뺀(÷1.1) 금액으로, 원가 차이가 남는 만큼만"],
  ["프로젝트 수", "원인이 여럿인 프로젝트는 원인마다 셈", "그래서 수가 겹침"],
  ["수익률", "이익 ÷ 견적(인트라넷) 또는 장부 매출(장부)", "장부 원가가 0원 이하면 장부 수익률은 —"],
];

/** 계산서가 다른 곳의 계산 방법. */
const INV_HOW: How = [
  ["인트라넷 계산서", "인트라넷 프로젝트 목록의 「계산서」 칸", "비어 있으면 0원. 대어 보는 값으로만 쓰고 보고 숫자에는 반영하지 않음"],
  ["장부 매출", "이 프로젝트 코드가 붙은 매출 전표", "받아 둔 재작년·작년 장부 포함"],
  ["장부 선수금", "이 프로젝트 코드로 남아 있는 선수금", "행사 전에 먼저 낸 계산서는 매출이 아니라 선수금으로 잡힘"],
  ["= 차이", "장부 매출 + 장부 선수금 − 인트라넷 계산서", "−면 장부가 적음"],
  ["비교한 곳", "인트라넷 목록의 모든 프로젝트", "행사 시작 전과 팀장 승인 전도 포함. 예전 인트라넷 파일이 있으면 올해 장부에만 있는 코드도 포함"],
  ["거래처 소계", "거래처로 묶어 소계가 0원이면 코드만 서로 바뀌었을 수 있음"],
];

/** 팀 목표 두 칸의 뜻과 쓰는 곳. */
const GOAL_HOW: How = [
  ["매출", "한 해 매출 목표", "대표 보고는 연 목표 대비 올해 누계 실적만 보임"],
  ["수익률", "팀 총이익률 목표(%)", "월간 대표 보고 팀 표에서 실제와 비교"],
  ["팀 총이익", "매출 − 원가 − 프로젝트 코드가 붙은 판관비"],
  ["예산에도 사용", "사전견적 × (1 − 목표 수익률)", "프로젝트 예산"],
];

/** 팀 목표(매출·수익률) 넣는 칸. 수익률은 프로젝트 예산의 원가율에도 쓰여 프로젝트 화면에 둔다(사용자 2026-12-04 「찾기 편한 곳으로」). */
function teamGoalForm(m: ReportModel): string {
  const goalOf = (t: ReportModel["teams"][number]) => t.targetYear;
  const real = m.teams.filter((t) => t.id !== "unknown");
  return real.length ? `<div class="no-print" id="r-team-goal">
<form class="own-goals" id="own-targets" data-year="${m.asOf.slice(0, 4)}">${real.map((t) => `<label><span>${esc(t.name)} 매출</span><input name="${esc(t.id)}" inputmode="numeric" autocomplete="off" value="${goalOf(t) ? amt(goalOf(t)) : ""}" placeholder="없음"><span>원</span></label><label><span>${esc(t.name)} 수익률</span><input name="${esc(t.id)}:rate" inputmode="decimal" autocomplete="off" value="${t.targetRate != null ? t.targetRate : ""}" placeholder="없음"><span>%</span></label>`).join("")}<button type="submit" class="tool-btn">저장</button><span class="meta own-targets-msg" role="status"></span></form>
${howTable(GOAL_HOW)}</div>` : "";
}

const CLUE = new Map(CLUE_RULES.map((c) => [c.key, c]));
/** 건별 추정 원인(calc/gapclues.ts, 사용자 2026-12-08): 앞 3개는 늘 보이고 나머지는 「다른 추정」으로 접는다. 원인마다 근거(장부 줄·요청)를 펼쳐 본다. */
function clueList(cs: ProfitGapRow["clues"], ref: string, show = 3): string {
  if (!cs.length) return "";
  const one = (c: (typeof cs)[number]) => {
    const r = CLUE.get(c.rule);
    const ev = [...c.lines.map((l) => `<tr><td>${day(l.date, ref)}</td><td>${esc(l.project)}</td><td class="c-name">${esc(l.account)}<span class="sub">${esc(l.trade)}</span></td><td class="n">${amt(l.amount)}</td></tr>`),
      ...c.reqs.map((q) => `<tr><td>요청 ${esc(payLabel(q.no, q.id))}</td><td></td><td class="c-name">${esc(q.partner)}</td><td class="n">${amt(q.amount)}</td></tr>`)];
    const head = `<b>${esc(r?.name ?? c.rule)}</b> <span class="clue-amt">${amt(c.amount)}</span> <span class="clue-side">${esc(r?.side ?? "")}</span><span class="clue-text">${say(c.text)}</span>`;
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
</tbody></table>${r.note ? `<p class="meta">${say(r.note)}</p>` : ""}`;

// ───────── 이익이 다른 곳 ─────────

const STAYS = new Map<string, string>(GAP_CAUSES.map((c) => [c.key, c.stays])), TODO = new Map<string, string>(GAP_CAUSES.map((c) => [c.key, c.todo]));
/** 장부나 인트라넷을 고치면 없어지는 원인(원인을 못 찾은 것도 사람이 봐야 한다). */
const isFix = (key: string) => STAYS.get(key) === "고치면 맞춰짐" || key === "unknown";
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

/** 전체 표 소계·합계의 이름 칸: 인트라넷과 비교하지 않은 수(이익 합에는 들고 차이 합에는 안 든다). */
const MISS = `<span data-ft-miss="diff" data-ft-label="비교 안 함"></span>`;

/** listed = 전체 표에 그 프로젝트 줄이 있음(팀장 승인 전은 없음). */
function gapBody(r: ProfitGapRow, listed: boolean, ref: string): string {
  const state = r.v?.state === "끝남" ? (AUTO_ENDED.has(r.v.rule) ? "시스템이 끝냄" : "확인함") : r.v?.state === "지켜보는 중" || r.v?.state === "판단 못 함" ? r.v.why : "";
  return `<p>${sayHtml(`${esc([r.code, r.approval, r.closed ? "완료" : "", state].filter(Boolean).join(" · "))}. 수익률은 인트라넷 ${pct(profitRatio(r.quote, r.iProfit))}, 장부 ${pct(projectMargin(r.revenue, r.cost))}입니다.${listed ? ` <a href="#own/proj-${encodeURIComponent(r.id)}">장부 전표</a>` : ""}`)}</p>
<div class="gap-why cs-calc">${clueList(r.clues, ref)}${bridge(r)}</div>`;
}

function gapTable(rep: ReportModel, g: ProfitGapModel, m: ReportModel): string {
  const listed = new Set(shownProjects(m.projects).map((x) => x.id));
  const diffs = g.rows.filter((r) => r.diff).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code)), same = g.rows.filter((r) => !r.diff);
  const was = rep.prevMonth?.gaps, cols = was ? 7 : 6;
  const n = (f: (r: ProfitGapRow) => boolean) => diffs.filter(f).length;
  const chips: FtChip[] = [{ k: "all", label: "전체", n: diffs.length }, { k: "fix", label: "고치면 맞춰짐", n: n((r) => r.parts.some((p) => isFix(p.key))) },
    ...[...CLUE_RULES.map((c) => ({ k: `c-${c.key}`, label: c.name, n: n((r) => r.clues.some((x) => x.rule === c.key)) })), ...g.summary.map((c) => ({ k: c.key, label: c.name, n: n((r) => r.parts.some((p) => p.key === c.key)) }))].sort((a, b) => b.n - a.n)].filter((c) => c.k === "all" || c.n);
  const rows = diffs.map((r) => {
    const grp = gapGroup(r), nd = grp.k === "fix", parts = biggest(r), why = parts.map((p) => `${p.name} ${signedAmt(p.amount)}`).join(" · "), x = `g-${esc(r.id)}`;
    const act = nd ? parts.find((p) => isFix(p.key)) : undefined;
    const k = [...r.parts.map((p) => p.key), ...r.clues.map((c) => `c-${c.rule}`), ...(r.parts.some((p) => isFix(p.key)) ? ["fix"] : [])];
    const attrs = ` id="r-gap-${esc(r.id)}" data-code="${esc(r.code)}"${ftAttrs({ k, q: `${r.name} ${r.code} ${r.approval} ${why} ${r.clues.map((c) => `${CLUE.get(c.rule)?.name ?? ""} ${c.text}`).join(" ")}`,
      s: { name: r.name, ev: r.event ?? null, ip: r.iProfit, bp: r.bProfit, diff: r.diff, abs: Math.abs(r.diff), was: was ? was[r.id] ?? null : null }, by: { state: `${GROUPS.indexOf(grp)}|${grp.name}` } })}`;
    const ask = act ? `${TODO.get(act.key) ?? ""}.` : r.v?.rule === REOPENED ? "다시 연 것입니다." : "";
    return pair(x, `<td>${caret(esc(r.name), x)}${sub(r.code)}</td><td class="d" data-l="행사">${day(r.event, m.asOf)}</td>${nTd("인트라넷 이익", amt(r.iProfit))}${nTd("장부 이익", amt(r.bProfit))}${nTd("이익 차이", signedAmt(r.diff), " tot")}${was ? nTd("지난달 차이", signedAmt(was[r.id])) : ""}<td class="wy">${askWhy(ask, why)}</td>`, cols, gapBody(r, listed.has(r.id), m.asOf), attrs, `kid${nd ? " nd" : ""}`);
  }).join("");
  const fixed = (label: string, xs: ProfitGapRow[], open = "") => { const t = gapTotals(xs);
    return `<tr class="sum"><td>${open || label}<small>${cnt(xs.length)}곳</small></td><td></td>${nTd("인트라넷 이익", amt(t.iProfit))}${nTd("장부 이익", amt(t.bProfit))}${nTd("이익 차이", signedAmt(t.diff), " tot")}${was ? "<td></td>" : ""}<td class="wy"></td></tr>`; };
  const sums = `${sumTd("인트라넷 이익", "ip")}${sumTd("장부 이익", "bp")}${sumTd("이익 차이", "diff", " tot", " data-ft-sign")}${was ? "<td></td>" : ""}<td class="wy"></td>`;
  return `<div id="r-gap-rows" data-how>${howSrc(GAP_HOW)}${ftWrap("gap", { chips, chipMax: 3, moreLabel: "다른 원인", find: "이름·번호·원인", ph: "이름·번호·원인",
    by: { options: [{ k: "state", label: "확인할 것" }], head: `<tr class="ft-gh sum">${ghName("곳")}<td></td>${sums}</tr>` } },
  `<table class="csh csh-g${was ? " csh-g7" : ""}"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("행사", "ev", 1), "d")}${th(ftSort("인트라넷 이익", "ip"), "n")}${th(ftSort("장부 이익", "bp"), "n")}${th(ftSort("이익 차이", "abs"), "n tot")}${was ? th(ftSort("지난달 차이", "was"), "n") : ""}${th("확인할 것과 다른 까닭", "wy")}</tr></thead><tbody>${rows}</tbody>
<tfoot><tr class="sum"><td>이익이 다른 곳<small><span data-ft-n></span>곳</small></td><td></td>${sums}</tr>${same.length ? fixed("이익이 맞는 곳", same) : ""}${fixed("비교한 곳 모두", g.rows)}</tfoot></table>`)}</div>`;
}

/** 기대는 자료가 오래됐거나 일부만 왔으면 판단을 미룬 까닭(calc/freshness.ts). 비면 판단한다. 두 표가 함께 쓴다. */
const heldSay = (kind: JudgeKind, m: ReportModel): string => { const h = heldBy(kind, m.holds ?? []); return h.length ? `${h.map((x) => `${x.name} ${x.state}`).join(", ")}라 판단을 미뤘습니다. 자료를 다시 받으면 판단합니다.` : ""; };

// ───────── 계산서가 다른 곳 ─────────

type InvRow = InvoiceGapModel["rows"][number];
/** 이만큼까지는 끝수 차이로 본다(원). */
const INV_ODD = 100;
const INV_GROUPS = { less: "1|장부가 적은 곳", more: "2|장부가 많은 곳", odd: "3|끝수만 다른 곳" } as const;
const invGroup = (r: InvRow): keyof typeof INV_GROUPS => (Math.abs(r.diff) <= INV_ODD ? "odd" : r.diff < 0 ? "less" : "more");
/** 확인할 것. 까닭은 모르므로 볼 곳만 적는다. ev = 근거 전표가 있음(합이 0원인 것과 전표가 없는 것은 다르다). */
const invAsk = (r: InvRow, ev: boolean): string => (invGroup(r) === "odd" ? "끝수 차이입니다."
  : !r.listed ? "인트라넷 목록에 없는 코드입니다. 전표에 적은 코드가 맞는지 봅니다."
  : r.diff > 0 ? "다른 프로젝트 전표가 이 코드로 들어왔는지, 인트라넷 「계산서」 칸이 덜 적혔는지 봅니다."
  : ev && !r.revenue && !r.advance ? "이 코드의 전표가 서로 지워져 0원입니다. 취소한 계산서가 인트라넷에 남았는지 봅니다."
  : !r.revenue && !r.advance ? "이 코드로 잡힌 매출과 선수금이 없습니다. 전표에 다른 코드가 붙었는지 봅니다."
  : "매출 전표에 코드가 빠졌는지, 다른 코드가 붙었는지, 인트라넷 「계산서」 칸이 맞는지 봅니다.");

function invTable(m: ReportModel, g: InvoiceGapModel, held: boolean): string {
  const cols = 7, n = (k: keyof typeof INV_GROUPS) => g.rows.filter((r) => invGroup(r) === k).length;
  const rows = g.rows.map((r) => {
    const x = `bill-${esc(r.id)}`, k = invGroup(r), start = r.eventStart ?? r.event, early = !!start && start > m.asOf, ask = held ? "" : invAsk(r, !!m.evidence[`bill-${r.id}`]?.length), state = [early ? "행사 시작 전" : "", r.approval].filter(Boolean).join(" · "), ev = evRow(m, `bill-${r.id}`, 1);
    const attrs = ` id="r-${x}" data-code="${esc(r.code)}"${ftAttrs({ k: [k], q: `${r.name} ${r.code} ${r.client} ${state} ${ask}`,
      s: { name: r.name, ev: r.event ?? null, inv: r.invoiced, rev: r.revenue, adv: r.advance, diff: r.diff, abs: Math.abs(r.diff) }, by: { way: INV_GROUPS[k], client: clientKey(r.client) } })}`;
    const body = `<p>${esc([r.code, r.client, state].filter(Boolean).join(" · "))}</p>
<div class="cs-two"><div class="cs-calc">${howTable(howRows(["장부 매출", r.revenue], ["+ 장부 선수금", r.advance], ["− 인트라넷 계산서", r.invoiced], ["= 차이", signedWonT(r.diff)]))}</div>
<div class="cs-calc">${ev ? `${evBtn(m, `bill-${r.id}`)}<table><tbody>${ev}</tbody></table>` : `<p class="meta">이 코드로 잡힌 매출·선수금 전표가 없습니다.</p>`}</div></div>`;
    return pair(x, `<td>${caret(esc(r.name), x)}${sub(r.code)}</td><td class="d" data-l="행사">${day(r.event, m.asOf)}</td>${nTd("인트라넷 계산서", amt(r.invoiced))}${nTd("장부 매출", amt(r.revenue))}${nTd("장부 선수금", amt(r.advance))}${nTd("차이", signedAmt(r.diff), " tot")}<td class="wy">${askWhy(ask, early ? "행사 시작 전" : "")}</td>`, cols, body, attrs, "kid");
  }).join("");
  const sums = `${sumTd("인트라넷 계산서", "inv")}${sumTd("장부 매출", "rev")}${sumTd("장부 선수금", "adv")}${sumTd("차이", "diff", " tot", " data-ft-sign")}<td class="wy"></td>`;
  return `<div data-how>${howSrc(INV_HOW)}${ftWrap("inv", { find: "이름·번호·거래처", ph: "이름·번호·거래처",
    chips: [{ k: "all", label: "전체", n: g.rows.length }, { k: "less", label: "장부가 적은 곳", n: n("less") }, { k: "more", label: "장부가 많은 곳", n: n("more") }, { k: "odd", label: "끝수만 다른 곳", n: n("odd") }].filter((c) => c.k === "all" || c.n),
    by: { options: [{ k: "way", label: "차이 방향" }, { k: "client", label: "거래처" }], shut: [], head: `<tr class="ft-gh sum">${ghName("곳")}<td></td>${sums}</tr>` } },
  `<table class="csh csh-g csh-g7"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("행사", "ev", 1), "d")}${th(ftSort("인트라넷 계산서", "inv"), "n")}${th(ftSort("장부 매출", "rev"), "n")}${th(ftSort("장부 선수금", "adv"), "n")}${th(ftSort("차이", "abs"), "n tot")}${th("확인할 것", "wy")}</tr></thead><tbody>${rows}</tbody>
<tfoot><tr class="sum"><td>합계<small><span data-ft-n></span>곳</small></td><td></td>${sums}</tr></tfoot></table>`)}</div>`;
}
function invSpan(m: ReportModel): Span[] {
  const g = m.invoiceGap;
  if (!g) return [];
  const wait = heldSay("invoice", m);
  const lead = [wait || (g.rows.length ? `비교한 ${cnt(g.n)}곳 가운데 ${cnt(g.rows.length)}곳은 인트라넷 계산서와 장부 금액이 다릅니다.` : g.n ? `비교한 ${cnt(g.n)}곳은 모두 맞습니다.` : g.unread.length ? "" : "비교할 프로젝트가 없습니다."),
    g.noPrev ? "작년 분개장이 없어 작년에 낸 계산서는 장부에 없는 것으로 보일 수 있습니다." : g.noPrev2 ? "재작년 분개장이 없어 재작년에 낸 계산서는 장부에 없는 것으로 보일 수 있습니다." : "",
    g.noOld ? "예전 인트라넷 프로젝트 파일이 없어 장부에만 있는 코드는 비교하지 못했습니다." : "",
    g.unread.length ? `계산서 칸을 못 읽은 ${cnt(g.unread.length)}곳(${g.unread.join(", ")})은 비교하지 못했습니다.` : ""].filter(Boolean).join("\n");
  return [{ k: "inv", name: "계산서가 다른 곳", title: "인트라넷 계산서와 장부 매출이 다른 프로젝트", lead, html: g.rows.length ? invTable(m, g, !!wait) : "" }];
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
<div class="cs-two"><div class="cs-calc"><table><tbody>${tr("인트라넷 이익", x.planRevenue ? `견적 ${amt(x.planRevenue)} − 실행가 ${amt(x.planCost)}` : "견적 없음", amt(ip))}${tr("장부 이익", `매출 ${amt(ledgerRevenue(x))} − 원가 ${amt(ledgerCost(x))}`, amt(ledgerProfit(x)))}${tr("예산", est ? x.estHow ?? "사전견적 × 원가율" : "실행가", hasBudget(x) ? amt(budgetOf(x)) : "—")}${tr("승인 전 지급 요청", "", `${amt(x.requested)}${unknownNote(x.requestUnknown ?? 0)}`)}${tr("남은 예산", "", left)}${x.prior ? `${tr("앞선 해 매출", "재작년·작년 전표, 장부 매출에 포함", amt(x.prior.revenue))}${tr("앞선 해 원가", "재작년·작년 전표, 장부 원가에 포함", amt(x.prior.cost))}` : ""}</tbody></table></div>
<div class="cs-calc">${ev ? `${evBtn(m, ref)}<table><tbody>${ev}</tbody></table>` : `<p class="meta">장부 전표가 없습니다.</p>`}</div></div>`;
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
    return pair(esc(ref), `<td>${caret(esc(x.name), esc(ref))}${sub(x.client)}</td><td class="d" data-l="행사">${day(x.event, m.asOf)}</td>${nTd("견적", x.planRevenue ? amt(x.planRevenue) : "—")}${nTd("장부 매출", amt(rev))}${nTd("실행가", x.planCost ? amt(x.planCost) : "—")}${nTd("장부 원가", amt(cost))}${nTd("인트라넷 이익", amt(ip))}${nTd("장부 이익", amt(ledgerProfit(x)))}${nTd("이익 차이", diff === 0 ? "맞음" : signedAmt(diff), " tot")}${nTd("수익률", pctPt(rate), rate != null && rate < 0 ? " bad" : "")}${nTd("낼 금액", pay)}`, heads, projBody(m, x, ip, q.why), attrs, "kid");
  }).join("");
  const sums = `<td></td>${sumTd("견적", "quote")}${sumTd("장부 매출", "rev")}${sumTd("실행가", "plan")}${sumTd("장부 원가", "cost")}${sumTd("인트라넷 이익", "ip", "", " data-ft-known")}${sumTd("장부 이익", "bp")}${sumTd("이익 차이", "diff", " tot", " data-ft-sign data-ft-known")}<td class="n" data-l="수익률" data-ft-margin="rev,cost"></td>${sumTd("낼 금액", "pay", "", ' data-ft-unk="payu"')}`;
  return `<div data-how>${howSrc(PROJ_HOW)}${ftWrap("proj", { ph: "이름·번호·거래처", find: "이름·번호·거래처·팀",
    chips: [{ k: "all", label: "전부", n: rows.length }, { k: "run", label: "진행 중", n: n((q) => !q.x.done) }, { k: "done", label: "완료", n: n((q) => q.x.done) }, { k: "low", label: "수익률 10% 아래", n: n(low) }],
    group: { label: "팀", options: m.teams.filter((t) => ps.some((x) => x.teamId === t.id)).map((t) => [t.id, t.name] as [string, string]) },
    by: { options: [{ k: "month", label: "행사 달" }, { k: "team", label: "팀" }, { k: "client", label: "거래처" }], head: `<tr class="ft-gh sum">${ghName("개", MISS)}${sums}</tr>` } },
  `<table class="csh csh-p"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("행사", "ev", 1), "d")}${([["견적", "quote"], ["장부 매출", "rev"], ["실행가", "plan"], ["장부 원가", "cost"], ["인트라넷 이익", "ip"], ["장부 이익", "bp"]] as const).map(([l, c]) => th(ftSort(l, c), "n")).join("")}${th(ftSort("이익 차이", "abs"), "n tot")}${th(ftSort("수익률", "rate", 1), "n")}${th(ftSort("낼 금액", "pay"), "n")}</tr></thead><tbody>${body}</tbody>
<tfoot><tr class="sum"><td>합계<small><span data-ft-n></span>개${MISS}</small></td>${sums}</tr></tfoot></table>`)}</div>`;
}

// ───────── 작년·재작년 표 ─────────

/** 앞 해 분개장 줄로만 센 그해 매출·원가(사용자 2026-12-02 결정: 연도 고르기). */
const prevHow = (y: string): How => [
  ["연결", `${y}년 분개장 행의 프로젝트 항목 두 번째 [코드]`, "올해 표와 같은 키"],
  ["수익률", "(장부 매출 − 장부 원가) ÷ 장부 매출", "장부 원가가 0원 이하면 —"],
  ["견적·예산", "지금 인트라넷에 같은 코드가 있으면 그것", "없으면 올려 둔 예전 목록에서 코드가 글자 그대로 같은 것. 참고만 함"],
  ["뺀 전표", "프로젝트 항목이 빈 행과 연말 결산 대체 전표", "어느 프로젝트에도 반영하지 않음"],
];
/** key: 근거 열쇠와 찾기 상자 이름(작년 projp, 재작년 projp2). */
function prevTable(m: ReportModel, pv: NonNullable<ReportModel["projectsPrev"]>, key: "projp" | "projp2"): { lead: string; html: string } {
  const rows = pv.rows.map((x) => ({ x, rate: projectMarginPct(x.revenue, x.cost) })).sort((a, b) => a.x.code.localeCompare(b.x.code)), thisYear = m.asOf.slice(0, 4);
  const sum = (f: (x: PrevYearProject) => number) => rows.reduce((a, q) => a + f(q.x), 0), rev = sum((x) => x.revenue), cost = sum((x) => x.cost);
  const n = (f: (q: (typeof rows)[number]) => boolean) => rows.filter(f).length, loss = (q: (typeof rows)[number]) => q.rate != null && q.rate < 0, low = (q: (typeof rows)[number]) => q.rate != null && q.rate < 10;
  const body = rows.map((q) => {
    const { x, rate } = q, ref = `${key}-${x.id}`, ev = evRow(m, ref, 1);
    const attrs = ` id="r-${esc(ref)}" data-code="${esc(x.code)}"${ftAttrs({ k: [...(loss(q) ? ["loss"] : []), ...(low(q) ? ["low"] : []), ...(x.carried ? ["carried"] : [])], q: `${x.name} ${x.code} ${x.client} ${x.team}`,
      s: { name: x.name, team: x.team, rev: x.revenue, cost: x.cost, rate, quote: x.quote, bud: x.budget }, by: { team: x.team ? `1|${x.team}` : "2|팀 없음", client: clientKey(x.client) } })}`;
    const more = `${howTable(howRows(["프로젝트", [x.code, x.client].filter(Boolean).join(" · ")], ["견적", amt(x.quote)], ["예산", amt(x.budget)], !!x.carried && [`${thisYear}년 장부에도 있음`, "올해 표에는 이 해 몫까지 더해 나옴"]))}<div class="cs-calc">${ev ? `${evBtn(m, ref)}<table><tbody>${ev}</tbody></table>` : `<p class="meta">장부 전표가 없습니다.</p>`}</div>`;
    return pair(esc(ref), `<td>${caret(esc(x.name), esc(ref))}${sub(x.code)}</td><td data-l="팀">${esc(x.team || "—")}</td>${nTd("장부 매출", amt(x.revenue))}${nTd("장부 원가", amt(x.cost))}${nTd("장부 이익", amt(x.revenue - x.cost), " tot")}${nTd("수익률", pctPt(rate), loss(q) ? " bad" : "")}${nTd("견적", amt(x.quote))}${nTd("예산", amt(x.budget))}`, 8, more, attrs, "kid");
  }).join("");
  const sums = `<td></td>${sumTd("장부 매출", "rev")}${sumTd("장부 원가", "cost")}<td class="n tot" data-l="장부 이익" data-ft-less="rev,cost"></td><td class="n" data-l="수익률" data-ft-margin="rev,cost"></td>${sumTd("견적", "quote", "", " data-ft-known")}${sumTd("예산", "bud", "", " data-ft-known")}`;
  return { lead: `${pv.year}년 장부(1/1~12/31)의 프로젝트 ${cnt(rows.length)}개 · 매출 ${wonT(rev)} · 장부 원가 ${wonT(cost)} · 수익률 ${pct(marginRatio(rev, cost))}. 해를 넘긴 프로젝트는 ${pv.year}년 몫만 보입니다.`,
    html: `<div data-how>${howSrc(prevHow(pv.year))}${ftWrap(key, { ph: "이름·번호·거래처", find: "이름·번호·거래처·팀",
      chips: [{ k: "all", label: "전부", n: rows.length }, { k: "loss", label: "손실", n: n(loss) }, { k: "low", label: "수익률 10% 아래", n: n(low) }, { k: "carried", label: `${thisYear}년에도 이어짐`, n: n((q) => !!q.x.carried) }],
      by: { options: [{ k: "team", label: "팀" }, { k: "client", label: "거래처" }], head: `<tr class="ft-gh sum">${ghName("개")}${sums}</tr>` } },
    `<table class="csh csh-q"><thead><tr>${th(ftSort("프로젝트", "name", 1))}${th(ftSort("팀", "team", 1))}${th(ftSort("장부 매출", "rev"), "n")}${th(ftSort("장부 원가", "cost"), "n")}${th("장부 이익", "n tot")}${th(ftSort("수익률", "rate", 1), "n")}${th(ftSort("견적", "quote"), "n")}${th(ftSort("예산", "bud"), "n")}</tr></thead><tbody>${body}</tbody><tfoot><tr class="sum"><td>합계<small><span data-ft-n></span>개</small></td>${sums}</tr></tfoot></table>`)}</div>` };
}

/** 줄이 있는 앞 해 표들(작년, 재작년 차례). k = 연도 단추 이름. */
const pastTables = (m: ReportModel) => ([["p", "projp", m.projectsPrev], ["pp", "projp2", m.projectsPrev2]] as const).flatMap(([k, key, pv]) => (pv?.rows.length ? [{ k, key, pv }] : []));

// ───────── 원인·팀 목표 ─────────

function lower(m: ReportModel): string {
  const g = m.profitGap, year = m.asOf.slice(0, 4), goal = teamGoalForm(m), hasGoal = m.teams.some((t) => t.targetYear || t.targetRate != null), xs: LowerRow[] = [];
  if (g) {
    const diffRows = g.rows.filter((r) => r.diff), { iProfit: sI, bProfit: sB } = gapTotals(g.rows), un = g.unassigned, ex = g.excluded, top = [...g.summary].sort((a, b) => b.n - a.n)[0];
    const clueN = CLUE_RULES.map((c) => { const hit = diffRows.filter((r) => r.clues.some((x) => x.rule === c.key)); return { key: c.key, n: hit.length, amount: hit.reduce((a, r) => a + r.clues.filter((x) => x.rule === c.key).reduce((b, x) => b + x.amount, 0), 0) }; }).filter((c) => c.n);
    xs.push({ x: "pj-cause", label: "원인별로 모은 차이", text: top ? `원인 ${cnt(g.summary.length)}가지. 가장 많은 것은 「${top.name}」 ${cnt(top.n)}곳입니다.` : "다른 곳이 없습니다.", body: `<div id="r-gap" class="cs-calc">${howTable(howRows(["장부 이익", sB, `비교한 ${cnt(g.rows.length)}개`], ["− 인트라넷 이익", sI], ["= 차이", signedWonT(sB - sI)], !!ex.n && ["뺀 프로젝트", `${cnt(ex.n)}개`, "관리팀 승인까지 끝나 정산이 끝남"]))}
${table(["원인", "프로젝트|n", "수익 금액 차이|n"], g.summary.map((c) => `<tr><td>${c.stays === "고치면 맞춰짐" ? `<span class="warn">${esc(c.name)}</span>` : esc(c.name)}<span class="sub">${esc(c.stays)}</span><span class="sub">${say(c.todo)}</span></td><td class="n">${cnt(c.n)}</td><td class="n">${signedAmt(c.amount)}</td></tr>`),
  `<tr><th>합계 = 장부 이익 ${amt(sB)} − 인트라넷 이익 ${amt(sI)}</th><td class="n">${cnt(diffRows.length)}</td><td class="n">${signedAmt(sB - sI)}</td></tr>`)}${howBox(GAP_HOW)}</div>` });
    xs.push({ x: "pj-kinds", label: "원인을 짚는 규칙", text: `규칙 ${cnt(CLUE_RULES.length)}가지 가운데 ${cnt(clueN.length)}가지가 이번에 걸렸습니다.`, body: `<div id="r-gap-clues"><div id="r-gap-kinds">${table(["구분", "원인", "무엇을 보고 짚나", "프로젝트|n", "영향 금액|n"], CLUE_RULES.map((c) => { const x = clueN.find((y) => y.key === c.key); return `<tr${x ? "" : ` class="clue-zero"`}><td>${esc(c.side)}</td><td>${esc(c.name)}</td><td class="c-name">${esc(c.how)}</td><td class="n">${x ? cnt(x.n) : "—"}</td><td class="n">${x ? amt(x.amount) : "—"}</td></tr>`; }))}</div></div>` });
    xs.push({ x: "pj-etc", label: "회사 이익과 다른 까닭", text: "장부를 다 정리해도 프로젝트 이익의 합과 회사 영업이익은 다릅니다.", body: `<div class="cs-calc">${howTable(howRows(
  ["판관비", "인트라넷 이익에는 없고 회사 영업이익에서는 더 뺌", "급여·사무실·공통 경비. 장부가 다 맞아도 인트라넷 이익이 늘 더 큼. 금액은 「매출·이익」에"],
  ["프로젝트 코드가 없는 원가", un.cost, "회사 전체에만 있고 프로젝트별 이익에서는 빠짐"],
  ["프로젝트 코드가 없는 매출", un.revenue, `원가와 합쳐 ${cnt(un.lines)}행. 위하고에서 프로젝트를 반영하면 다음 수집부터 이어짐`],
  ["기간", "인트라넷은 프로젝트 전체, 장부는 전표 날짜의 해", "해를 넘긴 프로젝트는 받아 둔 재작년·작년 장부를 더해 비교"],
  ["장부에만 있는 손익", "프로젝트가 아닌 매출·원가, 감가상각, 이자", "인트라넷에 없음"],
))}</div>` });
    if (g.uncompared.length) xs.push({ x: "pj-un", label: "비교하지 않은 프로젝트", text: `${cnt(g.uncompared.length)}개. 행사 시작 전이거나 견적·전표가 없는 것입니다.`, body: `<ul class="check-list">${g.uncompared.map((u) => `<li>${esc(u.name)} · ${esc(u.reason)}</li>`).join("")}</ul>` });
  }
  if (goal) xs.push({ x: "pj-goal", label: "팀 목표", text: `${year}년 매출·수익률 목표를 ${hasGoal ? "고칩니다" : "넣습니다. 아직 비어 있습니다"}.`, body: goal });
  if (m.extra?.stages) xs.push({ x: "pj-stage", label: "진행 단계", text: "프로젝트마다 어느 단계에 있고 어디서 멈췄는지 봅니다. 팀장 승인 전도 들어 있습니다.", body: `<div id="r-o-stage">${m.extra.stages}</div>` });
  if (m.extra?.backlog) xs.push({ x: "pj-backlog", label: "수주 잔고", text: "견적 가운데 아직 매출로 잡히지 않은 금액입니다(참고). 팀장 승인 전도 들어 있습니다.", body: `<div id="r-o-backlog">${m.extra.backlog}</div>` });
  xs.push({ x: "pj-how", label: "계산 방법", text: "예산, 남은 예산, 수익률을 어떻게 셌는지 봅니다.", body: `<h4>올해 표</h4>${howTable(PROJ_HOW)}${pastTables(m).map(({ pv }) => `<h4>${pv.year}년 표</h4>${howTable(prevHow(pv.year))}`).join("")}` });
  return lowerTable(xs);
}

/** rep = 지금 낼 월간 보고의 모델(이익이 다른 곳), m = 본인 모델(전체 표·작년 표·아래 목록). */
export function renderProj(rep: ReportModel, m: ReportModel): string {
  const g = rep.profitGap, wait = heldSay("gap", rep), diffN = g ? gapTotals(g.rows).diffN : 0, left = gapRows(g).length, fix = g?.rows.filter((r) => r.diff && gapGroup(r).k === "fix").length ?? 0;
  const lead = !g ? "분개장과 인트라넷 프로젝트 목록을 수집하면 나옵니다."
    : wait ? wait
    : !diffN ? "비교한 곳은 모두 이익이 맞습니다."
    : `비교한 ${cnt(g.rows.length)}곳 가운데 이익이 다른 곳은 ${cnt(diffN)}곳이고, 그중 확인이 안 끝난 것은 ${cnt(left)}곳입니다.${fix ? `\n노란 줄 ${cnt(fix)}곳은 고치면 맞춰집니다.` : "\n고칠 것은 없습니다."}`;
  const bad = g && !g.balanced ? "\n원인별 합이 차이와 어긋난 줄이 있습니다." : "", n = shownProjects(m.projects).length;
  const spans: Span[] = [
    { k: "d", name: "이익이 다른 곳", title: "월간 보고에 들어가는 프로젝트 이익 차이", lead: lead + bad, html: g ? gapTable(rep, g, m) : `<p class="meta">인트라넷 프로젝트 목록이 없어 비교하지 못했습니다.</p>` },
    ...invSpan(m),
    { k: "all", name: "전체 표", title: `${m.asOf.slice(0, 4)}년 프로젝트 ${cnt(n)}개`, lead: "견적·실행가는 인트라넷, 매출·원가는 장부 값입니다. 해를 넘긴 프로젝트는 재작년·작년분까지 더했습니다.", html: allTable(m) },
    ...pastTables(m).map(({ k, key, pv }): Span => ({ k, name: `${pv.year}년`, title: `${pv.year}년 프로젝트`, ...prevTable(m, pv, key) })),
    { k: "etc", name: "원인·팀 목표", title: "원인별로 모아 보기와 팀 목표", lead: "차이를 원인별로 모은 표, 팀 목표 넣기, 진행 단계와 수주 잔고입니다.", html: lower(m) },
  ];
  return sheetBox("r-o-proj", spans, `<a class="btn pri" href="#report/month">월간 보고 열기</a>`, "", "projects");
}

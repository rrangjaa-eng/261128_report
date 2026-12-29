// 지급 요청 화면 한 장(사용자 승인 2026-12-26): 인트라넷 지급요청서를 이번 출금에 넣는 것 · 안 넣은 것 · 그 뒤에 낼 것 · 이미 낸 것으로 묶는다.
// 옆 단추 둘(사용자 카드 2026-12-27): 요청 안 올라온 지급(자금계획엔 있는데 요청이 없음, fromCalc planNoRequest) · 매입 증빙 없는 요청(요청은 있는데 미지급금이 없음, 손익의 「장부에 아직 없는 지급 요청」과 같은 목록).
// 읽기만 한다: 이번 출금 = 대표 주간 보고의 출금(payoutsOf), 노란 줄 = 현황 확인표와 같은 판정(readiness.ts waitingPays·금액을 못 읽은 요청).
import { say, askWhy, linesOf } from "../calc/how";
import type { PlanNoRequest, ReportModel, RequestRow } from "./model";
import { payoutsOf, type ViewState } from "./docs";
import { waitingPays } from "./readiness";
import { esc } from "./format";
import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { caret, dTd, day, ghName, nTd, pair, projLinks, sheetBox, sumTd, tTd, th, type Span } from "./sheet";
import { amt, cnt, wonT } from "../calc/money";
import { isoAddDays, mdKo } from "../calc/util";
import { sum } from "./derive";

const COLS = 9;
/** 처음 보이는 기간. 승인 전 요청은 언제 등록했든 늘 보인다. */
const RECENT_DAYS = 90;

export type RequestGroup = 0 | 1 | 2 | 3 | 4;
/** 승인 전이라도 장부에 이미 있고 자금계획에 남은 지급이 없는 요청(calc/requestjudge.ts 규칙 이름). */
const BOOKED = new Set(["booked", "paid-unbooked", "paid-unclear"]);
/** 낼 날: 요청에 적힌 날, 없으면 자금계획의 지급일(실제 자료의 자금계획에 있는 요청은 모두 지급요청일이 비어 있다). */
const payOn = (r: RequestRow): string | null => r.due ?? r.planOn ?? null;
/** 자금계획 칸. plan-many = 남은 지급 가운데 어느 것인지 못 정함. */
const inPlan = (r: RequestRow): string => (r.inPlan ? "있음" : r.rule === "plan-many" ? "확인 필요" : "없음");
/** 요청 하나가 들어갈 묶음: 0 이번 출금 · 1 낼 날이 됐는데(또는 날짜가 없는데) 이번 출금에 없음 · 2 그 뒤에 낼 것 · 3 이미 낸 것 · 4 대표가 반려한 것. */
export const requestGroup = (r: RequestRow, picked: ReadonlySet<string>, payDate: string): RequestGroup =>
  picked.has(r.id) ? 0 : r.rule === "rejected" ? 4 : r.state === "승인 끝남" || BOOKED.has(r.rule ?? "") ? 3 : (payOn(r) ?? "") > payDate ? 2 : 1;

const tr = (l: string, v: string) => `<tr><td>${l}</td><td>${v}</td></tr>`;
const calcBox = (rows: string) => `<div class="cs-calc"><table><tbody>${rows}</tbody></table></div>`;

/** 옆 단추의 한 줄. what 칸까지는 두 표가 같고, 날짜 칸 이름만 다르다(전표일·등록일). */
interface MissRow { id: string; client: string; on: string | null; projects: { code: string; name: string }[]; what: string; due: string | null; amount: number | null; g: number; bold?: string; why?: string; more?: string }
/** 짝이 없는 것 표 한 장. ref = 보는 날(다른 해의 날짜에 해를 붙임), names = 묶음 이름(차례대로), shut = 처음에 접어 둘 묶음. */
function missTable(id: string, ref: string, on: string, rows: MissRow[], names: readonly string[], shut: number[], none: string): string {
  if (!rows.length) return `<p class="meta">${none}</p>`;
  const key = (g: number) => `${g}|${names[g]}`, proj = (r: MissRow) => r.projects.map((p) => p.name || p.code).join(", ");
  const row = (r: MissRow): string => {
    const x = `${id}-${esc(r.id)}`, attrs = ` id="r-${x}"${ftAttrs({ q: `${r.client} ${r.projects.map((p) => `${p.code} ${p.name}`).join(" ")} ${r.what}`, s: { name: r.client, date: r.on, proj: r.projects[0]?.code ?? null, what: r.what, due: r.due, amt: r.amount }, by: { when: key(r.g) } })}`;
    return pair(x, `<td>${caret(esc(r.client), x)}</td>${dTd(on, day(r.on, ref))}${tTd("프로젝트", proj(r) || "—")}${tTd("내용", r.what || "—")}${dTd("낼 날", day(r.due, ref), " now")}${nTd("금액", amt(r.amount, "모름"), " tot")}<td class="wy">${askWhy(r.bold ?? "", r.why ?? "")}</td>`, 7,
      calcBox(`${tr("프로젝트", projLinks(r.projects))}${tr("내용", esc(r.what) || "—")}${tr(on, day(r.on, ref))}${tr("낼 날", day(r.due, ref))}${r.more ?? ""}`), attrs, `kid${r.bold ? " nd" : ""}`);
  };
  const sums = `<td></td><td></td><td></td><td></td>${sumTd("금액", "amt", " tot")}<td class="wy"></td>`;
  return ftWrap(id, { find: "거래처·프로젝트 번호·이름", ph: "거래처·프로젝트", by: { options: [{ k: "when", label: "묶음" }], shut: shut.filter((g) => rows.some((r) => r.g === g)).map(key), head: `<tr class="ft-gh sum">${ghName("건")}${sums}</tr>` } },
    `<table class="csh csh-t csh-miss"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort(on, "date"), "d")}${th(ftSort("프로젝트", "proj", 1), "t")}${th(ftSort("내용", "what", 1), "t")}${th(ftSort("낼 날", "due", 1), "d now")}${th(ftSort("금액", "amt"), "n tot")}${th("확인할 것", "wy")}</tr></thead><tbody>${rows.map(row).join("")}</tbody>
<tfoot><tr class="sum"><td>모두<small><span data-ft-n></span>건</small></td>${sums}</tr></tfoot></table>`);
}
const NO_DATA = "지급 요청 자료가 없습니다.", PAST = "지난 보고는 자금계획·장부와 견주지 않습니다.";
const total = (xs: readonly { amount: number | null }[]) => wonT(sum(xs.filter((x): x is { amount: number } => x.amount !== null)));

const KIND: Record<PlanNoRequest["kind"], number> = { missing: 0, check: 1, none: 2 };
/** 확인할 것: 첫 문장만 굵게, 나머지는 보통 글씨(지급 요청 표와 같게). */
const said = (x: PlanNoRequest): Pick<MissRow, "bold" | "why"> => {
  if (x.kind === "missing") return { bold: "인트라넷에 지급 요청을 올려야 합니다." };
  const [bold, ...rest] = (x.why ?? "").split("\n");
  return { bold, why: linesOf(...rest) };
};
/** 자금계획에는 있는데 지급 요청이 안 올라온 지급. 단추와 한 줄의 건수는 안 올라온 것만, 맞는지 볼 것은 따로 말한다(승인된 시안 B). */
function noRequestSpan(m: ReportModel): Span {
  const xs = m.planNoRequest, see = (xs ?? []).filter((x) => x.kind === "missing"), check = (xs ?? []).filter((x) => x.kind === "check").length, first = see.map((x) => x.due).sort()[0];
  const rows = (xs ?? []).map((x): MissRow => ({ id: x.id, client: x.client, on: x.booked, projects: x.projects, what: x.what, due: x.due, amount: x.amount, g: KIND[x.kind], ...said(x) })).sort((a, b) => a.g - b.g);
  return { k: "noreq", name: `요청 안 올라온 지급${see.length ? ` ${cnt(see.length)}` : ""}`, title: "자금계획에는 있는데 지급 요청이 안 올라온 지급",
    lead: m.past ? PAST : !xs ? NO_DATA : linesOf(first ? `${cnt(see.length)}건, ${total(see)}입니다. 가장 빠른 지급일은 ${mdKo(first)}입니다. 요청이 올라오면 저절로 빠집니다.` : "요청이 안 올라온 지급이 없습니다.", check ? `요청과 맞는지 볼 지급이 ${cnt(check)}건 있습니다.` : ""),
    html: missTable("nr", m.asOf, "전표일", rows, ["요청이 안 올라온 것", "요청과 맞는지 볼 것", "원래 요청서 없이 내는 것"], [2], xs ? "자금계획의 지급에 모두 지급 요청이 있습니다." : m.past ? PAST : NO_DATA) };
}

/** 지급 요청은 있는데 장부에 미지급금(매입 증빙)이 없는 것. 「장부에 아직 없는 지급 요청」 가운데 출금 전표로 장부에 있다고 판단한 것(BOOKED 의 booked)만 뺀다. */
function noEvidenceSpan(m: ReportModel): Span {
  const rs = m.past ? [] : m.requests ?? [], ub = new Map((m.unbooked ?? []).map((u) => [u.id, u]));
  const rows = rs.flatMap((r): MissRow[] => {
    const u = ub.get(r.id), before = r.state === "승인 전", blind = !u && before && !r.inPlan && r.rule !== "rejected" && (r.amount === null || !r.project);
    if (r.rule === "booked" || (!u && !blind)) return [];
    const base = { id: r.id, client: r.client, on: r.date, projects: r.project ? [r.project] : [], what: r.what, due: payOn(r), amount: r.amount, more: tr("승인", esc(r.approval || r.state)) };
    return [blind ? { ...base, g: 1, bold: r.amount === null ? "금액을 못 읽었습니다." : "프로젝트를 알 수 없습니다.", why: "인트라넷 요청서를 봅니다." }
      : before ? { ...base, g: 0, bold: "매입 증빙을 받아 장부에 넣어야 합니다." } : { ...base, g: 2, bold: "장부에서 같은 금액을 못 찾았습니다.", why: "금액이 다르게 들어갔는지 봅니다." }];
  }).sort((a, b) => a.g - b.g || ((a.due ?? "9") < (b.due ?? "9") ? -1 : (a.due ?? "9") > (b.due ?? "9") ? 1 : 0));
  return { k: "noev", name: `매입 증빙 없는 요청${rows.length ? ` ${cnt(rows.length)}` : ""}`, title: "지급 요청은 있는데 장부에 미지급금이 없는 것",
    lead: m.past ? PAST : !rs.length ? NO_DATA : rows.length ? `${cnt(rows.length)}건, ${total(rows)}입니다. 매입 증빙이 장부에 들어오면 저절로 빠집니다.` : "매입 증빙이 없는 지급 요청이 없습니다.",
    html: missTable("ne", m.asOf, "등록일", rows, ["아직 안 낸 요청", "장부와 견주지 못한 것", "대표 승인이 끝났는데 장부에서 못 찾은 것"], [], rs.length ? "지급 요청에 모두 장부의 미지급금이나 전표가 있습니다." : m.past ? PAST : NO_DATA) };
}

export function renderRequests(m: ReportModel, st: ViewState): string {
  const rs = m.requests ?? [], payDate = m.fourWeeks.payDate, year = m.asOf.slice(0, 4), from = isoAddDays(m.asOf, -RECENT_DAYS), pays = payoutsOf(m, st).filter((p) => p.checked && p.request);
  const picked = new Set(pays.map((p) => p.request!.id)), wait = new Set(waitingPays(m, st).map((p) => p.request!.id)), unread = new Set((m.unreadRequests ?? []).map((q) => q.id));
  // 이 요청에 물어볼 것이 있는지는 판단 결과(calc/requestjudge.ts)를 읽는다. 「매입 증빙 없는 요청」이 이미 묻는 것(paid-unbooked)은 거기서 본다.
  const asks = new Map((m.judged ?? []).filter((x) => x.topic === "지급 요청" && x.state === "물어볼 것" && x.rule !== "paid-unbooked").map((x) => [x.target, x.why]));
  const NAMES = [`${mdKo(payDate)}에 낼 것`, "이번 출금에 안 넣은 것", "그 뒤에 낼 것", "이미 낸 것", "대표가 반려한 것"] as const, key = (g: RequestGroup) => `${g}|${NAMES[g]}`;
  const row = (r: RequestRow): string => {
    const g = requestGroup(r, picked, payDate), x = `rq-${esc(r.id)}`, done = r.state === "승인 끝남", out = done || g === 3;
    const bold = unread.has(r.id) ? "금액을 못 읽었습니다." : wait.has(r.id) ? "아직 관리팀 승인 전입니다." : asks.get(r.id) ?? "", why = unread.has(r.id) ? "출금 합계에 없습니다." : wait.has(r.id) ? "이번에 안 내면 이체 파일에서 체크를 뺍니다." : "";
    const attrs = ` id="r-rq-${esc(r.id)}"${ftAttrs({ k: [done ? "done" : "open"], g: ["all", ...(!done || r.date >= from ? ["recent"] : []), ...(!done || r.date.startsWith(year) ? ["year"] : [])], q: `${r.client} ${r.project?.code ?? ""} ${r.project?.name ?? ""} ${r.what}`,
      s: { date: r.date, name: r.client, proj: r.project?.code ?? null, what: r.what, due: payOn(r), st: r.approval || r.state, amt: r.amount }, by: { when: key(g) } })}`;
    const body = calcBox(`${tr("프로젝트", projLinks(r.project ? [r.project] : []))}${tr("내용", esc(r.what) || "—")}${tr("등록일", day(r.date, m.asOf))}${tr("지급 요청일", day(r.due, m.asOf))}${tr("승인", esc(r.approval || r.state))}${out ? "" : tr("자금계획", r.planOn ? `${day(r.planOn, m.asOf)} 지급 예정` : inPlan(r))}`);
    return pair(x, `<td>${caret(esc(r.client), x)}</td>${dTd("등록일", day(r.date, m.asOf))}${tTd("프로젝트", r.project ? r.project.name || r.project.code : "—")}${tTd("내용", r.what || "—")}${dTd("낼 날", day(payOn(r), m.asOf), " now")}${tTd("승인", done ? "끝남" : r.approval || r.state)}${tTd("자금계획", out ? "나감" : g === 4 ? "—" : inPlan(r))}${nTd("금액", amt(r.amount, "모름"), " tot")}<td class="wy">${bold ? `<b>${bold}</b> ` : ""}${why}</td>`, COLS, body, attrs, `kid${bold ? " nd" : ""}`);
  };
  const sumCells = `<td></td><td></td><td></td><td></td><td></td><td></td>${sumTd("금액", "amt", " tot")}`, sums = `${sumCells}<td class="wy"></td>`;
  const doneN = rs.filter((r) => r.state === "승인 끝남").length;
  const html = ftWrap("rq", { find: "거래처·프로젝트 번호·이름", ph: "거래처·프로젝트", chips: [{ k: "open", label: "승인 전", n: rs.length - doneN }, { k: "done", label: "승인 완료", n: doneN }, { k: "all", label: "전부", n: rs.length }], group: { label: "등록한 때", def: "recent", options: [["recent", `최근 ${RECENT_DAYS}일`], ["year", "올해"], ["all", "모두"]] },
    by: { options: [{ k: "when", label: "낼 때" }], shut: [key(3), ...(rs.some((r) => r.rule === "rejected") ? [key(4)] : [])], always: [key(0)], head: `<tr class="ft-gh sum">${ghName("건")}${sums}</tr>` } },
  `<table class="csh csh-t csh-rq"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("등록일", "date"), "d")}${th(ftSort("프로젝트", "proj", 1), "t")}${th(ftSort("내용", "what", 1), "t")}${th(ftSort("낼 날", "due", 1), "d now")}${th(ftSort("승인", "st", 1), "t")}${th("자금계획", "t")}${th(ftSort("금액", "amt"), "n tot")}${th("확인할 것", "wy")}</tr></thead><tbody>${rs.map(row).join("")}</tbody>
<tfoot><tr class="sum"><td>모두<small><span data-ft-n></span>건</small></td>${sums}</tr></tfoot></table>`) + `<p class="meta">「모두」 줄은 전체 ${cnt(rs.length)}건 가운데 지금 보이는 것만 더한 금액입니다.</p>`;
  const now = rs.filter((r) => picked.has(r.id)), n = now.filter((r) => wait.has(r.id)).length, u = unread.size, asked = rs.filter((r) => asks.has(r.id) && !wait.has(r.id) && !unread.has(r.id)).length;
  const lead = linesOf(now.length ? `${cnt(now.length)}건, ${total(now)}입니다.` : "이번 출금에 넣은 요청이 없습니다.",
    n ? `관리팀 승인 전인 ${cnt(n)}건을 이번에 낼지 정하면 됩니다.` : now.length ? "모두 관리팀 승인이 끝났습니다." : "", u ? `금액을 못 읽은 요청이 ${cnt(u)}건 있습니다.` : "", asked ? `확인할 요청이 ${cnt(asked)}건 있습니다.` : "");
  return sheetBox("r-o-req", [{ k: "req", name: "지급 요청", title: `주간 보고의 ${mdKo(payDate)} 출금에 들어가는 지급 요청`, lead, html: rs.length ? html : `<p class="meta">${NO_DATA}</p>` }, noRequestSpan(m), noEvidenceSpan(m)],
    `<a class="btn pri" href="#money/pay">이체 파일로 가기</a>`, `<p class="meta">대표 승인이 완료된 요청은 이미 출금된 것으로 봅니다.</p>`, "payment_requests");
}

// 입금 예정 화면 한 장(사용자 승인 2026-12-26): 주간 보고에 들어가는 입금을 약속한 날이 지난 것 · 4주 안 · 4주 뒤로 묶는다.
// 읽기만 한다: 늦은 입금 = 대표 보고 모델의 overdue, 앞으로 들어올 것 = 자금계획(incoming.ts), 지난 보고 날짜 = 지난 보고의 4주 일정(changes.ts).
import { howTable, say, askWhy, linesOf } from "../calc/how";
import type { InvoiceInfo, PlanFlow, Receivable, ReportModel } from "./model";
import { LATE_DAYS, isLongLate, sum } from "./derive";
import { esc } from "./format";
import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { caret, dTd, day, ghName, lowerTable, nTd, pair, projLinks, sheetBox, sumTd, tTd, th, type LowerRow } from "./sheet";
import { evBtn, evRow } from "./ownRow";
import { flowPairs, flowWhy, planEnd } from "./changes";
import { table } from "./docs";
import { AR_DAYS } from "../calc/inflow";
import { amt, cnt, wonT } from "../calc/money";

const GROUPS = ["약속한 날이 지난 것", "4주 안에 들어올 것", "4주 뒤에 들어올 것"] as const;
const groupKey = (g: number) => `${g}|${GROUPS[g]}`;
const COLS = 7;
const NONE: InvoiceInfo = { invoice: null, net: null, vat: null, projects: [], key: "" };

export interface IncomeRow { id: string; g: 0 | 1 | 2; client: string; due: string; amount: number; info: InvoiceInfo; was: string | null; late?: Receivable; bold: string; why: string }

/** 표의 줄. 지난 보고의 어느 줄인지 정해질 때만 지난 날짜를 적는다. */
export function incomeRows(m: ReportModel): IncomeRow[] {
  const inc = m.incoming ?? { rows: [], of: {}, paid: {} }, lw = m.lastWeek, was = lw?.plan?.filter((x) => x.kind === "들어옴"), wasEnd = planEnd(lw);
  const late = [...m.overdue].sort((a, b) => b.daysLate - a.daysLate);
  const flow = (id: string, key: string, date: string, amount: number): PlanFlow => ({ key, date, kind: "들어옴", label: "", amount, ref: inc.of[id]?.ref });
  const flows = [...late.map((r) => [r.id, flow(r.id, inc.of[r.id]?.key ?? "", r.dueDate, r.amount)] as const), ...inc.rows.map((r) => [r.id, flow(r.id, r.key, r.due, r.amount)] as const)];
  const { pairs, unsure } = flowPairs(was ?? [], flows.map(([, f]) => f), lw?.asOf ? { since: lw.asOf, moves: m.fourWeeks.settled ?? [] } : undefined), wasOf = new Map(pairs.flatMap((p) => (p.now ? [[p.now, p.was] as const] : [])));
  const prev = new Map(flows.map(([id, f]) => [id, { f, was: wasOf.get(f) ?? null }]));
  const why = (id: string, g: number): string => {
    const x = prev.get(id)!;
    if (!was) return "";
    if (!x.was && unsure.has(`들어옴|${x.f.key}`)) return "같은 거래처 일정이 여럿 바뀌어 지난 날짜를 하나로 정하지 못했습니다.";
    return !x.was && g !== 1 ? "" : flowWhy(x.was, x.f, { wasEnd });   // 지난 보고는 4주까지만 남아, 그 밖의 날짜는 견줄 것이 없다
  };
  return [
    ...late.map((r): IncomeRow => ({ id: `r-ar-${r.id}`, g: 0, client: r.client, due: r.dueDate, amount: r.amount, info: inc.of[r.id] ?? NONE, was: prev.get(r.id)!.was?.date ?? null, late: r,
      bold: isLongLate(r) ? `${cnt(r.daysLate)}일 늦었습니다.` : "", why: linesOf(isLongLate(r) ? "" : `${cnt(r.daysLate)}일 늦었습니다.`, r.notExpected ? "이 거래처가 받아 온 것보다 더 밀려 예상 입금에서 뺐습니다." : "") })),
    ...inc.rows.map((r): IncomeRow => { const g = r.in4w ? 1 : 2; return { id: `r-in-${r.id}`, g, client: r.client, due: r.due, amount: r.amount, info: inc.of[r.id] ?? NONE, was: prev.get(r.id)!.was?.date ?? null, bold: "", why: why(r.id, g) }; }),
  ];
}

function body(m: ReportModel, r: IncomeRow): string {
  const { info } = r, paid = m.incoming?.paid[info.key] ?? [], ref = r.late ? `ar-${r.late.id}` : "", ev = ref ? evRow(m, ref, 1) : "";
  const tr = (label: string, v: string) => `<tr><td>${label}</td><td class="n">${v}</td></tr>`;
  const mine = `<h3>이 계산서</h3>${info.net == null ? `<p class="meta">자금계획의 원전표로 장부 전표 하나를 찾지 못해 금액을 나누지 않았습니다.</p>` : `<table><tbody>${tr("부가세 뺀 금액", amt(info.net))}${tr("부가세", amt(info.vat))}</tbody></table>`}
<p>프로젝트: ${projLinks(info.projects)}</p>${ev ? `${evBtn(m, ref)}<table><tbody>${ev}</tbody></table>` : ""}`;
  return `<div class="cs-two"><div class="cs-calc">${mine}</div><div class="cs-calc"><h3>${esc(r.client)}에서 지금까지 준 날</h3>${paid.length ? table(["계산서", "들어온 날", "걸린 날|n", "금액|n"], paid.map((p) => `<tr><td>${day(p.date, m.asOf)}</td><td>${day(p.paidOn, m.asOf)}</td><td class="n">${cnt(p.days)}일</td><td class="n">${amt(p.amount)}</td></tr>`)) : `<p class="meta">다 받은 기록이 없습니다.</p>`}</div></div>`;
}

/** 지난 입금을 늦은 날수 구간으로 나눈 합계 한 줄. LATE_DAYS 넘은 구간은 굵게(줄의 굵은 말과 같은 기준). */
function ageRow(late: readonly Receivable[]): string {
  if (!late.length) return "";
  const cut = [{ name: `${LATE_DAYS}일 이하`, to: LATE_DAYS }, { name: `${LATE_DAYS + 1}~${LATE_DAYS * 2}일`, to: LATE_DAYS * 2 }, { name: `${LATE_DAYS * 2 + 1}일 넘음`, to: Infinity }];
  const part = cut.map((c, i) => { const xs = late.filter((r) => r.daysLate <= c.to && r.daysLate > (i ? cut[i - 1]!.to : -Infinity));
    return `${c.name} ${cnt(xs.length)}건 ${i && xs.length ? `<b>${amt(sum(xs))}</b>` : amt(sum(xs))}`; });
  return `<tr id="r-ar"><td>늦은 날수<small>전체</small></td><td class="wy" colspan="${COLS - 1}">${part.join(" · ")}</td></tr>`;
}

/** 보고서·확인표에서 「연체 외상매출금」을 누르면 여는 목록(proof.ts openKey). 표의 합계 줄은 입금 예정 전부라 연체의 근거가 되지 않는다. */
function lateProof(m: ReportModel): string {
  const xs = [...m.overdue].sort((a, b) => b.daysLate - a.daysLate || b.amount - a.amount), old = (m.judged ?? []).filter((j) => j.topic === "미수" && j.state === "물어볼 것");
  return `<template class="proof-t" data-key="ar" data-title="약속한 날이 지난 입금" data-go="#own/${xs[0] ? `ar-${esc(xs[0].id)}` : "o-in"}">${xs.length ? table(["거래처", "들어올 날", "늦은 날수|n", "금액|n"], xs.map((r) =>
    `<tr><td>${esc(r.client)}</td><td>${day(r.dueDate, m.asOf)}</td><td class="n">${isLongLate(r) ? `<b>${cnt(r.daysLate)}일</b>` : `${cnt(r.daysLate)}일`}</td><td class="n">${amt(r.amount)}</td></tr>`),
    `<tr class="sum"><td colspan="3">합계 ${cnt(xs.length)}건</td><td class="n">${amt(sum(xs))}</td></tr>`) : `<p class="meta">약속한 날이 지난 입금이 없습니다.</p>`}
${old.length ? `<h3>자금계획에 입금 날짜가 없는 오래된 미수 ${cnt(old.length)}곳</h3><p class="meta">${say(`위 합계에는 없습니다. 위하고 자금계획에 입금 날짜를 넣으면 됩니다.`)}</p><ul>${old.map((j) => `<li>${say(j.why)}</li>`).join("")}</ul>` : ""}</template>`;
}

function lower(m: ReportModel): string {
  const cs = m.collection ?? [], n = cs.reduce((a, c) => a + c.count, 0), sc = m.scorecard?.total, xs: LowerRow[] = [];
  if (cs.length) xs.push({ x: "in-coll", label: "입금까지 걸린 날", text: `거래처별, 올해 다 받은 매출 ${cnt(n)}건${sc?.avgDays == null ? "" : `, 평균 ${cnt(sc.avgDays)}일`}`,
    body: `<div id="r-o-coll">${table(["거래처", "건수|n", "입금액|n", "평균|n", "가장 늦음|n"], cs.map((c) => `<tr id="r-coll-${esc(c.id)}"><td>${esc(c.client)}</td><td class="n">${cnt(c.count)}</td><td class="n">${amt(c.amount)}</td><td class="n">${c.avgDays > AR_DAYS ? `<b>${cnt(c.avgDays)}일</b>` : `${cnt(c.avgDays)}일`}</td><td class="n">${cnt(c.maxDays)}일</td></tr>`))}
${howTable([["걸린 날", "매출일부터 그 매출을 다 받은 날까지", "금액으로 가중한 평균"], ["예상 입금일에 쓰는 평균", "이 거래처 평균", "받은 기록이 2건보다 적으면 회사 평균. 자금계획에 없는 미수에만 씀"], ["굵은 글씨", `${AR_DAYS}일보다 늦는 곳`]])}</div>` });
  if (m.extra?.scorecard) xs.push({ x: "in-score", label: "회수 성적표", text: "거래처별 올해 매출, 회수일, 남은 외상매출금",
    body: `<div id="r-o-score">${m.extra.scorecard}${howTable([["올해 매출", "장부 매출", "부가세 제외"], ["다 받은 금액·남은 외상매출금", "청구 금액", "부가세 포함. 작년에 발행해 올해 받은 것 포함"]])}</div>` });
  return xs.length ? lowerTable(xs) : "";
}

export function renderIncome(m: ReportModel): string {
  const rows = incomeRows(m), of = (g: number) => rows.filter((r) => r.g === g), said = (xs: IncomeRow[]) => `${cnt(xs.length)}건, ${wonT(sum(xs))}`;
  const late = of(0), in4 = of(1), clients = [...new Map(rows.map((r) => [r.info.key || r.client, r.client]))].sort((a, b) => a[1].localeCompare(b[1], "ko"));
  const tr = rows.map((r) => { const x = r.id.slice(2), p = r.info.projects;
    const attrs = ` id="${esc(r.id)}"${ftAttrs({ g: r.info.key || r.client, q: `${r.client} ${p.map((q) => `${q.code} ${q.name}`).join(" ")}`, s: { name: r.client, proj: p[0]?.name ?? null, inv: r.info.invoice, due: r.due, was: r.was, amt: r.amount }, by: { when: groupKey(r.g) } })}`;
    return pair(esc(x), `<td>${caret(esc(r.client), esc(x))}</td>${tTd("프로젝트", p.map((q) => q.name || q.code).join(", ") || "—")}${dTd("계산서", day(r.info.invoice, m.asOf))}${dTd("들어올 날", day(r.due, m.asOf), " now")}${dTd("지난 보고", day(r.was, m.asOf))}${nTd("금액", amt(r.amount), " tot")}<td class="wy">${askWhy(r.bold, r.why)}</td>`, COLS, body(m, r), attrs, `kid${r.bold ? " nd" : ""}`); }).join("");
  const sums = `<td></td><td></td><td></td><td></td>${sumTd("금액", "amt", " tot")}<td class="wy"></td>`;
  const html = ftWrap("in", { find: "거래처·프로젝트", ph: "거래처·프로젝트", group: { label: "거래처", options: clients },
    by: { options: [{ k: "when", label: "언제" }], shut: [], always: [groupKey(0), groupKey(1)], head: `<tr class="ft-gh sum">${ghName("건")}${sums}</tr>` } },
  `<table class="csh csh-t csh-in"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("프로젝트", "proj", 1), "t")}${th(ftSort("계산서", "inv", 1), "d")}${th(ftSort("들어올 날", "due", 1), "d now")}${th(ftSort("지난 보고", "was", 1), "d")}${th(ftSort("금액", "amt"), "n tot")}${th("확인할 것과 달라진 까닭", "wy")}</tr></thead><tbody>${tr}</tbody>
<tfoot><tr class="sum"${m.overdue.length ? "" : ` id="r-ar"`}><td>모두<small><span data-ft-n></span>건</small></td>${sums}</tr>${ageRow(m.overdue)}</tfoot></table>`);
  return sheetBox("r-o-in", [{ k: "in", name: "입금 예정", title: "주간 보고에 들어가는 입금 예정",
    lead: `4주 안에 ${in4.length ? `${said(in4)}이 들어옵니다` : "들어올 입금이 없습니다"}. ${late.length ? `약속한 날이 지난 입금은 ${said(late)}입니다.` : "약속한 날이 지난 입금은 없습니다."}`,
    html: rows.length ? html : `<p class="meta" id="r-ar">입금 예정이 없습니다.</p>` }], "", lateProof(m) + lower(m), "income");
}

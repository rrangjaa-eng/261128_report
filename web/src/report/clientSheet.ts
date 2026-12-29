// 거래처 화면 한 장(사용자 승인 2026-12-26): 거래처를 받을 금액이 있는 곳 · 낼 금액이 있는 곳 · 오갈 금액이 없는 곳으로 묶는다.
// 읽기만 한다: 금액 = 장부(clients.ts), 받을 것 = 입금 예정 표와 같은 줄(incomeSheet.ts incomeRows), 자금계획에 없는 미지급 = 판단 결과(calc/unplannedpay.ts → m.judged).
import { howTable, say, askWhy, linesOf } from "../calc/how";
import type { ClientRow, ReportModel } from "./model";
import { chkRef, esc } from "./format";
import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { caret, day, ghName, nTd, pair, projLinks, sheetBox, sumTd, tTd, th } from "./sheet";
import { incomeRows, type IncomeRow } from "./incomeSheet";
import { sum } from "./derive";
import { table } from "./docs";
import { amt, cnt, wonT } from "../calc/money";

const COLS = 8;
const SIDES = ["받을 금액이 있는 곳", "낼 금액이 있는 곳", "오갈 금액이 없는 곳"] as const;
const PLAN_CHECK = "장부의 미지급 채무 · 자금계획에 없음";
/** 줄 이름(id·펼침)은 찾기·주소(#own/cl-…)와 같은 cl-<거래처>. */
const xOf = (c: ClientRow) => `cl-${c.id}`;
/** 받을 것과 낼 것이 다 있으면 받을 쪽에 한 번만 둔다(두 금액은 한 줄에 함께 보인다). 잔액이 0이어도 자금계획에 있거나, 잔액이 마이너스면 그쪽에 둔다. */
const sideOf = (c: ClientRow): 0 | 1 | 2 => (c.ar > 0 ? 0 : c.ap > 0 ? 1 : c.nextIn ? 0 : c.outs.length ? 1 : c.ar ? 0 : c.ap ? 1 : 2);

interface Links { ins: Map<string, IncomeRow[]>; gap: Map<string, number>; judged: Map<string, NonNullable<ReportModel["judged"]>[number]> }
function linksOf(m: ReportModel): Links {
  const ins = new Map<string, IncomeRow[]>();
  for (const r of incomeRows(m)) if (r.info.key) (ins.get(r.info.key) ?? ins.set(r.info.key, []).get(r.info.key)!).push(r);
  return { ins, gap: new Map((m.unplannedPayables ?? []).map((u) => [u.id, u.gap])), judged: new Map((m.judged ?? []).filter((j) => j.topic === "미지급").map((j) => [`t:${j.target}`, j])) };
}

/** 확인할 것 칸. bold 가 있으면 노란 줄: 자금계획에 없는 미지급(판단이 「물어볼 것」), 오래 늦은 입금(입금 예정 표의 노란 줄과 같은 것). */
function noteOf(c: ClientRow, l: Links): { bold: string; why: string; pay: boolean; late: number } {
  const j = l.judged.get(c.key), gap = l.gap.get(c.id) ?? 0, asks = j?.state === "물어볼 것" && gap > 0, ins = l.ins.get(c.key) ?? [], long = ins.filter((r) => r.bold);
  const moved = [...new Set(ins.filter((r) => !r.late).map((r) => r.why).filter(Boolean))];
  const late = sum(ins.filter((r) => r.late));
  return { pay: asks, late,
    bold: linesOf(asks ? `미지급금 ${wonT(gap)}이 자금계획에 없습니다.` : "", long[0] ? `입금이 ${long[0].bold}` : ""),
    why: linesOf(asks ? "낼 날을 정하면 됩니다." : j && (j.state === "판단 못 함" || j.rule === "minus" || gap > 0) ? `${gap > 0 && j.state === "끝남" ? `자금계획에 없는 ${wonT(gap)}은 ` : ""}${j.why}` : "",
      late > 0 ? `약속한 날이 지난 입금 ${wonT(late)}.` : "", moved[0] ?? "", moved.length > 1 ? `달라진 일정 ${cnt(moved.length - 1)}건 더.` : "") };
}

/** 다음에 오갈 날과 그날 금액: 자금계획의 입금과 출금 가운데 먼저 오는 것. */
function nextOf(c: ClientRow): { date: string; kind: "입금" | "출금"; amount: number } | null {
  const o = c.outs[0]?.date, i = c.nextIn?.date;
  return o && (!i || o < i) ? { date: o, kind: "출금", amount: sum(c.outs.filter((x) => x.date === o)) } : c.nextIn && i ? { date: i, kind: "입금", amount: c.nextIn.amount } : null;
}

const minus = (n: number) => `장부 잔액이 마이너스(${wonT(n)})입니다. 더 오갔거나 전표의 거래처가 다를 수 있으니 원장을 확인해 주세요.`;

/** 오갈 것의 표: 자금계획 줄 + 계획에 없는 몫 = 장부 잔액. */
function due(ref: string, name: string, total: number, rows: { projects: readonly { code: string; name: string }[]; date: string; amount: number; guess?: boolean }[], none: string): string {
  const rest = total - sum(rows);
  if (!rows.length && !total) return "";
  if (!rows.length && total < 0) return `<div><h3>${name}</h3><p class="meta">${minus(total)}</p></div>`;
  const tr = (a: string, b: string, n: number, cls = "") => `<tr${cls ? ` class="${cls}"` : ""}><td>${a}</td><td>${b}</td><td class="n">${amt(n)}</td></tr>`;
  return `<div><h3>${name}</h3>${table(["프로젝트", "날짜", "금액|n"], [...(rest > 0 ? [tr("—", "자금계획에 없음", rest)] : []), ...rows.map((r) => tr(projLinks(r.projects), r.guess ? `자금계획에 없음(예상 ${day(r.date, ref)})` : day(r.date, ref), r.amount))], rest < 0 ? "" : tr("합계", "", total, "sum"))}
${rest < 0 ? `<p class="meta">${total < 0 ? minus(total) : say(`자금계획이 장부 잔액보다 ${wonT(-rest)} 많습니다. 아직 전표가 없거나, 세금·이자처럼 외상 장부를 거치지 않는 금액이면 이렇게 됩니다.`)}</p>` : ""}${rest > 0 && none ? `<p class="meta">${say(none)}</p>` : ""}</div>`;
}

/** 펼친 내역(줄을 펼 때 만든다, mountSheet 의 fill). */
export function clientBody(m: ReportModel, x: string): string | null {
  const c = m.clients?.find((r) => xOf(r) === x);
  if (!c) return null;
  const l = linksOf(m), j = l.judged.get(c.key), ps = [...c.projects].sort((a, b) => b.sales - a.sales || b.purchases - a.purchases);
  const ins = due(m.asOf, "받을 것", c.ar, (l.ins.get(c.key) ?? []).map((r) => ({ projects: r.info.projects, date: r.due, amount: r.amount, guess: r.info.guess })).sort((a, b) => a.date.localeCompare(b.date)), "");
  const outs = due(m.asOf, "낼 것", c.ap, c.outs, noteOf(c, l).pay ? "낼 날을 정해 자금계획에 넣으면 4주 자금에 들어갑니다." : j?.why ?? "");
  const go = noteOf(c, l).pay ? `<p><a href="#own/${chkRef(PLAN_CHECK)}">어느 전표인지 점검에서 보기</a></p>` : "";
  const year = ps.length ? `<h3>올해 프로젝트</h3>${table(["프로젝트", "매출|n", "매입|n"], ps.map((p) => `<tr><td>${p.code ? projLinks([p]) : "프로젝트 없음"}</td><td class="n">${p.sales ? amt(p.sales) : "—"}</td><td class="n">${p.purchases ? amt(p.purchases) : "—"}</td></tr>`))}` : `<h3>올해 프로젝트</h3><p class="meta">올해 매출·매입이 없습니다.</p>`;
  return `<div class="cs-two"><div>${ins}${outs}${go}${ins || outs ? "" : `<p class="meta">받을 것도 낼 것도 없습니다.</p>`}</div><div>${year}</div></div>`;
}

export function renderClients(m: ReportModel): string {
  const l = linksOf(m), cs = (m.clients ?? []).map((c) => ({ c, g: sideOf(c), note: noteOf(c, l), next: nextOf(c) }));
  const nd = cs.filter((r) => r.note.bold), side = (g: number) => cs.filter((r) => r.g === g).length, owe = side(0), pay = side(1), late = cs.filter((r) => r.note.late > 0).length, open = owe + pay;
  const sorted = [...cs].sort((a, b) => a.g - b.g || Number(!!b.note.bold) - Number(!!a.note.bold) || (a.g === 1 ? b.c.ap - a.c.ap : b.c.ar - a.c.ar || b.c.sales - a.c.sales || b.c.purchases - a.c.purchases));
  const money = (label: string, v: number, cls = "") => nTd(label, v ? amt(v) : "—", cls);
  const tr = sorted.map(({ c, g, note, next }) => { const x = esc(xOf(c));
    const attrs = ` id="r-${x}"${ftAttrs({ k: [...(g < 2 ? ["open"] : []), ...(note.late > 0 ? ["late"] : [])], q: c.client, s: { name: c.client, sales: c.sales, buy: c.purchases, ar: c.ar, ap: c.ap, next: next?.date ?? null, days: c.avgDays }, by: { side: `${g}|${SIDES[g]}` } })}`;
    return pair(x, `<td title="${esc(c.client)}">${caret(esc(c.client), x)}</td>${money("올해 매출", c.sales)}${money("올해 매입", c.purchases)}${money("받을 금액", c.ar, " now")}${money("낼 금액", c.ap, " now")}${tTd("다음에 오갈 날", next ? `${day(next.date, m.asOf)} ${next.kind} ${wonT(next.amount)}` : "—")}${nTd("입금까지", c.avgDays == null ? "—" : `${cnt(c.avgDays)}일`)}<td class="wy">${askWhy(note.bold, note.why)}</td>`, COLS, "", attrs, `kid${note.bold ? " nd" : ""}`); }).join("");
  const sums = `${sumTd("올해 매출", "sales")}${sumTd("올해 매입", "buy")}${sumTd("받을 금액", "ar", " now")}${sumTd("낼 금액", "ap", " now")}<td colspan="3"></td>`;
  const html = ftWrap("client", { find: "거래처", ph: "거래처 찾기", def: open ? "open" : "all",
    chips: [{ k: "open", label: "받거나 낼 것이 있는 곳", n: open }, ...(late ? [{ k: "late", label: "약속한 날이 지난 곳", n: late }] : []), { k: "all", label: "모두", n: cs.length }],
    by: { options: [{ k: "side", label: "받을 곳·낼 곳" }], shut: [], head: `<tr class="ft-gh sum">${ghName("곳")}${sums}</tr>` } },
  `<table class="csh csh-t csh-cli"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("올해 매출", "sales"), "n")}${th(ftSort("올해 매입", "buy"), "n")}${th(ftSort("받을 금액", "ar"), "n now")}${th(ftSort("낼 금액", "ap"), "n now")}${th(ftSort("다음에 오갈 날", "next", 1), "t")}${th(ftSort("입금까지", "days"), "n")}${th("확인할 것", "wy")}</tr></thead><tbody>${tr}</tbody>
<tfoot><tr class="sum"><td>모두<small><span data-ft-n></span>곳</small></td>${sums}</tr></tfoot></table>`);
  const gaps = nd.filter((r) => r.note.pay), gapSum = gaps.reduce((a, r) => a + (l.gap.get(r.c.id) ?? 0), 0), longN = nd.filter((r) => (l.ins.get(r.c.key) ?? []).some((i) => i.bold)).length;
  const lead = !nd.length ? "확인할 것이 없습니다." : linesOf(`확인할 것 ${cnt(nd.length)}가지가 남았습니다.`, gaps.length ? `자금계획에 없는 미지급금이 ${cnt(gaps.length)}곳, ${wonT(gapSum)}입니다.` : "", longN ? `입금이 오래 늦은 곳이 ${cnt(longN)}곳입니다.` : "");
  return sheetBox("r-o-client", [{ k: "client", name: "거래처", title: `받을 거래처 ${cnt(owe)}곳, 낼 거래처 ${cnt(pay)}곳`, lead, html: cs.length ? html : `<p class="meta">거래처 자료가 없습니다.</p>` }], "",
    howTable([
      ["단위", "원"], ["올해 매출·매입", "장부 금액", "부가세 제외"], ["받을 금액·낼 금액", "장부 잔액", "부가세 포함"],
      ["연결", "거래처코드로 연결된 것만 반영"], ["입금까지", "매출일부터 다 받은 날까지의 평균"],
    ]), "clients");
}

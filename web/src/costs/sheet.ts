// 손익·세금 › 「비용표」(새 배치, 사용자 승인 2026-12-26): 월간 보고의 매출원가·판관비를 이루는 계정들을 표 한 장으로.
// ① 보고 달: 보고 달 · 지난달 · 달라진 금액 · 올해 지금까지 · 비율 · 작년 · 재작년(그 장부가 있을 때) · 확인할 것과 달라진 까닭. ② 달마다: 연도·기간을 골라 비용 전부(영업외·법인세까지).
// 숫자는 비용표 계산(table.ts, 분개장 차변 − 대변) 그대로. 확인할 것은 월별 손익(plRows)과 같은 말, 거래처 까닭은 costWhy 가 센 것.
import { say } from "../calc/how";
import { hasSubs, buildCostTable, costWhy, deptsOf, evidenceOf, type CostParent, type CostTable, type TrialCheck } from "./table";
import { parentCode, plSection, type PLSection } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import { amt, cnt, pct, wonT } from "../calc/money";
import { plValue } from "../calc/profit";
import { isProvisionalMonth } from "../calc/provisional";
import { coversMonths } from "../calc/prev";
import { mdSlash, toIso } from "../calc/util";
import type { ReportModel } from "../report/model";
import { ftAttrs, ftSort, ftWrap } from "../report/filterTable";
import { byQuarter, esc } from "../report/format";
import { plRows } from "../report/plSheet";
import { needCount, sayOf } from "../report/readiness";
import { caret, dTd, ghName, lowerTable, nTd, pair, sheetBox, sumTd, th, tTd, type LowerRow, type Span } from "../report/sheet";

export const SHEET_ID = "r-cost-t";
export interface CostCtx {
  lines: JournalLine[]; prevLines: JournalLine[] | null; prev2Lines?: JournalLine[] | null; trial: TrialCheck | null;
  /** 설립일(YYYYMMDD). 세우기 전 달은 재작년 장부에서 빠진 달이 아니다. */ founded?: string | null;
  /** 장부에 숫자가 있는 마지막 날(YYYYMMDD, 오늘 이하). 잠정 달을 정한다. */ asOf: string; today: string;
  /** 지금 낼 월간 보고 모델 · 본인 모델. */ rep: ReportModel; now: ReportModel;
}
/** 고른 것. year·from·to·subs 는 「달마다」에만, dept 는 둘 다(부서 코드, "" = 부서 없음, null = 전체). */
export interface CostState { year: string; from: number; to: number; dept: string | null; subs: boolean; hideSalary: boolean }


export const REPORT_SECS: PLSection[] = ["원가", "판관비"];
const SECS: [PLSection, string][] = [["원가", "매출원가"], ["판관비", "판관비"], ["영업외비용", "영업외비용"], ["법인세", "법인세 등"]];
const groupOf = (code: string): string => { const i = SECS.findIndex(([s]) => s === plSection(code)); return `${i + 1}|${SECS[i]![1]}`; };
const poolOf = (c: CostCtx): JournalLine[] => [...c.lines, ...(c.prevLines ?? []), ...(c.prev2Lines ?? [])];
export const yearLines = (c: CostCtx, year: string): JournalLine[] => poolOf(c).filter((l) => l.date.slice(0, 4) === year);
export const yearsOf = (c: CostCtx): string[] => [...new Set(poolOf(c).map((l) => l.date.slice(0, 4)))].sort().reverse();
const parentsOf = (t: CostTable | null): CostParent[] => (t ? t.groups.flatMap((g) => g.parents) : []);
/** 보고 달 "YYYYMM". */
export const reportYm = (c: CostCtx): string => c.rep.monthSales.month.replace("-", "");
/** 한 해 표. 그 해 장부가 없으면 null(0원과 가른다). */
function yearTable(c: CostCtx, year: string, dept: string | null, secs?: readonly PLSection[]): CostTable | null {
  const ls = yearLines(c, year);
  return ls.length ? buildCostTable(ls, { year, from: 1, to: 12, dept, ...(secs ? { secs } : {}) }) : null;
}

// ───────── ① 보고 달 ─────────

type Won = number;
export interface ReportCost { code: string; name: string; month: Won; last: Won | null; ytd: Won; prev: Won | null; /** 재작년 한 해. 재작년 장부가 열두 달을 다 덮고 작년 장부도 있을 때만. */ prev2: Won | null; why: string; subs: CostParent["subs"] }
/** 두 달 사이 한 계정이 달라진 까닭: 같은 쪽으로 가장 크게 달라진 거래처 하나가 그 금액의 절반을 넘을 때만 적는다(그 밖은 여러 곳이 조금씩이라 이름 하나로 말하면 틀린다). */
function whyOf(diff: Won, rows: { name: string; now: Won; was: Won }[]): string {
  if (!diff) return "";
  const top = rows.map((r) => ({ ...r, d: r.now - r.was })).filter((r) => r.d * diff > 0).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  if (!top || Math.abs(top.d) * 2 < Math.abs(diff)) return "";
  return top.was === 0 && top.now > 0 ? `${top.name} 비용 ${wonT(top.now)}이 새로 들어왔습니다.`
    : top.now === 0 && top.was > 0 ? `지난달에는 ${top.name} 비용 ${wonT(top.was)}이 있었습니다.`
    : `${top.name} 비용이 ${wonT(Math.abs(top.d))} ${top.d > 0 ? "늘었습니다" : "줄었습니다"}.`;
}
/** 보고 달의 매출원가·판관비 계정들. 올해 지금까지 = 그해 장부 전부(월별 손익의 누계와 같은 기준), 지난달은 1월이면 작년 12월. */
export function reportCosts(c: CostCtx, dept: string | null) {
  const ym = reportYm(c), year = ym.slice(0, 4), m = +ym.slice(4), py = String(+year - 1);
  const t = yearTable(c, year, dept, REPORT_SECS), p = yearTable(c, py, dept, REPORT_SECS), py2 = String(+year - 2);
  const p2 = p && coversMonths(yearLines(c, py2), py2, 1, 12, c.founded) ? yearTable(c, py2, dept, REPORT_SECS) : null;   // 한 해 금액이므로 열두 달이 다 있을 때만
  const lastT = m > 1 ? t : p, li = m > 1 ? m - 2 : 11;
  const by = (x: CostTable | null) => new Map(parentsOf(x).map((r) => [r.code, r])), now = by(t), was = by(p), was2 = by(p2), last = by(lastT);
  const mine = (ls: JournalLine[]) => (dept === null ? ls : ls.filter((l) => (l.deptCode ?? "") === dept));
  const trades = (y: string, mo: number) => costWhy(mine(yearLines(c, y)), null, { year: y, from: mo, to: mo, code: null }, "account-trade");
  const a = trades(year, m), b = lastT ? (m > 1 ? trades(year, m - 1) : trades(py, 12)) : [], whys = new Map<string, Map<string, { name: string; now: Won; was: Won }>>();
  for (const [rows, k] of [[a, "now"], [b, "was"]] as const) for (const r of rows) {
    if (!r.trade) continue;   // 거래처 없는 전표는 까닭으로 부를 이름이 없다
    const g = whys.get(r.account!) ?? whys.set(r.account!, new Map()).get(r.account!)!, x = g.get(r.trade) ?? { name: r.name, now: 0, was: 0 };
    x[k] += r.now; g.set(r.trade, x);
  }
  const rows = [...new Set([...now.keys(), ...was.keys(), ...was2.keys()])].map((code): ReportCost => {
    const n = now.get(code), w = was.get(code), w2 = was2.get(code), month = n?.months[m - 1] ?? 0, l = lastT ? last.get(code)?.months[li] ?? 0 : null;
    return { code, name: (n ?? w ?? w2)!.name, month, last: l, ytd: n?.total ?? 0, prev: p ? w?.total ?? 0 : null, prev2: p2 ? w2?.total ?? 0 : null, subs: n?.subs ?? [], why: l === null ? "" : whyOf(month - l, [...(whys.get(code)?.values() ?? [])]) };
  }).filter((r) => r.month || r.last || r.ytd || r.prev || r.prev2).sort((x, y) => y.ytd - x.ytd || (y.prev ?? 0) - (x.prev ?? 0) || (y.prev2 ?? 0) - (x.prev2 ?? 0));
  const sum = (f: (r: ReportCost) => Won | null) => rows.reduce((n, r) => n + (f(r) ?? 0), 0);
  return { ym, year, m, rows, total: { month: sum((r) => r.month), last: lastT ? sum((r) => r.last) : null, ytd: sum((r) => r.ytd), prev: p ? sum((r) => r.prev) : null, prev2: p2 ? sum((r) => r.prev2) : null } };
}

// ───────── 그리기 ─────────

const NONE = "기록 없음";
const code = (c: string) => `<small>${esc(c)}</small>`;
const ftOpt = { find: "계정 이름·코드", ph: "계정 이름·코드" };

const diffTd = (d: Won | null) => `<td class="n${d !== null && d < 0 ? " neg" : ""}" data-l="달라진 금액">${amt(d, NONE)}</td>`;
const option = (v: string, label: string, on: boolean) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(label)}</option>`;
const pick = (k: string, label: string, options: string) => `<label><span class="vh">${label}</span><select name="${k}" data-k="${k}" aria-label="${label}">${options}</select></label>`;
const check = (k: string, label: string, on: boolean) => `<label class="cs-ck"><input type="checkbox" name="${k}" data-k="${k}"${on ? " checked" : ""}> ${label}</label>`;
/** 고른 팀은 두 표가 함께 쓴다. 그 해 장부에 없는 팀을 골라 두었어도 보기에 남겨, 지금 무엇으로 거르는지 보이고 되돌릴 수 있게 한다. */
const deptPick = (c: CostCtx, s: CostState, year: string) => {
  const ds = deptsOf(yearLines(c, year), year), lost = s.dept === null || ds.some((d) => d.code === s.dept) ? [] : yearsOf(c).flatMap((y) => deptsOf(yearLines(c, y), y)).filter((d) => d.code === s.dept).slice(0, 1);
  return pick("dept", "팀", option("*", "모든 팀", s.dept === null) + [...ds, ...lost].map((d) => option(d.code, d.name, d.code === s.dept)).join(""));
};
const noCost = (when: string, s: CostState) => `<p class="meta">${when} ${s.dept === null ? "비용" : "이 팀의 비용"}이 없습니다.</p>`;
const goOf = (id: string, picks: string, s: CostState, span: "m" | "y") => `<form id="cost-f-${id}" class="cs-pick">${picks}${check("hideSalary", "엑셀에서 급여 가리기", s.hideSalary)}<button type="button" class="tool-btn" data-act="xlsx" data-for="${span}">엑셀로 받기</button></form>`;
const headName = (label: string) => th(ftSort(label, "name", 1));
const qOf = (r: { name: string; code: string; subs: { code: string; name: string }[] }) => `${r.name} ${r.code} ${r.subs.map((x) => `${x.code} ${x.name}`).join(" ")}`;

function reportSpan(c: CostCtx, s: CostState): Span {
  const r = reportCosts(c, s.dept), all = s.dept === null, pl = all ? plRows(c.rep, c.now, null).filter((x) => x.id === "cogs" || x.id === "sga") : [];
  const need = needCount({ rows: pl }), off = c.trial?.diffs.length ? 1 : 0, prov = c.rep.profit.month.provisional;   // 잠정인지는 월별 손익과 같은 보고 모델에서 읽는다
  const notes = Object.fromEntries((["cogs", "sga"] as const).map((id, i) => { const x = pl.find((y) => y.id === id), warn = x ? sayOf(x) : "";
    return [`${i + 1}|${SECS[i]![1]}`, { html: `${warn ? `<b>${esc(warn)}</b> ` : ""}${esc(x?.why.join(" ") ?? "")}`, nd: !!warn }]; }));
  const same = r.year === c.today.slice(0, 4), H = { month: `${r.m}월${prov ? " (잠정)" : ""}`, last: `${r.m > 1 ? r.m - 1 : 12}월(지난달)`, ytd: same ? "올해 지금까지" : `${r.year}년`, prev: same ? "작년" : `${+r.year - 1}년`, prev2: same ? "재작년" : `${+r.year - 2}년` };
  const two = r.total.prev2 !== null;   // 재작년 칸은 재작년 장부가 있을 때만
  const tr = r.rows.map((x) => { const id = `m-${x.code}`, d = x.last === null ? null : x.month - x.last;
    return pair(id, `<td title="${esc(x.name)}">${caret(esc(x.name), id)}${code(x.code)}</td>${nTd(H.month, amt(x.month), " tot")}${nTd(H.last, amt(x.last, NONE))}${diffTd(d)}${nTd(H.ytd, amt(x.ytd))}${nTd("비율", pct(r.total.ytd ? x.ytd / r.total.ytd : null))}${nTd(H.prev, amt(x.prev, NONE))}${two ? nTd(H.prev2, amt(x.prev2, NONE)) : ""}<td class="wy">${say(x.why)}</td>`, two ? 9 : 8, "",
      ftAttrs({ q: qOf(x), by: { sec: groupOf(x.code) }, s: { name: x.name, month: x.month, last: x.last, diff: d, ytd: x.ytd, prev: x.prev, prev2: x.prev2 } }), "kid"); }).join("");
  const sums = (last: string) => `${sumTd(H.month, "month", " tot")}${r.total.last === null ? nTd(H.last, NONE) + nTd("달라진 금액", NONE) : sumTd(H.last, "last") + sumTd("달라진 금액", "diff")}${sumTd(H.ytd, "ytd")}<td class="n" data-l="비율" data-ft-pct="ytd" data-ft-of="${r.total.ytd}"></td>${r.total.prev === null ? nTd(H.prev, NONE) : sumTd(H.prev, "prev")}${two ? sumTd(H.prev2, "prev2") : ""}${last}`;
  const html = ftWrap("cost-m", { ...ftOpt, by: { options: [{ k: "sec", label: "구분" }], shut: [], always: SECS.slice(0, 2).map(([, n], i) => `${i + 1}|${n}`), notes, head: `<tr class="ft-gh sum">${ghName("개")}${sums(`<td class="wy" data-ft-note></td>`)}</tr>` } },
    `<table class="csh csh-t csh-cost"><thead><tr>${headName("원")}${th(ftSort(H.month, "month"), "n tot")}${th(ftSort(H.last, "last"), "n")}${th(ftSort("달라진 금액", "diff"), "n")}${th(ftSort(H.ytd, "ytd"), "n")}${th("비율", "n")}${th(ftSort(H.prev, "prev"), "n")}${two ? th(ftSort(H.prev2, "prev2"), "n") : ""}${th("확인할 것과 달라진 까닭", "wy")}</tr></thead><tbody>${tr}</tbody><tfoot><tr class="sum"><td>비용 합계<small><span data-ft-n></span>개</small></td>${sums(`<td class="wy"></td>`)}</tr></tfoot></table>`);
  return { k: "m", name: `${r.m}월 보고`, title: "월간 보고의 매출원가와 판관비를 이루는 비용",
    lead: `${!all ? "고른 팀의 비용만 봅니다. 확인할 것은 전체로 볼 때 나옵니다." : need + off ? `확인할 것 ${cnt(need + off)}가지가 남았습니다. 노란 줄입니다.` : "확인할 것이 없습니다."}${prov ? ` ${r.m}월은 장부 입력이 덜 끝난 잠정 숫자입니다.` : ""}`,
    go: goOf("m", deptPick(c, s, r.year), s, "m"), html: r.rows.length ? html : noCost(`${r.year}년에`, s) };
}

/** 「달마다」의 칸: 여섯 달까지는 달별로, 넘으면 끝 달이 든 분기만 달별로 두고 앞은 분기로 묶는다. */
export function periodCols(year: string, from: number, to: number): { head: string; months: string[] }[] {
  const ms = Array.from({ length: to - from + 1 }, (_, i) => from + i), ym = (m: number) => `${year}${String(m).padStart(2, "0")}`;
  return ms.length <= 6 ? ms.map((m) => ({ head: `${m}월`, months: [ym(m)] })) : byQuarter(ms, (m) => m, to).map((g) => ({ head: g.head, months: g.items.map(ym) }));
}
function monthsSpan(c: CostCtx, s: CostState): Span {
  const t = buildCostTable(yearLines(c, s.year), s), cols = periodCols(s.year, s.from, s.to), at = cols.map((x) => x.months.map((m) => t.months.indexOf(m)));
  const heads = cols.map((x) => `${x.head}${x.months.some((m) => isProvisionalMonth(m, c.asOf)) ? " (잠정)" : ""}`), vals = (r: { months: number[] }) => at.map((ix) => ix.reduce((n, i) => n + r.months[i]!, 0));
  const cell = (label: string, v: Won, id: string, ms: readonly string[], cls = "") => nTd(label, v ? `<button type="button" class="cn" data-ev="${ms.join(",")}" data-xopen="${id}">${amt(v)}</button>` : "", cls);
  const cells = (r: { id: string; months: number[]; total: number }) => `${vals(r).map((v, i) => cell(heads[i]!, v, r.id, cols[i]!.months)).join("")}${cell("합계", r.total, r.id, t.months, " tot")}${nTd("비율", pct(t.total ? r.total / t.total : null))}`;
  // 세부 보기: 세목이 있는 계정은 세목마다 제 줄로(「행사진행비_현장F&B」). 찾기·정렬·합계가 세목 금액 그대로 맞는다. 끄면 계정 한 줄.
  type Row = { id: string; code: string; name: string; months: number[]; total: number; parent: boolean; q: string };
  const n = cols.length + 3, rows = parentsOf(t).sort((a, b) => b.total - a.total).flatMap((p): Row[] => (s.subs && hasSubs(p)
    ? [...p.subs].sort((a, b) => b.total - a.total).map((x) => ({ ...x, id: `s-${x.code}`, name: `${p.name}_${x.name}`, parent: false, q: `${p.name}_${x.name} ${x.code} ${p.code}` }))
    : [{ ...p, id: `y-${p.code}`, parent: true, q: qOf(p) }]));
  const tr = rows.map((p) => pair(p.id, `<td title="${esc(p.name)}">${caret(esc(p.name), p.id)}${code(p.code)}</td>${cells(p)}`, n, "", ftAttrs({ q: p.q, by: { sec: groupOf(parentCode(p.code)) }, s: { name: p.name, tot: p.total, ...Object.fromEntries(vals(p).map((v, i) => [`c${i}`, v])) } }), "kid")).join("");
  const sums = `${heads.map((h, i) => sumTd(h, `c${i}`)).join("")}${sumTd("합계", "tot", " tot")}<td class="n" data-l="비율" data-ft-pct="tot" data-ft-of="${t.total}"></td>`;
  const html = ftWrap("cost-y", { ...ftOpt, by: { options: [{ k: "sec", label: "구분" }], shut: [], head: `<tr class="ft-gh sum">${ghName("개")}${sums}</tr>` } },
    `<table class="csh csh-y csh-costy"><thead><tr>${headName("원")}${heads.map((h, i) => th(ftSort(h, `c${i}`), "n")).join("")}${th(ftSort("합계", "tot"), "n tot")}${th("비율", "n")}</tr></thead><tbody>${tr}</tbody><tfoot><tr class="sum"><td>비용 합계<small><span data-ft-n></span>개</small></td>${sums}</tr></tfoot></table>`);
  const mo = (k: "from" | "to", label: string) => pick(k, label, Array.from({ length: 12 }, (_, i) => option(String(i + 1), `${i + 1}월${k === "from" ? "부터" : "까지"}`, i + 1 === s[k])).join(""));
  return { k: "y", name: "달마다", title: `${s.year}년 ${s.from === s.to ? `${s.from}월` : `${s.from}월부터 ${s.to}월까지`} 비용`,
    lead: `이자와 법인세까지 장부의 비용 전부입니다. 숫자를 누르면 그 기간의 전표가 열립니다.${s.to - s.from >= 6 ? " 여섯 달이 넘어 앞은 분기로 묶었습니다. 달별 숫자는 엑셀에 모두 있습니다." : ""}`,
    go: goOf("y", `${pick("year", "연도", yearsOf(c).map((y) => option(y, `${y}년`, y === s.year)).join(""))}${mo("from", "시작 달")}${mo("to", "끝 달")}${deptPick(c, s, s.year)}${check("subs", "세부 보기", s.subs)}`, s, "y"),
    html: rows.length ? html : noCost("이 기간에", s) };
}

function trialRow(tr: TrialCheck | null): LowerRow {
  const label = "위하고 시산표와 맞춰 본 것", x = "cost-trial";
  if (!tr) return { x, label, text: "위하고 시산표가 없어 맞춰 보지 못했습니다.", body: `<p class="meta">자료에서 위하고 시산표를 받으면 계정마다 원 단위로 맞춰 봅니다.</p>` };
  const until = `1월 1일부터 ${mdSlash(toIso(tr.asOf))}까지`;
  return { x, label, nd: tr.diffs.length > 0, text: tr.diffs.length ? `${until} 계정 ${cnt(tr.checked)}개 중 ${cnt(tr.diffs.length)}개가 다릅니다.` : `${until} 계정 ${cnt(tr.checked)}개 모두 맞음`,
    body: `<table><thead><tr>${th("계정")}${th("분개장", "n")}${th("시산표", "n")}${th("차이", "n")}</tr></thead><tbody>${tr.rows.map((r) => `<tr><td>${esc(r.name)}${code(r.code)}</td><td class="n">${amt(r.journal)}</td><td class="n">${amt(r.trial, "읽지 못함")}</td><td class="n">${r.trial === null ? "—" : r.trial === r.journal ? "0" : `<b class="bad">${amt(r.journal - r.trial)}</b>`}</td></tr>`).join("")}</tbody></table>` };
}

export const renderCosts = (c: CostCtx, s: CostState): string => sheetBox(SHEET_ID, [reportSpan(c, s), monthsSpan(c, s)], "", lowerTable([trialRow(c.trial)]));

// ───────── 펼침 ─────────

const EV_MAX = 300;
/** 줄 하나의 내역(펼칠 때 만든다): 전표 줄 · 팀별 · 세목별. x = 줄 이름(m-계정, y-계정, s-세목), picked = 「달마다」에서 누른 숫자의 달들. 이 표의 줄이 아니면 null. */
export function costPanel(c: CostCtx, s: CostState, x: string, picked: readonly string[] | null): string | null {
  const span = /^([mys])-(\d+)$/.exec(x);
  if (!span) return null;
  const rep = span[1] === "m", parent = span[1] !== "s", account = span[2]!, ym = reportYm(c), year = rep ? ym.slice(0, 4) : s.year, from = rep ? 1 : s.from, to = rep ? 12 : s.to;
  const ls = yearLines(c, year), t = buildCostTable(ls, { year, from, to, dept: s.dept }), p = parentsOf(t).find((q) => q.code === parentCode(account));
  const months = rep ? [ym] : picked ?? t.months, ev = evidenceOf(ls, t, account, months, parent), shown = ev.slice(0, EV_MAX), mo = (m: string) => `${+m.slice(4)}월`;
  const whenOf = (ms: readonly string[]) => (ms.length === 1 ? mo(ms[0]!) : `${mo(ms[0]!)}부터 ${mo(ms.at(-1)!)}까지`);
  const total = ev.reduce((n, l) => n + plValue(l), 0);
  const slips = `<h3>${whenOf(months)} 전표 <span class="meta">${cnt(ev.length)}행, 합계 ${wonT(total)}${ev.length > shown.length ? `, 앞 ${cnt(shown.length)}행만 보임` : ""}</span></h3>${ev.length
    ? `<table class="cost-ev"><thead><tr>${th("날짜", "d")}${th("전표", "d")}${th("계정", "t")}${th("부서", "t")}${th("거래처", "t")}${th("적요", "t")}${th("금액", "n")}</tr></thead><tbody>${shown.map((l) => `<tr>${dTd("날짜", mdSlash(toIso(l.date)))}${dTd("전표", esc(l.voucher))}${tTd("계정", l.accountName)}${tTd("부서", l.deptName || "—")}${tTd("거래처", l.tradeName)}${tTd("적요", l.remark)}${nTd("금액", amt(plValue(l)))}</tr>`).join("")}</tbody></table>`
    : `<p class="meta">이 기간에 전표가 없습니다.</p>`}`;
  // 팀별·세목별: 보고 달 표는 보고 달과 올해 지금까지, 달마다는 고른 기간의 합.
  const mi = +ym.slice(4) - 1, heads = rep ? [mo(ym), ytdName(c, year)] : [whenOf(t.months)], two = (r: { months: number[]; sum: number }) => (rep ? [r.months[mi]!, r.sum] : [r.sum]).map((v) => `<td class="n">${amt(v)}</td>`).join("");
  const small = (title: string, rows: { name: string; months: number[]; sum: number }[]) => (rows.length ? `<div><h3>${title}</h3><table><thead><tr>${th(title.split("별")[0]!)}${heads.map((h) => th(h, "n")).join("")}</tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td>${two(r)}</tr>`).join("")}</tbody></table></div>` : "");
  const teams = s.dept === null && parent ? costWhy(ls, null, { year, from, to, code: account }, "dept").map((r) => ({ name: r.name, months: r.months, sum: r.now })) : [];
  const subs = p && parent && hasSubs(p) ? [...p.subs].sort((a, b) => b.total - a.total).map((r) => ({ name: `${r.name} ${r.code}`, months: r.months, sum: r.total })) : [];
  const side = small("팀별", teams) + small("세목별", subs);
  return `${slips}${side ? `<div class="cs-two">${side}</div>` : ""}`;
}
const ytdName = (c: CostCtx, year: string) => (year === c.today.slice(0, 4) ? "올해 지금까지" : `${year}년`);

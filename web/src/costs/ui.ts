// 「비용표」 화면(#cost): 계정과목별 비용을 기간·부서로 골라 달별로 보고, 첨부 양식 엑셀로 내려받는다.
// 숫자는 분개장 값 그대로(차변 − 대변). 위하고 시산표와 비용 계정 묶음별로 원 단위 대조해 위에 보인다.
// 칸 숫자를 누르면 그 칸을 이루는 전표 줄이 아래에 열린다(줄 합 = 그 숫자).
import type { Captures } from "../localstore";
import { pageTable } from "../secTabs";
import { plValue } from "../calc/profit";
import type { CheckFixes } from "../calc/fixes";
import { nowBookDate, type JournalLine } from "../calc/journal";
import { buildCostTable, deptsOf, evidenceOf, hasSubs, trialCheck, type CostParent, type CostRow, type CostLines, type CostTable, type TrialCheck } from "./table";
import { costXlsx } from "./xlsx";
import { isProvisionalMonth } from "../calc/provisional";
import { toIso } from "../calc/util";
import { amt, cnt, pct, wonT } from "../calc/money";

const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const ymLabel = (ym: string) => `${ym.slice(0, 4)}-${ym.slice(4)}`;

interface State { year: string; from: number; to: number; dept: string | null; q: string; subs: boolean; sort: string; dir: 1 | -1; ev: { code: string; ym: string | null; parent: boolean } | null; hideSalary: boolean }

/** 정렬: "code"(계정 순), "total", 또는 달 번호 "m3". 같은 묶음 안에서만, 세부도 같은 기준으로. */
function sorted<T extends CostRow>(rows: T[], s: State, t: CostTable): T[] {
  if (!s.sort || s.sort === "code") return s.dir === 1 ? rows : [...rows].reverse();
  const val = (r: CostRow) => (s.sort === "total" ? r.total : r.months[Number(s.sort.slice(1)) - t.from] ?? 0);
  return [...rows].sort((a, b) => (val(b) - val(a)) * (s.dir === -1 ? 1 : -1) || a.code.localeCompare(b.code));
}

const hit = (q: string, ...xs: string[]) => !q || xs.some((x) => x.toLowerCase().includes(q.toLowerCase()));

export function renderCosts(t: CostTable, s: State, ctx: { depts: { code: string; name: string; n: number }[]; years: string[]; today: string; book?: string | null; trial: TrialCheck | null; lines: JournalLine[] }): string {
  const deptLabel = s.dept === null ? "전체" : ctx.depts.find((d) => d.code === s.dept)?.name ?? s.dept;
  // 잠정 = 장부 마지막 날짜(오늘 이하)의 달과 전월. 대표 보고와 같은 기준(사용자 2026-12-04). 장부가 없으면 오늘.
  const asOfDay = ctx.book ?? ctx.today;
  const sortBtn = (label: string, col: string) => {
    const on = s.sort === col || (!s.sort && col === "code");
    return `<button type="button" class="ft-sort" data-sort="${col}" aria-label="${esc(label)} 정렬">${esc(label)}<span class="ft-dir" aria-hidden="true">${on ? (s.dir === -1 ? " ▼" : " ▲") : ""}</span></button>`;
  };
  const cells = (r: CostRow, parent: boolean) => r.months.map((v, i) => `<td class="n">${v ? `<button type="button" class="cn" data-ev="${r.code}|${t.months[i]}|${parent ? 1 : 0}">${amt(v)}</button>` : ""}</td>`).join("");
  const totalCell = (r: CostRow, parent: boolean) => `<td class="n tot">${r.total ? `<button type="button" class="cn" data-ev="${r.code}||${parent ? 1 : 0}">${amt(r.total)}</button>` : ""}</td>`;
  let found = 0, foundSum = 0;
  const body: string[] = [];
  for (const g of t.groups) {
    if (!g.parents.length) continue;
    body.push(`<tr class="cg"><th colspan="${3 + t.months.length}" scope="rowgroup">${esc(g.label)}</th></tr>`);
    for (const p of sorted<CostParent>(g.parents, s, t)) {
      const pHit = hit(s.q, p.name, p.code);
      const subs = hasSubs(p) ? sorted(p.subs, s, t).filter((x) => pHit || hit(s.q, x.name, x.code, `${p.name}_${x.name}`)) : [];
      if (!pHit && !subs.length) continue;
      found++; foundSum += pHit ? p.total : subs.reduce((a, x) => a + x.total, 0);
      const target = s.ev && s.ev.code === p.code && s.ev.parent;
      body.push(`<tr class="${hasSubs(p) ? "cp" : "cs1"}${target ? " is-target" : ""}"><th scope="row">${esc(p.name)}<span class="code">${esc(p.code)}</span>${hasSubs(p) ? `<span class="subn"> 세부 ${p.subs.length}</span>` : ""}</th>${totalCell(p, true)}<td class="n">${pct(t.total ? p.total / t.total : null)}</td>${cells(p, true)}</tr>`);
      if (s.subs) for (const x of subs) body.push(`<tr class="csub${s.ev && s.ev.code === x.code && !s.ev.parent ? " is-target" : ""}"><th scope="row">${esc(x.name)}<span class="code">${esc(x.code)}</span></th>${totalCell(x, false)}<td class="n">${pct(t.total ? x.total / t.total : null)}</td>${cells(x, false)}</tr>`);
    }
    body.push(`<tr class="cgt"><th scope="row">${esc(g.label)} 합계</th><td class="n">${amt(g.total)}</td><td class="n">${pct(t.total ? g.total / t.total : null)}</td>${g.months.map((v) => `<td class="n">${v ? amt(v) : ""}</td>`).join("")}</tr>`);
  }
  // 비용 합계 줄은 표 아래(tfoot)에 둔다: 표를 쪽으로 넘겨도 늘 보인다.
  const totalRow = (`<tr class="cgt all"><th scope="row">비용 합계</th><td class="n">${amt(t.total)}</td><td class="n">${t.total ? "100.0%" : "–"}</td>${t.monthsTotal.map((v) => `<td class="n">${v ? amt(v) : ""}</td>`).join("")}</tr>`);
  const head = `<tr><th scope="col">${sortBtn("계정과목", "code")}</th><th scope="col" class="n">${sortBtn("합계", "total")}</th><th scope="col" class="n">비중</th>${t.months.map((m) => `<th scope="col" class="n">${sortBtn(`${Number(m.slice(4))}월`, `m${Number(m.slice(4))}`)}${isProvisionalMonth(m, asOfDay) ? `<span class="pending">잠정</span>` : ""}</th>`).join("")}</tr>`;
  const monthOpt = (sel: number) => Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === sel ? " selected" : ""}>${i + 1}월</option>`).join("");
  const g0 = t.groups.find((g) => g.key === "cost")!, g1 = t.groups.find((g) => g.key === "exp")!;
  const tr = ctx.trial;
  const trialLine = !tr ? `<p class="meta cost-check">위하고 시산표가 없어 원 단위 대조를 못 했습니다.</p>`
    : tr.status === "ok" ? `<p class="meta cost-check">위하고 시산표(${esc(ymd(tr.asOf))} 기준, 올해 누계)와 비용 계정 ${cnt(tr.checked)}개 묶음이 원 단위까지 같습니다.</p>`
    : `<div class="cost-check is-bad"><p><b>위하고 시산표(${esc(ymd(tr.asOf))} 기준)와 다른 계정 ${cnt(tr.diffs.length)}개</b>${tr.status === "unknown" ? " (시산표 금액을 읽지 못한 것 포함)" : ""}</p><ul>${tr.diffs.map((d) => `<li>${esc(d.name)} ${esc(d.code)}: 분개장 ${amt(d.journal)} · 시산표 ${d.trial === null ? "읽지 못함" : amt(d.trial)}</li>`).join("")}</ul></div>`;
  const evHtml = s.ev ? evidence(ctx.lines, t, s.ev) : "";
  return `<section class="cost block">
<div class="block-head"><h2>계정과목별 비용표</h2><p class="meta">기간 ${esc(ymLabel(t.months[0]!))} ~ ${esc(ymLabel(t.months.at(-1)!))} · 부서 ${esc(deptLabel)} · 단위 원 · 분개장 차변 − 대변</p></div>
<dl class="figs"><div class="fig"><dt>비용 합계</dt><dd>${amt(t.total)}</dd></div><div class="fig"><dt>행사비용(원가)</dt><dd>${amt(g0.total)} <small>${pct(t.total ? g0.total / t.total : null)}</small></dd></div><div class="fig"><dt>경비(판관비·영업외)</dt><dd>${amt(g1.total)} <small>${pct(t.total ? g1.total / t.total : null)}</small></dd></div></dl>
${trialLine}
<div class="cost-bar no-print">
<label>연도 <select data-k="year">${ctx.years.map((y) => `<option${y === t.year ? " selected" : ""}>${y}</option>`).join("")}</select></label>
<label>시작 <select data-k="from">${monthOpt(t.from)}</select></label>
<label>끝 <select data-k="to">${monthOpt(t.to)}</select></label>
<label>부서 <select data-k="dept"><option value="*">전체</option>${ctx.depts.map((d) => `<option value="${esc(d.code)}"${d.code === s.dept ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label>
<label class="ft-find"><span class="vh">검색</span><input type="search" class="ft-q" data-k="q" value="${esc(s.q)}" autocomplete="off" placeholder="검색: 계정 이름·코드"></label>
<label class="cost-chk"><input type="checkbox" data-k="subs"${s.subs ? " checked" : ""}> 세부 보기</label>
</div>
<div class="cost-bar no-print">
<button type="button" class="tool-btn" data-act="xlsx">엑셀 다운로드</button>
<label class="cost-chk"><input type="checkbox" data-k="hideSalary"${s.hideSalary ? " checked" : ""}> 엑셀에서 급여 월별 숨기기(공유용)</label>
</div>
${s.q ? `<p class="meta" aria-live="polite">찾은 계정 ${cnt(found)}개 · 합계 ${wonT(foundSum)} (아래 합계 줄은 찾기와 상관없이 전체)</p>` : ""}
<div class="cost-scroll"><table class="cost-t"><thead>${head}</thead><tbody>${body.join("")}</tbody><tfoot>${totalRow}</tfoot></table></div>
<p class="foot-note">숫자를 누르면 그 금액을 이루는 전표 행이 아래에 열립니다. 당월·전월은 미반영 비용이 있을 수 있어 「잠정」입니다. 세부는 위하고 세목 계정(예: 행사진행비_현장F&amp;B)입니다.</p>
<div id="cost-ev">${evHtml}</div>
</section>`;
}

function evidence(lines: JournalLine[], t: CostTable, e: { code: string; ym: string | null; parent: boolean }): string {
  const rows = evidenceOf(lines, t, e.code, e.ym, e.parent);
  const sum = rows.reduce((a, l) => a + plValue(l), 0);
  // 계정 이름: 묶음 계정은 비용표가 정한 이름(앞부분 잘라 다시 만들지 않음), 세목은 전표의 계정 이름.
  const parentName = e.parent ? t.groups.flatMap((g) => g.parents).find((p) => p.code === e.code)?.name : undefined;
  const name = parentName ?? rows[0]?.accountName ?? e.code;
  const shown = rows.slice(0, 300);
  return `<section class="cost-evb" tabindex="-1"><div class="block-head"><h3>근거 전표 · ${esc(name)} ${esc(e.code)}${e.parent ? " (세부 포함)" : ""} · ${e.ym ? esc(ymLabel(e.ym)) : "기간 전체"}</h3><button type="button" class="ev-btn" data-act="evclose">닫기</button></div>
<p class="meta">${cnt(rows.length)}행 · 합계 ${wonT(sum)}${rows.length > shown.length ? ` · 앞 ${cnt(shown.length)}행만 보임` : ""}</p>
<div class="cost-scroll"><table class="cost-evt"><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>부서</th><th>거래처</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${shown.map((l) => `<tr><td class="nowrap">${esc(ymd(l.date))}</td><td>${esc(l.voucher)}</td><td>${esc(l.accountName)}</td><td class="nowrap">${esc(l.deptName || "–")}</td><td>${esc(l.tradeName)}</td><td>${esc(l.remark)}</td><td class="n">${amt(plValue(l))}</td></tr>`).join("")}</tbody></table></div></section>`;
}

function ymd(d: string) { return toIso(d); }

/** 비용표·경영 살핌이 여는 해: 올해 줄이 있으면 장부 해(costLines year), 1월 초처럼 올해 분개장이 비어 작년 줄만 있으면 그 줄의 가장 늦은 해(빈 해를 열지 않음). 줄이 없으면 null. */
export function shownYear(c: Pick<CostLines, "year" | "lines" | "prevLines">): string | null {
  if (c.lines.length && c.year) return String(c.year);
  const all = [...c.lines, ...(c.prevLines ?? [])];
  return all.length ? all.reduce((m, l) => (l.date > m ? l.date : m), "").slice(0, 4) : null;
}

/** 기본 기간: 그 해 1월 ~ 지난달(지난 해면 12월). 1월이면 1월만. */
export function defaultPeriod(year: string, today: string): { from: number; to: number } {
  if (year < today.slice(0, 4)) return { from: 1, to: 12 };
  const m = Number(today.slice(4, 6));
  return { from: 1, to: Math.max(1, m - 1) };
}

export function mountCosts(root: HTMLElement, today: () => string) {
  let lines: JournalLine[] = [], prevLines: JournalLine[] = [], trial: TrialCheck | null = null;
  let s: State | null = null, bookYear = "";
  // 올해 분개장과 작년 분개장은 연도가 달라 겹치지 않는다. 표는 고른 연도 줄만 더한다(buildCostTable).
  const linesOf = (year: string) => [...lines, ...prevLines].filter((l) => l.date.slice(0, 4) === year);
  const draw = () => {
    if (!s) { root.innerHTML = `<p class="meta">위하고 분개장을 수집하면 계정과목별 비용표가 나옵니다.</p>`; return; }
    const ls = linesOf(s.year);
    const t = buildCostTable(ls, s);
    const years = [...new Set([...lines, ...prevLines].map((l) => l.date.slice(0, 4)))].sort().reverse();
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.k;
    root.innerHTML = renderCosts(t, s, { depts: deptsOf(ls, s.year), years, today: today(), book: nowBookDate(lines, trial?.asOf, today()), trial: s.year === trial?.asOf.slice(0, 4) ? trial : null, lines: ls });
    // 긴 표는 화면 높이에 맞춘 쪽으로(화면 안에서 다시 스크롤하지 않게). 다시 그려도 보던 쪽을 기억한다.
    pageTable(root.querySelector<HTMLTableElement>("table.cost-t"), 15, { key: "cost-t" });
    pageTable(root.querySelector<HTMLTableElement>("table.cost-evt"), 10);
    if (focus === "q") { const q = root.querySelector<HTMLInputElement>('[data-k="q"]')!; q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  };
  root.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (!s || !el.dataset.k) return;
    const k = el.dataset.k;
    if (k === "year") { s.year = el.value; Object.assign(s, defaultPeriod(s.year, today())); s.ev = null; }
    else if (k === "from") { s.from = Number(el.value); if (s.to < s.from) s.to = s.from; s.ev = null; }
    else if (k === "to") { s.to = Number(el.value); if (s.from > s.to) s.from = s.to; s.ev = null; }
    else if (k === "dept") { s.dept = el.value === "*" ? null : el.value; s.ev = null; }
    else if (k === "subs") s.subs = (el as HTMLInputElement).checked;
    else if (k === "hideSalary") { s.hideSalary = (el as HTMLInputElement).checked; return; }
    else return;
    draw();
  });
  root.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (!s || el.dataset.k !== "q") return;
    s.q = el.value.trim(); draw();
  });
  root.addEventListener("click", (e) => {
    if (!s) return;
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    if (b.dataset.sort) {
      const col = b.dataset.sort, num = col !== "code";
      if ((s.sort || "code") === col) { if (s.dir === (num ? 1 : -1)) { s.sort = ""; s.dir = 1; } else s.dir = s.dir === 1 ? -1 : 1; }
      else { s.sort = col; s.dir = num ? -1 : 1; }
      draw(); return;
    }
    if (b.dataset.ev) {
      const [code, ym, p] = b.dataset.ev.split("|");
      s.ev = { code: code!, ym: ym || null, parent: p === "1" };
      draw();
      root.querySelector<HTMLElement>(".cost-evb")?.scrollIntoView({ block: "start" });
      root.querySelector<HTMLElement>(".cost-evb")?.focus({ preventScroll: true });
      return;
    }
    if (b.dataset.act === "evclose") { s.ev = null; draw(); return; }
    if (b.dataset.act === "xlsx") {
      const ls = linesOf(s.year), t = buildCostTable(ls, s);
      const deptLabel = s.dept === null ? "전체" : deptsOf(ls, s.year).find((d) => d.code === s!.dept)?.name ?? s.dept;
      const blob = new Blob([costXlsx(t, { deptLabel, hideSalary: s.hideSalary }) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      // 한글 파일 이름은 크롬이 blob 내려받기에서 "download"로 바꾸는 일이 있어 영문(transfer/ui.ts 와 같음)
      const file = `costs_${t.months[0]}-${t.months.at(-1)}${s.dept === null ? "" : `_dept${s.dept || "none"}`}.xlsx`;
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: file });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  return {
    /** c = costLines(all, fixes) 한 번 정리한 분개장 줄. 다시 계산 단계가 한 번 만들어 비용표·경영 살핌에 함께 넘긴다(같은 정리 되풀이 금지). */
    show(c: CostLines) {
      lines = c.lines; prevLines = c.prevLines ?? [];
      trial = trialCheck(lines, c.trial ? { rows: c.trial.rows, asOf: c.trial.asOf } : null);
      if (!lines.length && !prevLines.length) { s = null; draw(); return; }
      // 해는 shownYear 하나(경영 살핌과 같음). 장부 해가 바뀌면(1월 새 분개장) 처음 해에 머물러 있던 비용표도 따라간다.
      const year = shownYear(c)!;
      if (s && s.year === bookYear && year !== bookYear) s = null;
      bookYear = year;
      if (!s) {
        s = { year, ...defaultPeriod(year, today()), dept: null, q: "", subs: true, sort: "", dir: 1, ev: null, hideSalary: true };
      }
      draw();
    },
  };
}

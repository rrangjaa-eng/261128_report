// 골라 넣는 항목 일곱 가지와 연말 전망·재무 상태·차입금의 근거 묶음(사용자 카드 2026-12-30 「빠진 10가지 모두 붙이기」).
// 셈은 다시 하지 않는다: 대표 보고 표를 낸 그 계산(모델, extras.ts 의 workOf·dueOf·endedOf)의 건별 줄을 더해 다시 낸 합을 대표 보고 숫자와 대조한다(항목 코드 x-…, format.ts figB).
import { howTable } from "../calc/how";
import { opProfitCogs } from "../calc/profit";
import { amt, cnt, eokT, pct, pctPt, pctT, signedAmt, signedEokT, wonT } from "../calc/money";
import { profitPct } from "../calc/profit";
import { toIso } from "../calc/util";
import { SALES_END_LABEL } from "../calc/unbilled";
import { cogsHow, sgaHow } from "../closing/remaining";
import { inAny, LOANS } from "../calc/accounts";
import { ask, basis, biggest, g, pick, remark, sumOf } from "./basis";
import { ledgerLoans, loanBal, loanRef, n, secSum } from "./docs";
import { cardRef, chosenIds, dueOf, endedOf, EXTRAS, raiseRef, workOf, type ExtraCtx, type ExtraId, type ExtraScreen, type ExtraStore } from "./extras";
import { collectFigures, day, esc, md, month, record } from "./format";
import type { ReportModel, Statement, Won } from "./model";

/** 대조하는 칸: 근거에서 더해 낸 값(원 단위). */
const v = (ref: string, x: Won, text = amt(x)) => n((record(ref, x), text));
const tr = (cells: string, at = "") => `<tr${at}>${cells}</tr>`;
const td = (s: string) => `<td>${s}</td>`;
const raw = (s: string, sub = "") => `<td class="raw">${esc(s)}${sub ? `<span class="sub">${sub}</span>` : ""}</td>`;
const sumRow = (name: string, cells: string, span = 1) => tr(`<th${span > 1 ? ` colspan="${span}"` : ""}>${name}</th>${cells}`);
const total = <T>(xs: readonly T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const howOf = (id: ExtraId): string => howTable(EXTRAS.find((x) => x.id === id)!.how);
const top = (label: string | undefined, amount: Won | undefined) => (label && amount !== undefined ? `\n가장 큰 것은 ${esc(label)}(${eokT(amount)})입니다.` : "");
const projectName = (m: ReportModel, code: string) => m.projects.find((p) => p.id === code)?.name ?? "";

/** 한 달 고정비: 손익분기와 같은 달들의 판관비 평균. */
function fixedTable(m: ReportModel, ref: string, fixed: Won): string {
  const used = m.breakeven?.used ?? [];
  return g(["달", "판관비(장부)|n"], used.map((x) => tr(td(month(x.month, m.asOf.slice(0, 4))) + n(amt(x.sga)))), sumRow(used.length ? `한 달 고정비(${cnt(used.length)}개월 평균)` : "한 달 고정비", v(ref, used.length ? total(used, (x) => x.sga) / used.length : fixed)));
}

function usableBasis(m: ReportModel): string {
  const u = m.usable;
  if (!u) return "";
  const a = u.advance, till = md(u.until), acc = m.accounts ?? [], bal = acc.length ? total(acc, (x) => x.balance) : u.balance;
  const plan = u.outs.filter((x) => !x.tax), taxes = u.outs.filter((x) => x.tax), sum = (xs: typeof u.outs) => total(xs, (x) => x.amount ?? 0);
  const out = sum(plan), tax = sum(taxes), held = total(a.rows, (x) => x.cost - x.paid - x.pending), left = bal - out - tax - held;
  const big = biggest(plan.map((x) => ({ name: x.name, amount: x.amount ?? 0 })));
  return basis(0, "x-usable", "실제로 쓸 수 있는 자금", () => {
    const line = (x: (typeof u.outs)[number]) => tr(`<td class="nowrap">${md(x.date)}</td>` + raw(x.name) + td(esc(x.from)) + td(x.state) + n(x.amount === null ? "금액 미정" : amt(x.amount)), pick(x.id, `${md(x.date)} ${esc(x.name)}`, x.amount ?? 0));
    const cols = ["날짜", "내용", "자료", "금액 구분", "금액|n"];
    return g(["구분", "금액|n", "셈"], [
        tr(td("통장 잔액") + v("x-usable.balance", bal) + td(`${md(m.asOf)} 장부의 회사 통장 ${acc.length ? `${cnt(acc.length)}개 ` : ""}합계`)),
        tr(td("− 예정 출금") + v("x-usable.out", out) + td(`아래 ${cnt(plan.length)}건 합계`)), tr(td("− 납부할 세금·보험료") + v("x-usable.tax", tax) + td(`아래 ${cnt(taxes.length)}건 합계`)),
        tr(td("− 선수금 중 원가로 나갈 금액") + v("x-usable.held", held) + td("아래 행사별 뺀 금액 합계")),
      ], sumRow("실제로 쓸 수 있는 자금", v("x-usable.total", left) + "<td></td>")) +
      `<p class="plain">예정 출금(${till}까지)</p>` + g(cols, plan.map(line), sumRow(`계 ${cnt(plan.length)}건`, n(amt(out)), 4)) +
      `<p class="plain">세금·보험료(${till}까지)</p>` + g(cols, taxes.map(line), sumRow(`계 ${cnt(taxes.length)}건`, n(amt(tax)), 4)) +
      `<p class="plain">선수금(행사별)</p>` + g(["행사", "선수금|n", "원가 비율|n", "원가 몫|n", "먼저 지급|n", "예정 출금에 든 금액|n", "뺀 금액|n"], a.rows.map((x, i) => {
        const name = x.code ? projectName(m, x.code) : "", label = x.code ? `${x.code} ${name}`.trim() : x.kind;
        return tr(raw(name || label, x.code && name ? esc(x.code) : "") + n(amt(x.got)) + n(pct(x.share, 1)) + n(amt(x.cost)) + n(amt(x.paid)) + n(amt(x.pending)) + n(amt(x.cost - x.paid - x.pending)), pick(`adv-${x.code ?? i}`, `선수금 ${esc(label)}`, x.cost - x.paid - x.pending));
      }), sumRow("계", v("x-usable.advance", total(a.rows, (x) => x.got)) + n("") + n(amt(total(a.rows, (x) => x.cost))) + v("x-usable.prepaid", total(a.rows, (x) => x.paid)) + v("x-usable.pending", total(a.rows, (x) => x.pending)) + n(amt(held)))) +
      (u.fixed === null ? "" : `<p class="plain">한 달 고정비</p>${fixedTable(m, "x-usable.fixed", u.fixed)}`) + howOf("usable");
  }, () => ({ sum: wonT(left),
    say: `통장 잔액 ${eokT(bal)}에서 ${till}까지 나갈 금액 ${eokT(out)}, 세금·보험료 ${eokT(tax)}, 선수금 중 원가로 나갈 금액 ${eokT(held)}을 빼면 <b>${eokT(left)}</b>입니다.${top(big?.name, big?.amount)}`,
    asks: [ask("들어올 금액은 왜 넣지 않았나요?", "입금은 늦어질 수 있어 이미 있는 자금만 셌습니다."), ask("선수금은 왜 빼나요?", "먼저 받은 금액이라 앞으로 그 행사의 원가로 나갑니다. 전액이 아니라 원가로 나갈 몫만 뺐습니다."),
      ...(u.taxRough || u.taxUnknown ? [ask("세금 금액은 확정인가요?", [...(u.taxRough ? [`추정 금액이 ${cnt(u.taxRough)}건 있습니다.`] : []), ...(u.taxUnknown ? [`금액을 몰라 빼지 못한 것이 ${cnt(u.taxUnknown)}건 있습니다.`] : [])].join(" "))] : [])] }));
}

function workBasis(m: ReportModel, c: ExtraCtx): string {
  const w = workOf(m, c);
  if (!w) return "";
  const y = m.asOf.slice(0, 4), count = total(w.months, (x) => x.rows.length), profits = w.months.map((x) => ({ month: x.month, amount: total(x.rows, (r) => r.profit ?? 0) }));
  type Row = (typeof w.undated)[number];
  const line = (r: Row) => tr(raw(r.name, esc(r.id)) + `<td class="nowrap">${r.date ? md(r.date) : "미정"}</td>` + n(r.quote ? amt(r.quote) : "미정") + n(r.budget ? amt(r.budget) : "미정") + n(r.profit === null ? "제외" : amt(r.profit)), pick(r.id, `${esc(r.id)} ${esc(r.name)}`, r.profit ?? 0));
  const cols = ["행사", "시작일", "견적|n", "예산|n", "예상 이익|n"];
  return basis(0, "x-workload", "앞으로 석 달 일감과 고정비", () => w.months.map((x, i) => `<p class="plain">${month(x.month, y)} 시작 행사 ${cnt(x.rows.length)}건</p>` + g(cols, x.rows.map(line), sumRow("예상 이익 계", v(`x-workload.${x.month}`, profits[i]!.amount), 4))).join("") +
    (w.undated.length ? `<p class="plain">행사일 미정 ${cnt(w.undated.length)}건(어느 달에도 넣지 않음)</p>${g(cols, w.undated.map(line))}` : "") + (w.fixed === null ? "" : `<p class="plain">한 달 고정비</p>${fixedTable(m, "x-workload.fixed", w.fixed)}`) + howOf("workload"),
  () => ({ sum: `등록 행사 ${cnt(count)}건 예상 이익 ${wonT(sumOf(profits))}`,
    say: `앞으로 석 달 안에 시작하는 등록 행사는 ${cnt(count)}건이고 예상 이익은 ${eokT(sumOf(profits))}입니다.${w.fixed === null ? "" : `\n한 달 고정비는 ${eokT(w.fixed)}입니다.`}`,
    asks: [ask("새로 따낼 일감은 들어 있나요?", "인트라넷에 등록된 행사만 셌습니다. 등록 전 일감은 넣지 않았습니다.")] }));
}

function dueBasis(m: ReportModel, c: ExtraCtx): string {
  const rows = dueOf(m, c);
  if (!rows) return "";
  const FROM = { 신고: "결산·세금의 신고 일정", 차입금: "차입금 만기·상환 예정", 직접: "직접 넣은 기한" };
  return basis(0, "x-deadlines", "회사 기한", () => g(["기한", "내용", "할 일", "자료"], rows.length ? rows.map((r, i) => tr(`<td class="nowrap">${day(r.date)}</td>` + raw(r.what) + td(esc(r.todo) || "—") + td(FROM[r.from]), pick(`${r.date}-${i}`, `${md(r.date)} ${esc(r.what)}`, 0))) : [tr(`<td class="c" colspan="4">석 달 안 기한 없음</td>`, pick("none", "석 달 안 기한 없음", 0))],
      sumRow("건수", v("x-deadlines.count", rows.length, `${cnt(rows.length)}건`), 3)) + howOf("deadlines"),
  () => ({ sum: `${cnt(rows.length)}건`, say: rows[0] ? `앞으로 석 달 안에 지킬 기한은 ${cnt(rows.length)}건입니다. 가장 가까운 것은 ${day(rows[0].date)} ${esc(rows[0].what)}입니다.` : "앞으로 석 달 안에 지킬 기한은 없습니다." }));
}

function endedBasis(m: ReportModel, c: ExtraCtx): string {
  const e = endedOf(m, c), mo = month(m.lastMonth.month), rev = total(e.rows, (r) => r.revenue), cost = total(e.rows, (r) => r.cost), worst = e.rows.find((r) => r.profit < 0);
  return basis(0, "x-ended", `${mo} 끝난 행사 결산`, () => g(["프로젝트", "매출(장부)|n", "원가(장부)|n", "이익|n", "이익률|n"], e.rows.map((r) =>
      tr(raw(r.name, esc(r.id)) + v(`x-ended.${r.id}.rev`, r.revenue) + v(`x-ended.${r.id}.cost`, r.cost) + v(`x-ended.${r.id}.profit`, r.revenue - r.cost) + n(pctPt(r.rate)), pick(r.id, `${esc(r.id)} ${esc(r.name)}`, r.profit))),
      e.rows.length ? sumRow(`계 ${cnt(e.rows.length)}건`, v("x-ended.total.rev", rev) + v("x-ended.total.cost", cost) + v("x-ended.total.profit", rev - cost) + n(pctPt(profitPct(rev, rev - cost)))) : "") +
    (e.open ? remark(`${mo}에 끝난 행사 ${cnt(e.count)}건 가운데 ${cnt(e.open)}건은 정산 중이라 제외.`) : "") + howOf("ended"),
  () => ({ sum: `${cnt(e.rows.length)}건 이익 ${wonT(rev - cost)}`, say: e.rows.length ? `${mo}에 끝나고 정산까지 마친 행사 ${cnt(e.rows.length)}건의 이익은 <b>${eokT(rev - cost)}</b>입니다.${worst ? `\n손실이 가장 큰 행사는 ${esc(worst.name)}(${eokT(worst.profit)})입니다.` : ""}` : `${mo}에 끝난 행사 가운데 정산을 마친 것은 없습니다.` }));
}

function cardBasis(m: ReportModel): string {
  const c = m.cardTeams;
  if (!c) return "";
  const ds = c.depts.map((d) => ({ d, ref: cardRef(d.code), now: total(d.accounts, (a) => a.now), before: total(d.accounts, (a) => a.before) })), now = total(ds, (x) => x.now), before = total(ds, (x) => x.before), big = biggest(ds.map((x) => ({ name: x.d.name, amount: x.now })));
  return basis(0, "x-card", `${month(c.month)} 법인카드 사용`, () => g(["부서", "항목(계정)", "전월|n", `${month(c.month)}|n`, "증감|n"], ds.flatMap(({ d, ref, now: cur, before: was }) => [
      ...d.accounts.map((a) => tr(td(esc(d.name)) + raw(a.name, esc(a.code)) + n(amt(a.before)) + n(amt(a.now)) + (d.up && a.name === d.up.name && a.now - a.before === d.up.diff ? v(`${ref}.up`, a.now - a.before, signedAmt(a.now - a.before)) : n(signedAmt(a.now - a.before))), pick(`${d.code || "none"}-${a.code}`, `${esc(d.name)} ${esc(a.name)}`, a.now))),
      tr(`<th colspan="2">${esc(d.name)} 계</th>` + n(amt(was)) + v(ref, cur) + v(`${ref}.diff`, cur - was, signedAmt(cur - was)), ` class="subtotal"`),
    ]), sumRow("계", n(amt(before)) + v("x-card.total", now) + v("x-card.total.diff", now - before, signedAmt(now - before)), 2)) + howOf("card"),
  () => ({ sum: wonT(now), say: `${month(c.month)} 법인카드 사용은 <b>${eokT(now)}</b>이고 전월보다 ${signedEokT(now - before)} 달라졌습니다.${top(big?.name, big?.amount)}`, asks: [ask("직원별로도 볼 수 있나요?", "부서와 항목까지만 나눴습니다. 직원별 금액은 만들지 않습니다.")] }));
}

function clientsBasis(m: ReportModel): string {
  const c = m.clientChange;
  if (!c) return "";
  const y = +c.year, two = !!c.old, all = [["added", "신규", c.added.rows], ["kept", "계속", c.kept.rows], ["gone", "올해 거래 없음", c.gone.rows], ["old", "작년부터 매출 없음", c.old?.rows ?? []], ["rest", "거래처 미확인", c.rest.rows]] as const;
  type Row = (typeof c.rest.rows)[number];
  const cells = (id: string, xs: readonly Row[]) => (two ? v(`x-clients.${id}.before2`, total(xs, (r) => r.before2 ?? 0)) : "") + v(`x-clients.${id}.before`, total(xs, (r) => r.before)) + v(`x-clients.${id}.now`, total(xs, (r) => r.now));
  const rows = all.flatMap(([, , xs]) => xs), now = total(rows, (r) => r.now), before = total(rows, (r) => r.before);
  return basis(0, "x-clients", "고객 변화", () => g(["구분", "거래처", ...(two ? [`${y - 2}년|n`] : []), `${y - 1}년|n`, `${y}년|n`], all.filter(([id, , xs]) => xs.length || (id !== "old" && id !== "rest")).flatMap(([id, name, xs]) => [
      ...xs.map((r, i) => tr(td(name) + raw(r.name || "거래처 이름 없음", esc(r.code)) + (two ? n(amt(r.before2 ?? 0)) : "") + n(amt(r.before)) + n(amt(r.now)), pick(`${id}-${r.code || i}`, esc(r.name || name), r.now))),
      tr(`<th colspan="2">${name} 계${id === "rest" ? "" : ` ${cnt(xs.length)}곳`}</th>${cells(id, xs)}`, ` class="subtotal"`)]), sumRow("매출 계", cells("all", rows), 2)) + howOf("clients"),
  () => ({ sum: `신규 ${cnt(c.added.rows.length)}곳, 거래 없음 ${cnt(c.gone.rows.length)}곳`,
    say: `올해 새로 매출이 생긴 거래처는 ${cnt(c.added.rows.length)}곳(${eokT(total(c.added.rows, (r) => r.now))})입니다.\n작년에 매출이 있었는데 올해 없는 거래처는 ${cnt(c.gone.rows.length)}곳(작년 ${eokT(total(c.gone.rows, (r) => r.before))})입니다.`,
    asks: [ask("작년과 기간이 같나요?", `작년은 1년 전체이고 올해는 ${md(m.asOf)}까지입니다.`)] }));
}

function staffBasis(m: ReportModel): string {
  const s = m.staffCost;
  if (!s) return "";
  const ys = [...(s.before2 ? [{ y: +s.year - 2, s: s.before2 }] : []), ...(s.before ? [{ y: +s.year - 1, s: s.before }] : []), { y: +s.year, s: s.now }].map((x) => {
    const known = x.s.rows.filter((r) => r.heads), wage = total(known, (r) => r.wage ?? 0), heads = total(known, (r) => r.heads ?? 0);
    return { ...x, wage, heads, months: known.length, per: heads ? wage / heads : 0 };
  }), now = ys.at(-1)!;
  const annual = now.months ? (now.wage / now.months) * 12 : 0;
  return basis(0, "x-staff", "인원과 급여", () => ys.map((x) => `<p class="plain">${x.y}년</p>` + g(["달", "인원|n", "급여 합계(회사)|n"], x.s.rows.map((r) => tr(td(month(r.month)) + n(r.heads === null ? "미확인" : `${cnt(r.heads)}명`) + n(amt(r.wage)), pick(r.month, `${x.y}년 ${month(r.month)} 급여 합계`, r.wage ?? 0))),
        sumRow(`${cnt(x.months)}개월 계`, n(`월평균 ${cnt(x.months ? x.heads / x.months : 0, 1)}명`) + v(`x-staff.${x.y}.total`, x.wage)) + sumRow("1인당 한 달 급여", v(`x-staff.${x.y}.perHead`, x.per), 2))).join("") +
      `<p class="plain">인상·채용 시 연간 증가액</p>` + g(["구분", "셈", "금액|n"], [
        ...s.raise.map((r) => tr(td(`급여 ${pctT(r.rate)} 인상`) + td(`월평균 ${wonT(annual / 12)} × 12 × ${pctT(r.rate)}`) + v(raiseRef(r.rate), Math.round(annual * r.rate)))),
        tr(td("평균 급여로 1명 채용") + td(`1인당 ${wonT(now.per)} × 12`) + v("x-staff.hire", Math.round(now.per * 12)))]) + howOf("staff"),
  () => ({ sum: `${now.y}년 급여 합계 ${wonT(now.wage)}`, say: `${now.y}년 ${cnt(now.months)}개월의 직원 급여 합계는 <b>${eokT(now.wage)}</b>이고, 1인당 한 달 ${eokT(now.per)}입니다.`, asks: [ask("직원별 금액도 있나요?", "회사 합계만 셉니다. 직원별 금액은 만들지 않습니다."), ask("임원 급여도 들어 있나요?", "임원 급여, 회사 부담 보험료, 퇴직금은 들어 있지 않습니다.")] }));
}

const OF: Record<ExtraId, (m: ReportModel, c: ExtraCtx) => string> = { usable: usableBasis, workload: workBasis, deadlines: dueBasis, ended: endedBasis, card: cardBasis, clients: clientsBasis, staff: staffBasis };
/** 고른 항목의 [이름, 근거 묶음]을 대표 보고와 같은 차례로. 대표 보고에서 자료가 없어 빠진 항목은 여기서도 빠진다(그려 보며 적힌 대표 숫자는 버린다: 근거 숫자로 세면 근거가 없어도 「일치」가 된다). */
export const extraItems = (s: ExtraStore, screen: ExtraScreen, m: ReportModel, c: ExtraCtx): [title: string, body: () => string][] =>
  chosenIds(s, screen).map((id) => EXTRAS.find((x) => x.id === id)!).filter((x) => collectFigures(() => x.draw(m, c)).out).map((x) => [x.name, () => OF[x.id](m, c)]);

/** 연말 전망: 확정(장부) + 잔여 확보(결산의 남은 몫 예상) = 연말 전망. */
export function outlookBasis(m: ReportModel): string {
  const o = m.outlook;
  if (!o) return "";
  type P = { code: string; name: string; quote: number | null; booked: number | null; revenue: number; cost: number };
  const f = o.from, r = f?.remain, ps: readonly P[] = r?.projects ?? o.projects.map((p) => ({ ...p, name: "", quote: null, booked: null }));
  const rev = f?.revenue ?? o.ytd.revenue, op = f ? opProfitCogs(f) : o.ytd.operating;
  const restRev = total(ps, (p) => p.revenue), cogs = total(ps, (p) => p.cost), sga = r ? sumOf(r.sgaByAccount) : restRev - cogs - (o.end.operating - o.ytd.operating), restOp = opProfitCogs({ revenue: restRev, cogs, sga });
  const until = day(toIso(o.basis)), diff = o.prev ? rev + restRev - o.prev.revenue : 0;
  return basis(0, "x-outlook", "연말 전망", () => g(["구분", "확정(장부)|n", "잔여 확보|n", "연말 전망|n"], [
      tr(td("매출") + v("x-outlook.rev.ytd", rev) + v("x-outlook.rev.rest", restRev) + v("x-outlook.rev.end", rev + restRev)),
      ...(f ? [tr(td("− 원가") + n(amt(f.cogs)) + n(amt(cogs)) + n(amt(f.cogs + cogs))), tr(td("− 판관비") + n(amt(f.sga)) + n(amt(sga)) + n(amt(f.sga + sga)))] : []),
    ], sumRow("영업이익", v("x-outlook.op.ytd", op) + v("x-outlook.op.rest", restOp) + v("x-outlook.op.end", op + restOp))) +
      (o.prev || o.target ? g(["견주는 값", "금액|n", "연말 전망과의 차이|n"], [
        ...(o.target ? [tr(td("연간 목표 매출") + n(amt(o.target)) + n(signedAmt(rev + restRev - o.target)))] : []),
        ...(o.prev ? [tr(td(`전월 전망(${month(toIso(`${o.prev.month}01`))} 기록)`) + n(amt(o.prev.revenue)) + v("x-outlook.diff", diff, signedAmt(diff)))] : [])]) : "") +
      `<p class="plain">잔여 확보: 프로젝트별</p>` + g(["프로젝트", "견적|n", "장부 매출|n", "잔여 매출|n", "잔여 원가|n"], ps.map((p) => tr(raw(p.name || projectName(m, p.code) || p.code, esc(p.code)) + n(amt(p.quote)) + n(amt(p.booked)) + n(amt(p.revenue)) + n(amt(p.cost)), pick(p.code, `${esc(p.code)} ${esc(p.name)}`, p.revenue))),
        sumRow(`계 ${cnt(ps.length)}건`, n(amt(restRev)) + n(amt(cogs)), 3)) + (r ? remark(`잔여 매출 = 견적 − 장부 매출. 잔여 원가 = ${cogsHow(r.costBasis)}.`) : "") +
      (r?.settled.length ? `<p class="plain">매출이 끝나 넣지 않은 프로젝트</p>${g(["프로젝트", "까닭", "넣지 않은 금액|n"], r.settled.map((p) => tr(raw(p.name, esc(p.code)) + td(esc(SALES_END_LABEL[p.why] ?? p.why)) + n(amt(p.amount)))))}` : "") +
      (r ? `<p class="plain">잔여 판관비: 계정별</p>${g(["계정", "금액|n"], r.sgaByAccount.map((a) => tr(raw(accountName(m.statement, a.code), esc(a.code)) + n(amt(a.amount)), pick(`sga-${a.code}`, `판관비 ${esc(accountName(m.statement, a.code))}`, a.amount))), sumRow("계", n(amt(sga))))}${remark(`${sgaHow(r)}.`)}` : ""),
  () => ({ sum: `연말 매출 ${wonT(rev + restRev)}`,
    say: `장부에 든 매출 ${eokT(rev)}에 등록된 프로젝트의 잔여 매출 ${eokT(restRev)}을 더해 연말 매출은 <b>${eokT(rev + restRev)}</b>으로 봅니다.\n영업이익은 ${eokT(op + restOp)}입니다.`,
    asks: [ask("장부 매출은 언제까지인가요?", `${until}까지 넣은 전표입니다.`), ask("새로 따낼 일감은 들어 있나요?", "인트라넷에 등록된 프로젝트만 넣었습니다. 등록 전 일감은 넣지 않았습니다.")] }));
}
const accountName = (st: Statement | null | undefined, code: string) => st?.rows.find((r) => r.code.slice(0, 3) === code.slice(0, 3))?.name ?? code;

/** 재무 상태: 계정별 잔액을 더해 자산·부채·자본을 해마다 다시 낸다. */
export function bsBasis(m: ReportModel): string {
  const st = m.statement;
  if (!st) return "";
  const A = ["유동자산", "비유동자산"] as const, L = ["유동부채", "비유동부채"] as const, y = +m.asOf.slice(0, 4), pe = st.prevEnd ?? null, pe2 = (pe && st.prevEnd2) || null;
  const at = [...(pe2 ? [{ k: "prev2", y: y - 2, e: pe2 }] : []), ...(pe ? [{ k: "prev", y: y - 1, e: pe }] : []), { k: "now", y, e: { rows: st.rows, assets: 0, liabilities: 0 } }].map((x) => {
    const rs = x.e.rows;   // 예전에 받은 결산표처럼 계정별 줄이 없으면 총계만
    return { ...x, assets: rs ? secSum({ ...st, rows: rs }, [...A]) : x.e.assets, liabilities: rs ? secSum({ ...st, rows: rs }, [...L]) : x.e.liabilities, of: new Map((rs ?? []).map((r) => [`${r.section}|${r.code}`, r])) };
  });
  const now = at.at(-1)!, prev = at.find((x) => x.k === "prev");
  const keys = (secs: readonly string[]) => [...new Set([...at].reverse().flatMap((x) => [...x.of.keys()]))].filter((k) => secs.includes(k.split("|")[0]!)).sort((a, b) => a.split("|")[1]!.localeCompare(b.split("|")[1]!));
  const part = (name: string, id: "assets" | "liabilities", secs: readonly string[]) => [...keys(secs).map((k) => {
      const r = at.map((x) => x.of.get(k)), name = [...r].reverse().find(Boolean)!.name, a = now.of.get(k)?.amount ?? 0;
      return tr(td(k.split("|")[0]!) + raw(name, esc(k.split("|")[1]!)) + at.map((x, i) => n(x.e.rows ? amt(r[i]?.amount ?? 0) : "—")).join("") + (prev ? n(prev.e.rows ? signedAmt(a - (prev.of.get(k)?.amount ?? 0)) : "—") : ""), pick(k.replace("|", "-"), esc(name), a));
    }), sums(name, id, (x) => x[id])];
  const sums = (name: string, id: string, f: (x: (typeof at)[number]) => number) => tr(`<th colspan="2">${name}</th>${at.map((x) => v(`x-bs.${id}.${x.k}`, f(x))).join("")}${prev ? v(`x-bs.${id}.diff`, f(now) - f(prev), signedAmt(f(now) - f(prev))) : ""}`, ` class="subtotal"`);
  const eq = now.assets - now.liabilities;
  return basis(0, "x-bs", "재무 상태(계정별)", () => g(["구분", "계정", ...at.map((x) => `${x.y}년${x.k === "now" ? "" : " 말"}|n`), ...(prev ? ["전년 대비|n"] : [])], [
      ...part("자산 총계", "assets", A), ...part("부채 총계", "liabilities", L), sums("자본 총계(자산 − 부채)", "equity", (x) => x.assets - x.liabilities)]) +
      remark("위하고 시산표의 계정별 잔액. 작년과 재작년은 그해 12월 31일 시산표."),
  () => ({ sum: `자본 ${wonT(eq)}`, say: `자산 ${eokT(now.assets)}에서 부채 ${eokT(now.liabilities)}을 빼면 자본은 <b>${eokT(eq)}</b>입니다.${prev ? `\n작년 말보다 ${signedEokT(eq - prev.assets + prev.liabilities)} 달라졌습니다.` : ""}`, asks: [ask("확정된 결산인가요?", "아닙니다. 결산 전 장부 기준이라 감가상각비 등 결산 때 넣는 금액에 따라 달라질 수 있습니다.")] }));
}

export const hasLoans = (m: ReportModel) => !!(m.loans?.length || ledgerLoans(m));
/** 차입금: 차입처별 합계와 장부(시산표)의 차입금 계정 잔액. */
export function loansBasis(m: ReportModel): string {
  const ls = m.loans ?? [], led = ledgerLoans(m);
  if (!hasLoans(m)) return "";
  const sum = total(ls, loanBal), rows = (m.statement?.rows ?? []).filter((r) => inAny(r.code.slice(0, 3), LOANS)), ledger = sumOf(rows), debt = led === null ? sum : ledger;
  return basis(0, "x-loans", "차입금", () => (ls.length ? `<p class="plain">차입처별</p>` + g(["차입처", "상환 방식", "만기", "잔액(장부)|n"], ls.map((x, i) => tr(raw(x.name) + td(x.kind ? `${esc(x.kind)} 상환` : "미확인") + `<td class="nowrap">${x.due ? esc(x.due) : "미확인"}</td>` + v(loanRef(x, i), loanBal(x)), pick(x.key || String(i), esc(x.name), loanBal(x)))), sumRow(`계 ${cnt(ls.length)}건`, v("x-loans.sum", sum), 3)) : "") +
      (led === null ? "" : `<p class="plain">장부의 차입금 계정별</p>` + g(["계정", "잔액|n"], rows.map((r) => tr(raw(r.name, esc(r.code)) + n(amt(r.amount)), pick(`acct-${r.code}`, esc(r.name), r.amount))), sumRow("계", v("x-loans.ledger", ledger)))) +
      sumOnce(debt),
  () => ({ sum: wonT(debt), say: `차입금 잔액은 <b>${eokT(debt)}</b>입니다.${ls.length ? `\n차입처는 ${cnt(ls.length)}건입니다.` : ""}${led !== null && ls.length && Math.abs(ledger - sum) >= 0.5 ? `\n장부의 차입금 계정 합계가 차입처별 합계와 ${wonT(Math.abs(ledger - sum))} 다릅니다.` : ""}` }));
}
const sumOnce = (debt: Won) => g(["구분", "금액|n"], [tr(td("총괄 현황의 차입금") + v("x-loans.debt", debt))]);

/** 항목 코드(x-…) → 대조표에 적을 이름. 묶음 이름은 항목 이름과 같다. */
export function extraLabel(ref: string, m?: ReportModel): string | null {
  const [id = "", ...rest] = ref.split(".");
  if (!id.startsWith("x-")) return null;
  const name = EXTRAS.find((x) => `x-${x.id}` === id)?.name ?? { "x-outlook": "연말 전망", "x-loans": "차입금", "x-bs": "재무 상태" }[id] ?? id;
  const WHEN: Record<string, string> = { now: "올해", before: "작년", before2: "재작년", prev: "작년 말", prev2: "재작년 말", diff: "증감", up: "가장 많이 늘어난 항목", rev: "매출", cost: "원가", profit: "이익", total: "계", perHead: "1인당 한 달 급여", ytd: "확정", rest: "잔여 확보", end: "연말 전망", op: "영업이익",
    balance: "통장 잔액", out: "예정 출금", tax: "세금·보험료", held: "선수금 중 원가", fixed: "한 달 고정비", advance: "선수금", prepaid: "먼저 지급한 금액", pending: "예정 출금에 든 금액", count: "건수", hire: "1명 채용", assets: "자산", liabilities: "부채", equity: "자본", added: "신규", kept: "계속", gone: "올해 거래 없음", old: "작년부터 매출 없음", all: "계", sum: "차입처별 계", ledger: "장부 잔액", debt: "잔액", none: "부서 없음" };
  const word = (x: string, i: number): string => {
    if (id === "x-ended" && i === 0 && x !== "total") return m?.projects.find((p) => p.id === x)?.name ?? x;
    if (id === "x-card" && i === 0 && x !== "total" && x !== "none") return m?.cardTeams?.depts.find((d) => d.code === x)?.name ?? x;
    if (id === "x-loans" && !(x in WHEN)) return m?.loans?.find((l, k) => loanRef(l, k) === ref)?.name ?? x;
    if (id === "x-clients" && i === 0 && x === "rest") return "거래처 미확인";
    const raise = /^raise(\d+)$/.exec(x);
    return raise ? `급여 ${pctT(+raise[1]! / 1000)} 인상` : /^\d{4}-\d{2}$/.test(x) ? `${month(x)} 예상 이익` : /^\d{4}$/.test(x) ? `${x}년` : WHEN[x] ?? x;
  };
  return `${name}: ${rest.map(word).join(" ")}`;
}

// 경영관리 보고(사용자 요청 2026-11-30): 대표 보고 숫자마다 원 단위 근거를 붙인 결재 문서.
// 대표 보고와 같은 모델(본인 확인표 체크 + 대표 보고에서 고친 값)을 쓰고, 항목 번호도 대표 보고와 같다(대표 보고 1항의 근거 = 경영관리 보고 1항).
// 합계는 모델의 합계를 옮겨 적지 않고 아래 건별 줄을 더해 다시 낸다. 그 합을 대표 보고에 찍힌 숫자와 항목 코드(ref)로 대조해
// 하나라도 다르면 문서 맨 위에 "어긋남"을 띄우고 인쇄를 막는다(mgmtPage). 줄은 코드 열쇠(거래처코드·전표·요청 번호·프로젝트 코드)로만 잇는다.
import type { ForecastLine, MonthFlow, Project, ReportModel, Won } from "./model";
import { teamGross } from "./model";
import { payoutsOf, teamName, teamOf, teamMissing, paper, grid, item, sub, remark, n, dot, PAST_NOTE, type ViewState, weekLabel, weekName, pjT, clT } from "./docs";
import { expectedCarry, isRough, planWindow, payGroups, projectRates, shownProjects, withExpected } from "./derive";
import { collectFigures, day, esc, fig, figT, record, md, month, pct, ref, type Figure } from "./format";
import { editId, FIELDS, type EditKind, type EditStatus } from "./edits";
import { isoAddDays, isoMonthEnd as monthLast } from "../calc/util";
import { earlyWord } from "./changes";
import { amt, cnt, signedAmt, wonT } from "../calc/money";

/** 긴 요청 내용은 앞부분만(전문은 인트라넷 지급요청). */
const cut = (t: string, k = 70) => (t.length > k ? `${t.slice(0, k)}…` : t);

export type MgmtScreen = "week" | "month" | "year" | "team";

/** 대표 보고 숫자 하나와 경영관리 보고에서 다시 낸 숫자. */
export interface Recon { ref: string; label: string; ceo: Won; mgmt: Won | null; ok: boolean }

/** 대표 보고에 찍힌 숫자(항목·값)가 경영관리 보고에 같은 항목·같은 값으로 있는지. 0.5원 안이면 같다. */
export function reconcile(ceo: Figure[], mg: Figure[]): Recon[] {
  const seen = new Set<string>(), out: Recon[] = [];
  for (const f of ceo) {
    const k = `${f.ref}|${Math.round(f.value)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const same = mg.filter((g) => g.ref === f.ref);
    const hit = same.find((g) => Math.abs(g.value - f.value) < 0.5);
    // 대표 보고에 이 항목 값이 하나뿐이면, 경영관리 보고의 같은 항목은 모두 그 값이어야 한다(한 곳만 맞고 다른 곳이 틀린 것을 잡음).
    const single = ceo.every((c) => c.ref !== f.ref || Math.abs(c.value - f.value) < 0.5);
    const odd = single ? same.find((g) => Math.abs(g.value - f.value) >= 0.5) : undefined;
    out.push({ ref: f.ref, label: refLabel(f.ref), ceo: f.value, mgmt: odd ? odd.value : hit ? hit.value : same[0]?.value ?? null, ok: !!hit && !odd });
  }
  return out;
}

/** 항목 코드 → 사람이 읽는 이름. */
export function refLabel(r: string): string {
  const m = (re: RegExp) => re.exec(r);
  if (r === "pay") return "금요일 출금 합계";
  if (r === "ar") return "연체 매출채권 합계";
  if (r === "sales") return "매출";
  if (r === "fw-low") return "4주 중 가장 적은 잔액";
  if (r === "inout") return "지난달 입금·출금";
  if (r === "profit-month") return "이달 이익";
  if (r === "profit-ytd") return "올해 누계 이익";
  if (r === "o-dept") return "팀 이익(올해)";
  if (r === "o-dept-gp") return "팀 총이익(올해)";
  let x;
  if ((x = m(/^fw-w(\d)$/))) return `${+x[1]! + 1}주째 주말 잔액`;
  if ((x = m(/^flow-(\d{4})-(\d{2})$/))) return `${x[1]}년 ${+x[2]!}월 말 잔액`;
  if ((x = m(/^payg-(.+)$/))) return `출금 묶음(자금항목 ${x[1]})`;
  if ((x = m(/^(pay|req)-(.+)$/))) return `출금 ${x[2]}`;
  if ((x = m(/^ar-(.+)$/))) return `연체 매출채권 ${x[1]}`;
  if (r === "inv") return "계산서 미발행 합계";
  if ((x = m(/^inv-(.+)$/))) return `계산서 ${x[1]}`;
  if ((x = m(/^in-(.+)$/))) return `입금 ${x[1]}`;
  if ((x = m(/^out-(.+)$/))) return `출금 ${x[1]}`;
  if ((x = m(/^team-(.+)$/))) return `팀 실적 ${x[1]}`;
  if ((x = m(/^proj-(.+)$/))) return `프로젝트 ${x[1]}`;
  return r;
}

// ───────── 공통 ─────────

/** 괘선 표(금액 단위 「원」은 문서 정보에 한 번). 줄마다 같은 회색 보조 글 「자금계획(원 전표 없음)」이 3줄 이상이면 표 아래 ※ 한 줄로. */
const NO_SRC = `<span class="sub">자금계획(원 전표 없음)</span>`;
const g = (cols: string[], rows: string[], foot = "") => {
  const same = rows.filter((r) => r.includes(NO_SRC)).length >= 3;
  const rs = same ? rows.map((r) => r.replace(NO_SRC, "")) : rows;
  return grid(cols, rs.length ? rs : [`<tr><td class="c" colspan="${cols.length}">없음</td></tr>`], foot) + (same ? `<p class="remark">※ 거래처 근거: 자금계획(원 전표 없음).</p>` : "");
};
/** 고친 칸 표시(인쇄에도 나옴: 근거 문서는 원자료와 다른 줄을 밝힌다). */
const edMark = (m: ReportModel, kind: EditKind, key: string | null | undefined, ...fields: string[]) =>
  key && fields.some((f) => m.edited?.has(editId(kind, key, f))) ? ` <span class="mg-ed">(고침)</span>` : "";
/** 근거 전표 줄 합이 금액과 다르면 눈에 띄게(같으면 아래 목록 줄 수만). */
const evCheck = (lines: { amount: Won }[] | undefined, amount: Won) => {
  if (!lines?.length) return `<span class="sub">근거 전표 없음</span>`;
  const s = lines.reduce((a, l) => a + l.amount, 0);
  return Math.abs(s - amount) < 0.5 ? "" : `<span class="sub warn">전표 ${cnt(lines.length)}줄 합 ${amt(s)}(다름)</span>`;
};
/** 근거 전표 줄 목록(접어 둠. 인쇄에는 줄 수만 나옴). */
function evList(m: ReportModel, r: string): string {
  const ls = m.evidence[r];
  if (!ls?.length) return "";
  return `<details class="mg-ev"><summary>근거 전표 ${cnt(ls.length)}줄</summary><table class="grid mg-evt"><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>거래처</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${ls.map((l) => `<tr><td class="nowrap">${l.date ? md(l.date) : ""}</td><td>${esc(l.no)}</td><td>${esc(l.account)}</td><td>${esc(l.client)}</td><td>${esc(l.memo)}</td><td class="n">${amt(l.amount)}</td></tr>`).join("")}</tbody></table></details>`;
}
const sumOf = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);

/** 자금 줄 하나(4주·6개월 근거). */
interface CashRow { date: string; kind: "들어옴" | "나감"; label: string; src: string; amount: Won }

/** 날짜 순 입출금 줄로 잔액을 다시 낸다. 기간(구간)마다 끝 잔액·입금·출금 예정과 가장 적은 날. */
function runCash(opening: Won, rows: CashRow[], spans: { from: string; to: string }[]) {
  let bal = opening;
  let low = { date: spans[0]?.from ?? "", balance: opening };
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === "들어옴" ? -1 : 1));
  const out = spans.map((s) => {
    const rs = sorted.filter((r) => r.date >= s.from && r.date <= s.to);
    const byDay = new Map<string, CashRow[]>();
    for (const r of rs) (byDay.get(r.date) ?? byDay.set(r.date, []).get(r.date)!).push(r);
    const lines: { row: CashRow; bal: Won | null }[] = [];
    let i = 0, o = 0;
    for (const [d, xs] of byDay) {
      xs.forEach((r, k) => {
        if (r.kind === "들어옴") { bal += r.amount; i += r.amount; } else { bal -= r.amount; o += r.amount; }
        lines.push({ row: r, bal: k === xs.length - 1 ? bal : null });   // 그날 끝 잔액은 그날 마지막 줄에만
      });
      if (bal < low.balance) low = { date: d, balance: bal };
    }
    return { ...s, in: i, out: o, end: bal, lines };
  });
  return { spans: out, low };
}

function cashTable(sp: ReturnType<typeof runCash>["spans"][number], head: string, endRef: string | null, open = false): string {
  const rows = sp.lines.map(({ row, bal }) => `<tr><td class="nowrap">${md(row.date)}</td><td>${row.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(row.label)}<span class="sub">${esc(row.src)}</span></td>${n(row.kind === "들어옴" ? amt(row.amount) : "")}${n(row.kind === "나감" ? amt(row.amount) : "")}${n(bal == null ? "" : amt(bal))}</tr>`);
  const endCell = endRef ? fig(endRef, sp.end) : amt(sp.end);
  return `<details class="mg-fold"${open ? " open" : ""}><summary><span>${head}</span><span class="mg-sum">들어올 ${amt(sp.in)} · 나갈 ${amt(sp.out)} · 끝 잔액 ${amt(sp.end)}</span></summary>${g(["날짜", "구분", "내용", "입금 예정|n", "출금 예정|n", "그날 끝 잔액|n"], rows, `<tr><th colspan="3">${cnt(sp.lines.length)}건 · 끝 잔액</th>${n(amt(sp.in))}${n(amt(sp.out))}${n(endCell)}</tr>`)}</details>`;
}

/** 예상 입출금(잔액에 넣지 않는 것)을 더한 가장 적은 날. 대표 보고(derive)와 같은 규칙: 예상은 그날 확정 움직임 뒤에 더한다. */
function lowWithExpected(opening: Won, rows: CashRow[], exp: CashRow[], from: string, to: string) {
  const delta = new Map<string, Won>();
  for (const r of [...rows, ...exp]) if (r.date >= from && r.date <= to) delta.set(r.date, (delta.get(r.date) ?? 0) + (r.kind === "들어옴" ? r.amount : -r.amount));
  let bal = opening, low = { date: from, balance: opening };
  for (const d of [...delta.keys()].sort()) { bal += delta.get(d)!; if (bal < low.balance) low = { date: d, balance: bal }; }
  return low;
}

// ───────── 주간 ─────────

function weekPay(m: ReportModel, st: ViewState): string {
  const all = payoutsOf(m, st);
  const pays = all.filter((p) => p.checked), left = all.filter((p) => !p.checked);
  const isReq = (id: string) => m.unplannedRequests.some((x) => x.id === id);
  const payRef = (id: string) => (isReq(id) ? `req-${id}` : `pay-${id}`);
  const row = (p: (typeof all)[number], i: number, withFig: boolean) => {
    const q = p.request, pr = p.project !== undefined ? p.project : q?.project ?? null;
    const req = isReq(p.id);
    const [kind, key]: [EditKind, string | null | undefined] = req ? ["req", p.id] : ["pay", p.key];
    const what = p.what !== undefined ? p.what : q ? [q.item, q.detail].filter(Boolean).join(" · ") : "";
    const src = req ? `지급요청 ${esc(p.id)}` : p.key ? `자금계획 ${esc(p.key.replace(/^plan:/, "").split("|")[0]!)}` : "자금계획(원 전표 없음)";
    const qcell = q ? `${esc(q.requester)} ${md(q.date)}<span class="sub">요청 ${amt(q.amount)}${q.amount !== p.amount ? " <b>금액 다름</b>" : ""}</span>` : `<b>요청서 없음</b>`;
    const pname = pr ? m.projects.find((x) => x.id === pr.code)?.name ?? pr.name : "";
    const proj = pr ? `${pjT(esc(pname), pname)}<span class="sub">${esc(pr.code)}</span>` : "";
    return `<tr><td class="c">${i + 1}</td><td class="cl">${clT(ref(payRef(p.id), esc(p.client)), p.client)}<span class="sub">${src}</span></td><td class="pj">${proj}${edMark(m, kind, key, "project")}</td><td>${esc(cut(what))}${edMark(m, kind, key, "what")}</td><td>${qcell}</td>${n((withFig ? fig(payRef(p.id), p.amount) : amt(p.amount)) + edMark(m, kind, key, "amount", "drop"))}</tr>`;
  };
  const cols = ["번호", "거래처·근거", "프로젝트", "내용", "지급요청서", "금액|n"];
  const total = sumOf(pays);
  const groups = [...payGroups(pays)];
  const groupNote = groups.length ? remark(`대표 보고에서 한 줄로 묶은 것(지급요청서 없고 같은 자금항목 3건 이상): ${groups.map(([k, gs]) => `${esc(gs[0]!.itemName || k)} ${cnt(gs.length)}건 ${(record(`payg-${k}`, sumOf(gs)), amt(sumOf(gs)))}`).join(" · ")}`) : "";
  return sub(0, `대표 보고에 넣은 출금 ${cnt(pays.length)}건`, g(cols, pays.map((p, i) => row(p, i, true)), `<tr><th colspan="5">합계 ${cnt(pays.length)}건</th>${n(fig("pay", total))}</tr>`) +
      remark("근거: 자금계획은 위하고 비고의 원 전표(거래처코드-날짜번호), 지급요청은 인트라넷 요청 번호로 이음. 지급요청서는 자금계획 줄과 짝지은 요청.") + groupNote) +
    (left.length ? sub(1, `넣지 않은 것 ${cnt(left.length)}건(합계에 없음)`, g(cols, left.map((p, i) => row(p, i, false)), `<tr><th colspan="5">합계에 넣지 않음</th>${n(amt(sumOf(left)))}</tr>`) +
      remark("자금계획에 없던 요청 중 자금 현황에서 체크하지 않은 것과, 대표 보고에서 뺀 출금.")) : "");
}

function weekCash(m: ReportModel, st: ViewState): string {
  const fw = m.fourWeeks;
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const payTotal = sumOf(pays);
  const parts: string[] = [];
  // 가. 출발 잔액 = 계좌 합
  const acc = sumOf(m.accounts.map((a) => ({ amount: a.balance })));
  parts.push(sub(0, "오늘 잔액(출발)", m.accounts.length
    ? g(["계좌", "잔액|n"], m.accounts.map((a) => `<tr><td>${esc(a.name)}<span class="sub">${esc(a.id)}</span></td>${n(amt(a.balance))}</tr>`), `<tr><th>계좌 합계</th>${n(amt(acc))}</tr>`) +
      (Math.abs(acc - fw.opening) < 0.5 ? remark(`출발 잔액 ${wonT(fw.opening)} = 계좌 합계.`) : remark(`<span class="warn">출발 잔액 ${wonT(fw.opening)}이 계좌 합계와 ${wonT(fw.opening - acc)} 다름.</span>`))
    : `<p class="plain">계좌별 잔액 없음(시산표가 없음). 출발 잔액 ${wonT(fw.opening)}.</p>`));
  // 나. 날짜별 자금계획 + 금요일 출금
  const rows: CashRow[] = fw.plan
    ? fw.plan.filter((p) => !(p.kind === "나감" && p.date === fw.payDate)).map((p) => ({ date: p.date, kind: p.kind, label: p.label, src: `자금계획 ${p.key.replace(/^t:/, "거래처 ").replace(/^item:/, "항목 ")}`, amount: p.amount }))
    : fw.flows.flatMap((f) => [...(f.in ? [{ date: f.date, kind: "들어옴" as const, label: "자금계획 입금(건별 없음)", src: "", amount: f.in }] : []), ...(f.out ? [{ date: f.date, kind: "나감" as const, label: "자금계획 출금(건별 없음)", src: "", amount: f.out }] : [])]);
  // 자금계획 건별 합이 대표 보고가 쓴 날짜별 합과 같은지(같은 원자료에서 나왔으니 다르면 계산 오류)
  const flowGap = fw.plan ? fw.flows.filter((f) => {
    const rs = rows.filter((r) => r.date === f.date);
    return Math.abs(sumOf(rs.filter((r) => r.kind === "들어옴")) - f.in) > 0.5 || Math.abs(sumOf(rs.filter((r) => r.kind === "나감")) - f.out) > 0.5;
  }) : [];
  if (payTotal) rows.push({ date: fw.payDate, kind: "나감", label: `${day(fw.payDate)} 출금 ${cnt(pays.length)}건`, src: "1항 합계", amount: payTotal });
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정에 넣는다(사용자 2026-12-04). 체크해 금요일 출금에 넣은 요청은 뺀다.
  const taken = new Set(pays.map((p) => `req_${p.id}`));
  for (const e of fw.expected) if (!taken.has(e.id) && !isRough(e)) rows.push({ date: e.date, kind: e.kind, label: e.label, src: e.cat ?? "예상", amount: e.amount });
  const r = runCash(fw.opening, rows, fw.weeks);
  const tbl = r.spans.map((s, i) => cashTable(s, `${weekName(s.from)} (${md(s.from)}~${md(s.to)})`, `fw-w${i}`, i === 0)).join("");
  // 다. 예상(잔액에 넣지 않음)
  const exp: CashRow[] = fw.expected.filter((e) => !taken.has(e.id) && isRough(e)).map((e) => ({ date: e.date, kind: e.kind, label: e.label, src: "예상", amount: e.amount }));
  const from = fw.weeks[0]?.from ?? fw.payDate, to = fw.weeks.at(-1)?.to ?? fw.payDate;
  const lowE = lowWithExpected(fw.opening, rows, exp, from, to);
  const lowV = r.low.balance;   // 대표 보고는 확정분(그래프·표와 같은 값, 사용자 2026-12-04)
  parts.push(sub(1, "날짜별 입금·출금 예정(자금계획 + 확실한 예상)", tbl +
    remark(`4주 중 가장 적은 잔액: ${md(r.low.date)} ${wonT(r.low.balance)}${exp.length ? `, 예상까지 넣으면 ${md(lowE.date)} ${wonT(lowE.balance)}` : ""} → 대표 보고 금액 ${figT("fw-low", lowV)}.${m.minCash ? ` 최소 보유현금 ${wonT(m.minCash)}.` : ""}` +
      (flowGap.length ? `<br><span class="warn">자금계획 건별 합이 날짜별 합과 다른 날 ${cnt(flowGap.length)}일: ${flowGap.slice(0, 5).map((f) => md(f.date)).join(", ")}.</span>` : ""))));
  parts.push(sub(2, `어림 예상(프로젝트 남은 예산·미수 입금, 잔액에 넣지 않음) ${cnt(exp.length)}건`,
    g(["날짜", "구분", "내용", "금액|n"], exp.sort((a, b) => a.date.localeCompare(b.date)).map((e) => `<tr><td class="nowrap">${md(e.date)}</td><td>${e.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(e.label)}</td>${n(amt(e.amount))}</tr>`),
      exp.length ? `<tr><th colspan="3">들어올 ${amt(sumOf(exp.filter((e) => e.kind === "들어옴")))} · 나갈</th>${n(amt(sumOf(exp.filter((e) => e.kind === "나감"))))}</tr>` : "")));
  if (m.planChanges?.length) parts.push(sub(3, `지난주 보고보다 바뀐 일정 ${cnt(m.planChanges.length)}건(전부)`,
    g(["구분", "내용", "지난주|n", "지금|n", "잔액에|n"], m.planChanges.map((x) => `<tr><td>${x.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(x.label)}${earlyWord(x) ? ` ${earlyWord(x)}` : ""}</td>${n(amt(x.before))}${n(amt(x.after))}${n(signedAmt(x.diff))}</tr>`))));
  return parts.join("");
}

function receivables(m: ReportModel): string {
  const od = m.overdue;
  const a = sub(0, `입금 예정일이 지난 매출채권 ${cnt(od.length)}건`, g(["거래처", "입금 예정일", "지난 날|n", "근거", "금액|n"], od.map((r) =>
    `<tr><td class="cl">${clT(ref(`ar-${r.id}`, esc(r.client)), r.client)}<span class="sub">${esc(r.key ?? r.id)}</span></td><td class="nowrap">${dot(r.dueDate)}</td>${n(`${cnt(r.daysLate)}일`)}<td>${evCheck(m.evidence[`ar-${r.id}`], r.amount)}${evList(m, `ar-${r.id}`)}</td>${n(fig(`ar-${r.id}`, r.amount) + edMark(m, "ar", r.key, "amount", "drop"))}</tr>`),
    `<tr><th colspan="4">합계 ${cnt(od.length)}건</th>${n(fig("ar", sumOf(od)))}</tr>`) +
    remark("입금 예정일: 자금계획 입금 예정일, 없으면 그 거래처가 지금까지 입금해 온 평균 날수로 어림한 날. 근거 전표는 매출(외상) 전표, 일부 받은 것은 받은 만큼 뺀 줄."));
  const inv = m.monthSales.invoicesDue;
  const b = sub(1, `계산서 아직 안 낸 것 ${cnt(inv.length)}건`, g(["프로젝트", "계산서 낼 날", "금액(견적)|n"], inv.map((v) =>
    `<tr><td class="cl">${clT(ref(`inv-${v.id}`, esc(v.client)), v.client)}</td><td class="nowrap">${dot(v.date)}${edMark(m, "inv", v.id, "date")}</td>${n((v.amount == null ? "견적 없음" : fig(`inv-${v.id}`, v.amount)) + edMark(m, "inv", v.id, "amount", "drop"))}</tr>`),
    inv.length ? `<tr><th colspan="2">합계 ${cnt(inv.length)}건</th>${n(fig("inv", inv.reduce((s, v) => s + (v.amount ?? 0), 0)))}</tr>` : "") +
    remark("행사가 끝났는데 인트라넷에 계산서 발행이 없는 프로젝트(프로젝트 코드). 금액은 인트라넷 견적금액."));
  return a + b;
}

/** 매출 근거: 거래처별(분개장 매출 계정). 합 = 대표 보고 매출. */
function salesBasis(m: ReportModel, idx: number): string {
  const rows = m.trades.sales.filter((t) => t.month);
  const total = rows.reduce((s, t) => s + t.month, 0);
  const s = m.monthSales;
  return sub(idx, `${month(s.month)} 매출 거래처별${s.complete ? "" : "(마감 전)"}`, g(["거래처", "매출|n"], rows.map((t) => `<tr><td class="cl">${clT(esc(t.client), t.client)}<span class="sub">${esc(t.id)}</span></td>${n(amt(t.month))}</tr>`),
    `<tr><th>합계 ${cnt(rows.length)}곳</th>${n(fig("sales", total))}</tr>`) +
    remark("분개장 매출 계정을 거래처코드로 묶음(15곳 밖은 한 줄)."));
}

// ───────── 월간 ─────────

function monthInOut(m: ReportModel): string {
  const lm = m.lastMonth;
  const inS = sumOf(lm.inItems), outS = sumOf(lm.outItems), dep = lm.deposit ?? 0;
  const end = m.yearMonths.find((f) => f.month === lm.month)?.end ?? m.fourWeeks.opening;
  const start = end - inS + outS + dep;
  const items = (xs: typeof lm.inItems, pre: "in" | "out") => xs.map((x) =>
    `<tr><td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td>${evCheck(m.evidence[`${pre}-${x.id}`], x.amount)}${evList(m, `${pre}-${x.id}`)}</td>${n(fig(`${pre}-${x.id}`, x.amount))}</tr>`);
  return sub(0, `${month(lm.month)} 자금 수지${lm.complete ? "" : "(마감 전)"}`, g(["월초 잔액|n", "입금|n", "출금|n", "정기예금 예치(−해지)|n", "월말 잔액|n"],
      [`<tr>${n(amt(start))}${n(fig("inout", inS))}${n(fig("inout", outS))}${n(amt(dep))}${n(fig(`flow-${lm.month}`, end))}</tr>`]) +
      remark("월말 잔액: 분개장 현금·예금 계정 잔액. 월초 잔액 = 월말 − 입금 + 출금 + 정기예금 예치액. 계좌 간 이체는 뺌.")) +
    sub(1, `입금 ${cnt(lm.inItems.length)}줄`, g(["거래처(상대 계정)", "근거", "금액|n"], items(lm.inItems, "in"), `<tr><th colspan="2">합계</th>${n(amt(inS))}</tr>`)) +
    sub(2, `출금 ${cnt(lm.outItems.length)}줄`, g(["거래처(상대 계정)", "근거", "금액|n"], items(lm.outItems, "out"), `<tr><th colspan="2">합계</th>${n(amt(outS))}</tr>`));
}

const src = (l: ForecastLine) => `${l.source}${l.source === "자금계획" ? ` ${l.key.replace(/^t:/, "거래처 ").replace(/^item:/, "항목 ")}` : ""}`;

/** 앞으로 달마다: 6개월 전망 입출금 건별을 오늘 잔액부터 더해 월말 잔액을 다시 낸다. */
function monthsBasis(m: ReportModel, ms: MonthFlow[], title: string, idx: number, lowRef: boolean): string {
  if (!ms.length) return sub(idx, title, `<p class="plain">자금계획 없음.</p>`);
  const fl = m.forecastLines;
  const y = m.asOf.slice(0, 4);
  if (!fl) return sub(idx, title, `<p class="plain warn">건별 자료가 없어 근거를 다시 낼 수 없음.</p>`);
  const rows: CashRow[] = fl.map((l) => ({ date: l.date, kind: l.kind, label: l.label, src: src(l), amount: l.amount }));
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정에 넣는다(사용자 2026-12-04, 대표 보고와 같게).
  for (const e of m.expectedAll ?? []) if (!isRough(e)) rows.push({ date: e.date, kind: e.kind, label: e.label, src: e.cat ?? "예상", amount: e.amount });
  // 6개월 전체를 처음부터 돌려야 뒤 달 잔액이 맞는다. 보일 달만 고른다.
  const all = m.sixMonths.map((f) => ({ from: `${f.month}-01`, to: monthLast(f.month) }));
  const first = isoAddDays(m.asOf, 1);
  if (all[0]) all[0].from = first;
  const r = runCash(m.fourWeeks.opening, rows, all);
  const want = new Set(ms.map((f) => f.month));
  const shown = r.spans.filter((s) => want.has(s.to.slice(0, 7)));
  const tbl = shown.map((s) => cashTable(s, `${month(s.to.slice(0, 7), y)}`, `flow-${s.to.slice(0, 7)}`)).join("");
  // 대표 보고와 같은 달 합인지(같은 원자료) 확인
  const gap = shown.filter((s) => { const f = m.sixMonths.find((x) => x.month === s.to.slice(0, 7)); return !f || Math.abs(f.in - s.in) > 0.5 || Math.abs(f.out - s.out) > 0.5; });
  // 가장 적은 달(대표 보고 규칙: 확정 월말 잔액, 사용자 2026-12-04)
  let low = "";
  if (lowRef) {
    const ends = shown.map((s) => ({ month: s.to.slice(0, 7), end: s.end }));
    const lowM = ends.reduce((a, f) => (f.end < a.end ? f : a));
    // 보일 달보다 앞 달(예: 내년 달만 볼 때 올해 12월)에 쌓인 예상도 이어 받는다(대표 보고와 같게).
    const ex = withExpected(ms.map((f) => ({ month: f.month, end: ends.find((e) => e.month === f.month)?.end ?? f.end, expIn: f.expIn, expOut: f.expOut })), expectedCarry(m.sixMonths, ms[0]?.month));
    const hasExp = ex.some((f) => f.endExp !== f.end);
    const lowE = hasExp ? ex.reduce((a, f) => (f.endExp < a.endExp ? f : a)) : null;
    low = remark(`가장 적은 달: ${month(lowM.month, y)} 말 ${wonT(lowM.end)}${lowE ? `, 예상 입출금까지 넣으면 ${month(lowE.month, y)} 말 ${wonT(lowE.endExp)}` : ""} → 대표 보고 금액 ${figT(`flow-${lowM.month}`, lowM.end)}.`);
  }
  const expRows = ms.filter((f) => f.expIn || f.expOut).map((f) => `<tr><td>${month(f.month, y)}</td>${n(amt(f.expIn))}${n(amt(f.expOut))}</tr>`);
  return sub(idx, title, tbl + low +
    (expRows.length ? g(["달", "예상 입금|n", "예상 출금|n"], expRows) + remark("예상: 어림잡은 프로젝트 남은 예산·미수 입금. 잔액에는 넣지 않음.") : "") +
    remark(`출발: 오늘(${dot(m.asOf)}) 잔액 ${wonT(m.fourWeeks.opening)}. 자금계획 줄 + 자금계획에 없는 대출 만기·세금.` +
      (gap.length ? `<br><span class="warn">대표 보고 달별 합과 다른 달: ${gap.map((s) => month(s.to.slice(0, 7), y)).join(", ")}.</span>` : "")));
}

/** 회사 손익 근거: 매출 거래처 합 − 비용 계정과목 합 = 이익. */
function profitBasis(m: ReportModel, idx: number, withMonth: boolean): string {
  const p = m.profit;
  const revM = m.trades.sales.reduce((s, t) => s + t.month, 0), revY = m.trades.sales.reduce((s, t) => s + t.ytd, 0);
  const costM = m.costAccounts.reduce((s, a) => s + a.month, 0), costY = m.costAccounts.reduce((s, a) => s + a.ytd, 0);
  const cols = ["계정과목", ...(withMonth ? [`${esc(p.month.label)}|n`] : []), `${esc(p.ytd.label)}|n`];
  const cell = (mo: Won, yt: Won) => (withMonth ? n(amt(mo)) : "") + n(amt(yt));
  const acc = m.costAccounts.map((a) => `<tr><td>${esc(a.name)}<span class="sub">${esc(a.code)}</span></td>${cell(a.month, a.ytd)}</tr>`);
  const depNote = `감가상각비: 장부 ${wonT(p.ytd.depreciation)}(올해), 이달 ${wonT(p.month.depreciation)} — 위 비용 계정에 들어 있음.`;
  return sub(idx, "회사 손익(매출 − 비용 = 이익)", g(cols, [
    `<tr class="subtotal"><td>매출(거래처 합)</td>${cell(revM, revY)}</tr>`, ...acc,
    `<tr class="subtotal"><td>비용 합계(원가 + 판관비)</td>${cell(costM, costY)}</tr>`],
    `<tr><th>이익</th>${withMonth ? n(fig("profit-month", revM - costM)) : ""}${n(fig("profit-ytd", revY - costY))}</tr>`) +
    remark(`매출은 분개장 매출 계정(거래처코드별), 비용은 원가(451~799)·판관비(801~900) 계정. 영업외 손익은 넣지 않음. ${depNote}` +
      (Math.abs(revY - p.ytd.revenue) > 0.5 || Math.abs(costY - (p.ytd.cost + p.ytd.depreciation)) > 0.5 ? `<br><span class="warn">대표 보고 손익(매출 ${amt(p.ytd.revenue)}, 비용 ${amt(p.ytd.cost + p.ytd.depreciation)})과 다름.</span>` : "")));
}

/** 팀(부서 코드)별 매출·원가·판관비·이익. 팀 실적·팀 이익 근거. */
function teamBasis(m: ReportModel, idx: number, withMonth: boolean, only?: string): string {
  const d = (m.deptPL ?? []).filter((x) => !only || x.id === only);
  const tid = new Set(m.teams.map((t) => t.id));
  const profitTeams = new Set(m.teams.filter((t) => t.profitYtd != null).map((t) => t.id));
  const rows = d.map((x) => {
    const pY = x.ytd.revenue - x.ytd.cost - x.ytd.sga, pM = x.month.revenue - x.month.cost - x.month.sga;
    const isT = tid.has(x.id);
    const revM = isT ? fig(`team-${x.id}`, x.month.revenue) : amt(x.month.revenue), revY = isT ? fig(`team-${x.id}`, x.ytd.revenue) : amt(x.ytd.revenue);
    // 팀 총이익(월간 대표 보고 팀 표) = 매출 − 원가 − 프로젝트 코드가 붙은 판관비
    const spY = x.ytd.sgaProject ?? 0, gY = teamGross(x.ytd);
    return `<tr><td>${esc(x.name)}<span class="sub">부서 ${esc(x.id)}</span></td>${withMonth ? n(revM) : ""}${n(revY)}${n(amt(x.ytd.cost))}${n(amt(spY))}${n(profitTeams.has(x.id) ? fig("o-dept-gp", gY) : amt(gY))}${n(amt(x.ytd.sga - spY))}${n(only || profitTeams.has(x.id) ? fig("o-dept", pY) : amt(pY))}${withMonth ? n(only ? fig("o-dept", pM) : amt(pM)) : ""}</tr>`;
  });
  const unk = only ? null : m.teams.find((t) => t.id === "unknown");
  if (unk) rows.push(`<tr><td>팀 모름<span class="sub">부서 코드 없는 매출</span></td>${withMonth ? n(fig("team-unknown", unk.actualMonth)) : ""}${n(fig("team-unknown", unk.actualYtd))}${n("")}${n("")}${n("")}${n("")}${n("")}${withMonth ? n("") : ""}</tr>`);
  const cols = ["부서", ...(withMonth ? [`${month(m.monthSales.month)} 매출|n`] : []), "올해 매출|n", "올해 원가|n", "프로젝트 판관비|n", "팀 총이익|n", "그 밖 판관비|n", "올해 이익|n", ...(withMonth ? [`${month(m.monthSales.month)} 이익|n`] : [])];
  const tg = m.teams.filter((t) => t.targetYear && (!only || t.id === only));
  return sub(idx, "팀(분개장 부서 코드)별 손익", g(cols, rows) +
    remark("팀 = 분개장 부서 코드. 프로젝트 판관비 = 판관비 중 프로젝트 코드가 붙은 줄. 팀 총이익 = 매출 − 원가 − 프로젝트 판관비(대표 월간 보고 팀 표). 그 밖 판관비(급여 포함)까지 빼면 올해 이익. 매출 없는 부서(경영관리 등) 비용은 팀에 나누지 않음." +
      (tg.length ? ` 연 목표(본인이 넣은 한 해 목표): ${tg.map((t) => `${esc(t.name)} ${wonT(t.targetYear)}`).join(", ")}.` : "")));
}

// ───────── 연간 ─────────

function yearPL(m: ReportModel): string {
  const p = m.profit;
  // 달별 비용(plMonths.cost)은 원가 + 판관비로 감가상각비가 이미 들어 있다(장부 값 그대로). 이익에서 따로 다시 빼지 않는다.
  const rows = m.plMonths.map((x) => `<tr><td>${month(x.month)}</td>${n(amt(x.revenue))}${n(amt(x.cost))}${n(amt(x.revenue - x.cost))}</tr>`);
  const rev = m.plMonths.reduce((s, x) => s + x.revenue, 0), cost = m.plMonths.reduce((s, x) => s + x.cost, 0);
  return sub(0, "월별 손익", g(["달", "매출|n", "비용(원가 + 판관비)|n", "이익|n"], rows,
    `<tr><th>합계</th>${n(amt(rev))}${n(amt(cost))}${n(fig("profit-ytd", rev - cost))}</tr><tr><th>그중 감가상각비(올해)</th>${n("")}${n(amt(p.ytd.depreciation))}${n("")}</tr>`) +
    remark("분개장 달별 매출·원가·판관비(감가상각비 포함). 이익 = 매출 합 − 비용 합."));
}

function yearPast(m: ReportModel): string {
  const y = m.asOf.slice(0, 4);
  const rows = m.yearMonths.map((f) => `<tr><td>${month(f.month, y)}${f.complete ? "" : "*"}</td>${n(amt(f.in))}${n(amt(f.out))}${n(amt(f.deposit ?? 0))}${n(m.sixMonths.some((s) => s.month === f.month) ? amt(f.end) : fig(`flow-${f.month}`, f.end))}</tr>`);
  return sub(0, `${y}년 지난 달(장부)`, g(["달", "입금|n", "출금|n", "정기예금 예치|n", "월말 잔액|n"], rows) +
    remark("분개장 현금·예금 계정. 월말 잔액 = 오늘 잔액에서 그 뒤 움직임을 거꾸로 뺀 값. * 마감 전."));
}

function projectsAll(m: ReportModel, ps: Project[], idx: number, title: string): string {
  const rows = ps.map((p) => {
    const r = projectRates(p);
    return `<tr><td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edMark(m, "proj", p.id, "name", "teamId")}<span class="sub">${esc(p.id)} · ${esc(teamName(m, p.teamId) || "팀 모름")} · ${esc(p.client)}</span>${evList(m, `proj-${p.id}`)}</td>${n(fig(`proj-${p.id}`, p.planRevenue) + edMark(m, "proj", p.id, "planRevenue"))}${n(amt(p.planCost) + edMark(m, "proj", p.id, "planCost"))}${n(amt(p.actualRevenue + (p.prior?.revenue ?? 0)))}${n(amt(p.actualCost + (p.prior?.cost ?? 0)))}${n(amt(p.requested))}${n(pct(r.ledger))}<td>${p.done ? "끝남" : "진행"}${edMark(m, "proj", p.id, "done")}</td></tr>`;
  });
  return sub(idx, title, g(["프로젝트", "계약 금액|n", "실행가|n", "매출(장부)|n", "원가(장부)|n", "요청|n", "수익률(장부)|n", "상태"], rows,
    `<tr><th>합계 ${cnt(ps.length)}개</th>${n(amt(ps.reduce((s, p) => s + p.planRevenue, 0)))}${n(amt(ps.reduce((s, p) => s + p.planCost, 0)))}${n(amt(ps.reduce((s, p) => s + p.actualRevenue + (p.prior?.revenue ?? 0), 0)))}${n(amt(ps.reduce((s, p) => s + p.actualCost + (p.prior?.cost ?? 0), 0)))}${n(amt(ps.reduce((s, p) => s + p.requested, 0)))}<td colspan="2"></td></tr>`) +
    remark("계약 금액·실행가: 인트라넷 프로젝트(코드). 매출·원가: 분개장 프로젝트 코드 줄(해 넘긴 것은 작년 몫 포함). 요청: 장부에 아직 없는 지급 요청. 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출, 장부 매출이 아직 없으면 –."));
}

/** 프로젝트 이익 차이(인트라넷 ↔ 장부) 원인별(예전 CEO_REPORT 경영관리 칸: 번호·프로젝트·승인 단계·인트라넷 이익·장부 이익·차이(장부−인트라넷), 밑줄 까닭).
 *  장부가 기준이고 인트라넷 이익은 대어 보는 값만. 원인별 금액 합 = 수익 금액 차이(줄을 더해 다시 냄).
 *  only: 이 프로젝트 id 만(팀장 보고 근거). 대표 보고에는 없는 숫자라 대조(fig)에 넣지 않는다. */
function profitGapBasis(m: ReportModel, idx: number, only?: Set<string>): string {
  const gp = m.profitGap;
  if (!gp) return "";
  const rows = gp.rows.filter((r) => !only || only.has(r.id)), diffRows = rows.filter((r) => r.diff);
  const causes = new Map<string, { name: string; stays: string; todo: string; n: number; amount: number }>();
  for (const c of gp.summary) causes.set(c.key, { ...c, n: 0, amount: 0 });
  for (const r of diffRows) for (const p of r.parts) { const c = causes.get(p.key); if (c) { c.n++; c.amount += p.amount; } }
  const sum1 = [...causes.values()].filter((c) => c.n);
  const sI = rows.reduce((a, r) => a + r.iProfit, 0), sB = rows.reduce((a, r) => a + r.bProfit, 0);
  const t1 = g(["원인", "프로젝트|n", "수익 금액 차이|n", "장부 정리 뒤"], sum1.map((c) => `<tr><td>${esc(c.name)}<span class="sub">${esc(c.todo)}</span></td>${n(String(c.n))}${n(signedAmt(c.amount))}<td>${esc(c.stays)}</td></tr>`),
    `<tr><th>합계 = 장부 이익 − 인트라넷 이익</th>${n(String(diffRows.length))}${n(signedAmt(sum1.reduce((a, c) => a + c.amount, 0)))}<td></td></tr>`);
  const t2 = g(["번호", "프로젝트", "승인 단계", "인트라넷 이익|n", "장부 이익|n", "수익 금액 차이(장부−인트라넷)|n"], diffRows.map((r) =>
    `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}<span class="sub">견적 ${amt(r.quote)} − 실행가 ${amt(r.budget)} / 장부 매출 ${amt(r.revenue)} − 원가 ${amt(r.cost)}</span><span class="sub">까닭: ${esc(r.parts.map((p) => `${p.name} ${signedAmt(p.amount)}`).join(" · "))}</span>${r.note ? `<span class="sub">${esc(r.note)}</span>` : ""}</td><td>${esc(r.approval)}</td>${n(amt(r.iProfit))}${n(amt(r.bProfit))}${n(signedAmt(r.diff))}</tr>`),
    `<tr><th colspan="3">합계 ${cnt(diffRows.length)}개</th>${n(amt(diffRows.reduce((a, r) => a + r.iProfit, 0)))}${n(amt(diffRows.reduce((a, r) => a + r.bProfit, 0)))}${n(signedAmt(diffRows.reduce((a, r) => a + r.diff, 0)))}</tr>`);
  return sub(idx, "인트라넷 이익과 장부 이익의 수익 금액 차이(원인별)", t1 +
    remark(`인트라넷 이익 = 견적금액(없으면 사전견적) − 실행가, 장부 이익 = 프로젝트 코드가 붙은 장부 매출 − 장부 원가(작년 몫 포함), 수익 금액 차이 = 장부 이익 − 인트라넷 이익. 견준 프로젝트 ${cnt(rows.length)}개: 인트라넷 이익 ${wonT(sI)}, 장부 이익 ${wonT(sB)}.${!only && gp.excluded.n ? ` 관리팀 승인까지 끝난 ${cnt(gp.excluded.n)}개는 정산이 끝나 뺌.` : ""} 기준은 장부이고 인트라넷 이익은 대어 보는 값만. 원인별 금액을 더하면 차이와 같음(한 프로젝트에 원인이 여럿이면 금액을 나눔). 지급요청은 같은 프로젝트 코드·금액의 원가 전표가 없는 것만 ÷1.1로 넣음.` +
      (!only && (gp.unassigned.cost || gp.unassigned.revenue) ? ` 프로젝트 코드가 없는 장부 원가 ${wonT(gp.unassigned.cost)}·매출 ${wonT(gp.unassigned.revenue)}은 프로젝트에 나누지 않음.` : "") +
      (!only && gp.uncompared.length ? ` 견적 없음·인트라넷에 없음·행사 시작 전·장부에 전표 없음으로 견주지 않은 프로젝트 ${cnt(gp.uncompared.length)}개.` : "")) +
    (diffRows.length ? t2 + remark("차이 큰 순. 까닭 줄의 금액을 인트라넷 이익에 더하면 장부 이익.") : ""));
}

// ───────── 붙임 ─────────

function editsAnnex(m: ReportModel, st: EditStatus[]): string {
  if (!st.length) return `<p class="plain">대표 보고에서 고친 것 없음.</p>`;
  const show = (x: EditStatus, v: unknown) => {
    const t = FIELDS[x.edit.kind].fields.find((f) => f.field === x.edit.field)?.type;
    if (v === null || v === "") return "없음";
    if (t === "bool") return v ? "예" : "아니오";
    if (t === "won" && typeof v === "number") return amt(v);
    if (t === "project") return esc(m.projects.find((p) => p.id === v)?.name ?? String(v));
    if (t === "team") return esc(m.teams.find((p) => p.id === v)?.name ?? String(v));
    return esc(String(v));
  };
  return g(["줄", "칸", "원래 값|n", "고친 값|n", "상태"], st.map((x) => `<tr><td>${FIELDS[x.edit.kind].title}<span class="sub">${esc(x.label || x.edit.key)} · ${esc(String(x.edit.key ?? ""))}</span></td><td>${FIELDS[x.edit.kind].fields.find((f) => f.field === x.edit.field)?.label ?? esc(x.edit.field)}</td>${n(show(x, x.edit.orig))}${n(show(x, x.edit.value))}<td>${x.state}</td></tr>`)) +
    remark("원자료(위하고·인트라넷)는 그대로 두고 대표 보고에만 쓴 값. 위 근거 표의 (고침) 줄.");
}

function reconAnnex(rec: Recon[]): string {
  const bad = rec.filter((r) => !r.ok);
  return g(["항목", "대표 보고|n", "경영관리 보고|n", "결과"], [...bad, ...rec.filter((r) => r.ok)].map((r) =>
    `<tr${r.ok ? "" : ` class="strong"`}><td>${esc(r.label)}<span class="sub">${esc(r.ref)}</span></td>${n(amt(r.ceo))}${n(r.mgmt == null ? "근거 없음" : amt(r.mgmt))}<td>${r.ok ? "일치" : "<b>어긋남</b>"}</td></tr>`)) +
    remark("대표 보고에서 누를 수 있는 숫자를 모두 원 단위로 대조. 경영관리 보고 숫자는 위 건별 줄을 더해 다시 낸 값.");
}

function missingAnnex(m: ReportModel, missing: string[]): string {
  return (missing.length ? `<ol class="mg-list">${missing.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : `<p class="plain">빠진 것 없음.</p>`) +
    remark(`기준일(장부 마지막 날) ${dot(m.asOf)}. 계산은 위하고 분개장·시산표·자금계획·인트라넷 프로젝트·지급요청을 그대로 씀.`);
}

// ───────── 문서 ─────────

export interface MgmtCtx { ceo: Figure[]; edits: EditStatus[]; missing: string[]; teamId?: string }
export interface MgmtDoc { html: string; rec: Recon[] }

/** 대표 보고 질문 한 줄 = 항목: 대표 보고 금액 | 근거 합계 | 일치. */
const KEYS: Record<MgmtScreen, [string, string][]> = {
  week: [["pay", "1. 금요일 출금"], ["fw-low", "2. 4주 중 가장 적은 잔액"], ["ar", "3. 연체 매출채권"], ["inv", "3. 계산서 미발행"], ["sales", "4. 이번 달 매출"]],
  month: [["inout", "1. 지난달 입금·출금"], ["profit-month", "2. 이달 이익"], ["profit-ytd", "2. 누계 이익"], ["sales", "2. 이달 매출"], ["ar", "3. 입금 예정일이 지난 매출채권"]],
  year: [["profit-ytd", "1. 올해 이익"]],
  team: [],
};

function gist(screen: MgmtScreen, rec: Recon[], m: ReportModel): string {
  const bad = rec.filter((r) => !r.ok);
  const head = rec.length
    ? bad.length ? `<p class="gist-line mg-bad"><b>대표 보고 숫자 ${cnt(rec.length)}개 중 ${cnt(bad.length)}개가 근거와 어긋남.</b> 붙임 1에서 확인. 고치기 전에는 인쇄하지 않음.</p>`
      : `<p class="gist-line">대표 보고 숫자 ${cnt(rec.length)}개를 모두 아래 근거 합계와 원 단위로 대조했고 <b>모두 일치</b>합니다.</p>`
    : `<p class="gist-line">대조할 대표 보고 숫자가 없음.</p>`;
  const rows = KEYS[screen].flatMap(([k, label]) => rec.filter((r) => r.ref === k).map((r) => `<tr${r.ok ? "" : ` class="strong"`}><td>${k === "inout" ? `1. 지난달 ${Math.abs(r.ceo - m.lastMonth.inTotal) < 0.5 ? "입금" : "출금"}` : label}</td>${n(amt(r.ceo))}${n(r.mgmt == null ? "근거 없음" : amt(r.mgmt))}<td>${r.ok ? "일치" : "<b>어긋남</b>"}</td></tr>`));
  return head + (rows.length ? g(["대표 보고 항목", "대표 보고|n", "근거 합계|n", "대조"], rows) : "");
}

function finish(screen: MgmtScreen, m: ReportModel, ctx: MgmtCtx, o: { kind: string; title: string; period: string; body: () => string }): MgmtDoc {
  const { out: body, figs } = collectFigures(o.body);
  const rec = reconcile(ctx.ceo, figs);
  const html = paper({ m, cls: "mgdoc", kind: o.kind, title: o.title, to: "대표이사", approve: ["담당", "대표이사"], period: o.period, unit: "원",
    gist: gist(screen, rec, m), body, pending: false,
    attach: [{ title: "대표 보고 숫자 대조표", body: reconAnnex(rec) }, { title: "대표 보고에서 고친 것", body: editsAnnex(m, ctx.edits) }, { title: "계산에 빠진 것", body: missingAnnex(m, ctx.missing) }] });
  return { html, rec };
}

export function renderMgmtWeek(m: ReportModel, st: ViewState, ctx: MgmtCtx): MgmtDoc {
  const end = m.fourWeeks.weeks.at(-1)?.to ?? m.fourWeeks.payDate;
  return finish("week", m, ctx, { kind: "경영-주간", title: `${m.fourWeeks.weeks[0] ? `${weekLabel(m.fourWeeks.weeks[0].from)} ` : ""}주간 경영관리 보고(대표 보고 근거)`, period: `${dot(m.fourWeeks.weeks[0]?.from ?? m.asOf)} ~ ${dot(end)} (4주)`,
    body: () => item(1, `${day(m.fourWeeks.payDate)} 출금`, weekPay(m, st)) + item(2, "향후 4주 자금", weekCash(m, st)) + item(3, "매출채권", receivables(m)) + item(4, "이번 달 매출", salesBasis(m, 0)) });
}

export function renderMgmtMonth(m: ReportModel, ctx: MgmtCtx): MgmtDoc {
  const lm = m.lastMonth, y = lm.month.slice(0, 4);   // 보고 달의 해(1월에 여는 12월 보고, 코덱스 검토 보고 M03)
  return finish("month", m, ctx, { kind: "경영-월간", title: `${y}년 ${month(lm.month)} 경영관리 보고(대표 보고 근거)`, period: `${dot(`${lm.month}-01`)} ~ ${dot(monthLast(lm.month) < m.asOf ? monthLast(lm.month) : m.asOf)}`,
    body: () => item(1, "자금", monthInOut(m) + (m.past ? sub(3, "앞으로 3개월(자금계획 건별)", `<p class="plain">${PAST_NOTE}</p>`) : monthsBasis(m, planWindow(m), "앞으로 3개월(자금계획 건별)", 3, true))) +
      item(2, "이익", profitBasis(m, 0, true) + salesBasis(m, 1) + teamBasis(m, 2, true)) +
      item(3, "매출채권", receivables(m)) });
}

export function renderMgmtYear(m: ReportModel, ctx: MgmtCtx): MgmtDoc {
  const y = m.asOf.slice(0, 4);
  const rest = m.sixMonths.filter((f) => f.month.startsWith(y));
  return finish("year", m, ctx, { kind: "경영-연간", title: `${y}년 연간 경영관리 보고(대표 보고 근거)`, period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    body: () => item(1, "실적", yearPL(m) + profitBasis(m, 1, true) + teamBasis(m, 2, false)) +
      item(2, "자금", yearPast(m) + (rest.length ? monthsBasis(m, rest, `${y}년 남은 달(자금계획 건별)`, 1, false) : "") + monthsBasis(m, m.nextYear, "내년(자금계획 건별)", 2, true)) +
      item(3, "프로젝트 이익", projectsAll(m, shownProjects(m.projects), 0, `프로젝트 전체 ${cnt(shownProjects(m.projects).length)}개`) + profitGapBasis(m, 1)) +
      item(4, "매출채권(대표 보고 2항 다.)", receivables(m)) });
}

export function renderMgmtTeam(m: ReportModel, teamId: string, ctx: MgmtCtx): MgmtDoc {
  const t = teamOf(m, teamId);
  if (!t) return { html: teamMissing(m, teamId), rec: [] };
  const ps = shownProjects(m.projects).filter((p) => p.teamId === t.id);
  const doc = finish("team", m, ctx, { kind: `경영-팀`, title: `${t.name} ${month(m.monthSales.month)} 경영관리 보고(팀장 보고 근거)`, period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(m.asOf)}`,
    body: () => item(1, "팀 실적", t.id === "unknown" ? g(["구분", "매출|n"], [`<tr><td>${month(m.monthSales.month)}</td>${n(fig(`team-${t.id}`, t.actualMonth))}</tr>`, `<tr><td>올해 누계</td>${n(fig(`team-${t.id}`, t.actualYtd))}</tr>`]) : teamBasis(m, 0, true, t.id)) +
      item(2, "프로젝트", projectsAll(m, ps, 0, `${t.name} 프로젝트 ${cnt(ps.length)}개`) + profitGapBasis(m, 1, new Set(ps.map((p) => p.id)))) });
  return doc;
}


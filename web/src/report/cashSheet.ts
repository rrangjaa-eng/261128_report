// 자금 화면(사용자 승인 2026-12-25 「메뉴마다 표 한 장」): 대표 주간 보고에 들어가는 4주 자금을 표 한 장으로.
// 칸 = 주 넷 · 4주 합 · 지난 보고 · 확인할 것과 달라진 까닭. 줄을 누르면 그 줄의 내역·입력 칸이 바로 아래 펼쳐진다(하나를 열면 다른 것은 닫힘).
// 새 셈·새 판단 없음: 주 합과 잔액은 projection, 건별은 weekRows, 확인할 것과 지난 값은 weekCheck(현황 확인표) 그대로.
import type { MonthFlow, ReportModel, Won } from "./model";
import { day, esc, md, month } from "./format";
import { addMonthsIso, isRough, planWindow, spareCash, sum, withExpected } from "./derive";
import { CAT_HOW, expectedByCat, fourWeekChart, fridayTransfers, inCell, monthCell, pend, projection, requestCell, table, unreadNote, type ViewState } from "./docs";
import { weekProof, weekRows, type WeekRow } from "./proofs";
import { changeWhy, moved, needCount, sayOf, weekCheck, type CheckRow } from "./readiness";
import { evBtn, row } from "./ownRow";
import { caret, day as cellDay, lowerTable, pair, sheetBox, sub } from "./sheet";
import { rid } from "./fromCalcUtil";
import { amt, cnt, signedAmt, wonT } from "../calc/money";
import { howBox, howTable, say, howRows, type How, sayHtml, askWhy } from "../calc/how";

type Cell = Won | null;
export interface CashRow {
  id: string; label: string; note?: string;
  /** 합계 줄(들어올·나갈)에 딸린 줄이면 그 합계 줄의 id */
  under?: "in" | "out";
  /** 주 넷. null = 모름 */
  cells: Cell[]; total: Cell; was: Cell;
  need: string[]; held?: CheckRow["held"]; why: string[];
  /** 누르면 펼칠 내역(panels 의 이름) */
  open?: string;
}

/** 합계 줄에 딸려 따로 보이는 줄 수. 넘으면 나머지는 「그 밖」 한 줄. */
const SHOW = { in: 4, out: 5 };
const REST_OUT = "그 밖의 거래처 출금";

interface Group { label: string; keys: Set<string>; cells: Won[]; total: Won; pay: boolean }
/** 한쪽(들어올·나갈)의 확정 줄을 거래처·자금항목·예상 종류로 묶는다. 나가는 거래처는 한 묶음. 합은 projection 의 주 합과 같다(시험). */
function groups(byWeek: WeekRow[][], sign: "+" | "−"): Group[] {
  const by = new Map<string, Group>();
  byWeek.forEach((rows, i) => {
    for (const r of rows) {
      if (r.rough || r.sign !== sign) continue;
      const trade = sign === "−" && r.key.startsWith("t:"), g = trade ? "trades" : r.key;
      const label = trade ? REST_OUT : r.key.startsWith("cat:") ? r.key.slice(4) : r.label;
      const x = by.get(g) ?? { label, keys: new Set<string>(), cells: byWeek.map(() => 0), total: 0, pay: !!r.pay };
      x.keys.add(r.key); x.cells[i]! += r.amount; x.total += r.amount; by.set(g, x);
    }
  });
  return [...by.values()].sort((a, b) => b.total - a.total);
}
/** 큰 n 줄만 두고 나머지를 한 줄로. 나머지가 하나뿐이면 묶지 않는다. */
function fold(gs: Group[], n: number, unit: string): Group[] {
  if (gs.length <= n + 1) return gs;
  const rest = gs.slice(n);
  return [...gs.slice(0, n), { label: `그 밖 ${cnt(rest.length)}${unit}`, keys: new Set(rest.flatMap((g) => [...g.keys])), pay: false,
    cells: rest[0]!.cells.map((_, i) => rest.reduce((a, g) => a + g.cells[i]!, 0)), total: rest.reduce((a, g) => a + g.total, 0) }];
}

/** 4주 표의 줄. 화면과 시험이 함께 쓴다. */
export function cashRows(m: ReportModel, st: ViewState): CashRow[] {
  const pj = projection(m, st), c = weekCheck(m, st), of = (id: string) => c.rows.find((r) => r.id === id)!;
  const known = !m.fourWeeks.noBalance, bal = (x: Won): Cell => (known ? x : null);
  const byWeek = pj.weeks.map((w) => weekRows(m, st, w));
  const changes = m.planChanges ?? [];

  /** 딸린 줄들과, 어느 줄에도 없는 바뀐 일정(합계 줄에 적는다). */
  const side = (id: "in" | "out", sign: "+" | "−") => {
    const all = groups(byWeek, sign), pay = all.filter((g) => g.pay), gs = fold(all.filter((g) => !g.pay), SHOW[id], id === "in" ? "곳" : "가지");
    const mine = changes.filter((x) => x.kind === (id === "in" ? "들어옴" : "나감")), told = new Set<string>();
    const kids = gs.map((g, i): CashRow => {
      const hit = mine.filter((x) => g.keys.has(x.key)); hit.forEach((x) => told.add(x.key));
      const one = hit.length === 1 && g.keys.size === 1 && hit[0]!.after === g.total ? hit[0]! : null;   // 그 줄이 바로 그 일정일 때만 지난 값을 견준다
      return { id: `${id}-${i}`, label: g.label, under: id, cells: g.cells, total: g.total, was: one ? one.before : null, need: [], why: changeWhy(hit) };
    });
    const p = of("pay");
    const payRow: CashRow[] = id === "out" ? [{ id: "pay", label: p.label, note: p.note, under: "out", cells: pay[0]?.cells ?? pj.weeks.map(() => 0), total: p.now, was: p.was, need: p.need, held: p.held, why: p.why, open: "pay" }] : [];
    return { kids: [...payRow, ...kids], rest: mine.filter((x) => !told.has(x.key)) };
  };
  const top = (id: "in" | "out", label: string, r: CheckRow, rest: ReturnType<typeof side>["rest"]): CashRow => ({
    id, label, cells: pj.weeks.map((w) => w[id]), total: r.now, was: r.was, need: r.need, held: r.held, open: id,
    why: r.held ? [] : rest.length ? changeWhy(rest) : moved(r.now, r.was, "지난 보고"),
  });
  const cash = of("cash"), low = of("low"), inn = side("in", "+"), out = side("out", "−"), last = pj.weeks[pj.weeks.length - 1];
  const rough = pj.weeks.some((w) => w.endExp !== w.end);
  return [
    { id: "open", label: "시작 잔액", cells: [bal(m.fourWeeks.opening), ...pj.weeks.slice(0, -1).map((w) => bal(w.end))], total: cash.now, was: cash.was, need: cash.need, held: cash.held, why: cash.why, open: "acct" },
    top("in", "들어올 금액", of("in4w"), inn.rest), ...inn.kids,
    top("out", "나갈 금액", of("out4w"), out.rest), ...out.kids,
    { id: "end", label: "끝 잔액", cells: pj.weeks.map((w) => bal(w.end)), total: last ? bal(last.end) : null, was: m.lastWeek?.end4w ?? null, need: low.need, held: low.held, open: "low",
      why: low.held || !known ? [] : [...(low.need.length ? [] : [`가장 적은 날은 ${md(pj.low.date)} ${wonT(pj.low.balance)}입니다.`]), ...moved(last?.end, m.lastWeek?.end4w, "지난 보고")] },
    ...(rough ? [{ id: "exp", label: "예상까지 넣으면", cells: pj.weeks.map((w) => bal(w.endExp)), total: last ? bal(last.endExp) : null, was: null, need: [], why: ["남은 예산과 미수 입금까지 더한 추정입니다."], open: "exp" }] : []),
  ];
}

// ───────── 그리기 ─────────

/** 이 화면에서 넣는 값의 칸(ownPage): 최소 보유현금 · 차입금 만기 · 예정 출금 · 가정 */
export interface CashSlots { minCash?: string; loans?: string; manual?: string; whatIf?: string }
/** 이보다 적으면 모자란 것(현황 확인표 cashLowText 와 같은 기준: 정하지 않았으면 0원). */
/** 최소 보유현금과 견준 여유(모자라면 음수). 견주는 식은 derive.ts spareCash 한 곳. */
const spareOf = (m: ReportModel, low: Won): Won => spareCash(low, m.minCash);


/** 줄 아래 펼칠 내역들. 이름 → HTML. */
/** 가장 적은 날의 잔액에서 최소 보유현금을 뺀 여유까지. */
function lowHow(m: ReportModel, pj: ReturnType<typeof projection>): How {
  const none = m.fourWeeks.noBalance, low = pj.low.balance, spare = spareOf(m, low);
  return howRows(["가장 적은 날", none ? "모름" : low, `${day(pj.low.date)}, 확정분`],
    !none && !!m.minCash && ["− 최소 보유현금", m.minCash],
    !none && (!!m.minCash || low < 0) && [spare < 0 ? "= 부족" : "= 여유", Math.abs(spare)],
    !none && m.fourWeeks.expected.length > 0 && ["예상까지 반영하면", pj.lowExp.balance, day(pj.lowExp.date)]);
}

/** 금요일마다 나눈 어림(남은 예산)은 프로젝트마다 한 줄로: 첫 날짜에 합계와 횟수(2026-12-29 문제 분석 4-10). 확정 줄은 그대로. */
function byProject(rows: WeekRow[]): WeekRow[] {
  const at = new Map<string, WeekRow & { times: number }>(), out: WeekRow[] = [];
  for (const r of rows) {
    const k = r.rough && r.project ? `${r.key}|${r.project}` : null, was = k ? at.get(k) : undefined;
    if (was) { was.amount += r.amount; was.times++; continue; }
    const row = { ...r, times: 1 };
    if (k) at.set(k, row);
    out.push(row);
  }
  for (const r of at.values()) if (r.times > 1) r.label += ` · ${cnt(r.times)}번에 나눠`;
  return out;
}

function panels(m: ReportModel, st: ViewState, s: CashSlots): Record<string, string> {
  const pj = projection(m, st), fw = m.fourWeeks;
  const lines = (sign: "+" | "−") => {
    const rows = byProject(pj.weeks.flatMap((w) => weekRows(m, st, w)).filter((r) => r.sign === sign)), kind = sign === "+" ? "입금" : "출금", rough = rows.filter((r) => r.rough).length;
    return `<div><h3>${kind} 건별 <span class="meta">4주 ${cnt(rows.length)}건${rough ? ` · 그중 예상 ${cnt(rough)}건은 합계에 안 넣음` : ""}</span></h3>${table(["날짜", "구분", "내용", "금액(원)|n"], rows.length ? rows.map((r) =>
      `<tr><td>${cellDay(r.date, m.asOf)}</td><td>${r.rough ? `예상 ${kind}` : kind}</td><td>${r.ref ? `<a class="ref" href="#own/${esc(r.ref)}">${esc(r.label)}</a>` : esc(r.label)}</td><td class="n">${amt(r.amount)}</td></tr>`) : [`<tr><td colspan="4" class="meta">4주 안에 잡힌 ${kind}이 없습니다.</td></tr>`])}</div>`;
  };
  // 확인함으로 내린 곳은 확인표·할 일이 세지 않으므로 따로 묶는다(같은 판단 m.judged 를 읽는다).
  const ap = m.unplannedPayables ?? [], apOff = new Set((m.judged ?? []).filter((j) => j.topic === "미지급" && j.state === "끝남").map((j) => rid(j.target)));
  const apAsk = ap.filter((x) => !apOff.has(x.id)), apSeen = ap.filter((x) => apOff.has(x.id));
  const apTable = (xs: typeof ap, name: string) => table(["거래처", "자금계획에 없는 금액|n"], xs.map((x) =>
    `<tr id="r-ap-${esc(x.id)}"><td>${esc(x.client)}<span class="sub">장부 잔액 ${amt(x.balance)} − 자금계획 ${amt(x.planned)}</span></td><td class="n"><b>${amt(x.gap)}</b></td></tr>`),
    `<tr><th>${name} ${cnt(xs.length)}곳</th><td class="n">${amt(xs.reduce((a, x) => a + x.gap, 0))}</td></tr>`);
  const apBox = ap.length ? `<div><h3 id="r-ap">자금계획에 없는 미지급금 <span class="meta">4주 전망에 안 들어 있음</span></h3>
${howTable(howRows(["금액", "장부 잔액 − 자금계획 지급", "외상매입금·미지급금, 거래처코드로 견줌"], !!m.planUntil && ["자금계획", `${+m.planUntil.slice(0, 4)}년 ${+m.planUntil.slice(5, 7)}월까지 받은 것으로 계산`], ["할 일", "지급할 금액이면 위하고 자금계획에 넣기"]))}
${apAsk.length ? apTable(apAsk, "확인할 곳 합계") : ""}${apSeen.length ? apTable(apSeen, "확인함으로 내린 곳") : ""}</div>` : "";
  const pay = `<div><h3 id="r-pay-h">${day(fw.payDate)} 출금</h3>
<p class="meta">${say([`체크를 풀면 대표 보고와 4주 잔액에서 빠집니다.`, `지급요청서와 대조: 요청서 없음 ${cnt(m.payouts.filter((x) => !x.request && !x.manual).length)}건, 금액 불일치 ${cnt(m.payouts.filter((x) => x.request && x.request.amount !== x.amount).length)}건.`])}</p>
${table(["", "거래처 · 내용", "지급 요청", "금액(원)|n", ""], m.payouts.map((x) => row(m, `pay-${x.id}`,
    `<td class="chk"><input type="checkbox" data-pay="${esc(x.id)}"${x.checked ? " checked" : ""}${x.dropped ? " disabled" : ""} aria-label="${esc(x.client)} 출금"></td><td>${esc(x.client)}${x.request ? `<span class="sub">${esc(x.request.reason)}</span>` : ""}${x.dropped ? `<span class="sub">주간 <a class="ref" href="#report/week">보고서에서 뺐습니다</a></span>` : ""}</td><td>${requestCell(m, x)}</td><td class="n">${amt(x.amount)}</td><td class="n">${evBtn(m, `pay-${x.id}`)}</td>`, 5)).concat(fridayTransfers(m).map((t) =>
    `<tr class="pay-transfer"><td></td><td>${esc(t.from)} → ${esc(t.to)}<span class="sub">통장 간 이체 · 합계에 안 넣음</span></td><td></td><td class="n">${amt(t.amount)}</td><td></td></tr>`)),
    `<tr id="r-pay"><td></td><th colspan="2">출금 예정 합계${unreadNote(m)}</th><td class="n">${amt(pj.payTotal)}</td><td></td></tr>`)}</div>`;
  const what = (q: { reason?: string; requester?: string }) => esc([q.reason, q.requester].filter(Boolean).join(" · "));
  const req = m.unplannedRequests.length ? `<h3 id="r-req">자금계획에 없는 지급 요청 <span class="meta">체크한 것만 금요일 출금에 더함</span></h3>
${table(["", "요청일", "거래처 · 내용", "금액(원)|n"], m.unplannedRequests.map((q) =>
    `<tr id="r-req-${esc(q.id)}"><td class="chk"><input type="checkbox" data-req="${esc(q.id)}"${st.added.has(q.id) ? " checked" : ""} aria-label="${esc(q.client)} 더하기"></td><td>${cellDay(q.date, m.asOf)}</td><td>${esc(q.client)}<span class="sub">${what(q)}</span></td><td class="n">${amt(q.amount)}</td></tr>`))}` : `<p class="meta" id="r-req">자금계획에 없는 지급 요청은 없습니다.</p>`;
  const unread = m.unreadRequests.length ? `<h3 id="r-unread">금액을 읽지 못한 지급 요청 <span class="meta">합계·잔액에 안 넣음 · 인트라넷에서 금액 확인</span></h3>
${table(["요청일", "거래처 · 내용", "금액(원)|n"], m.unreadRequests.map((q) =>
    `<tr id="r-unread-${esc(q.id)}"><td>${cellDay(q.date, m.asOf)}</td><td>${esc(q.client)}<span class="sub">${what(q)}</span></td><td class="n">모름<span class="sub">${esc(q.raw) || "빈 칸"}</span></td></tr>`))}` : "";
  const rw = m.runway;
  return {
    acct: `<h3>예금 종류별 잔액 <span class="meta">분개장 ${esc(m.asOf)}까지 · 정기예금은 따로</span></h3>${table(["계좌", "잔액(원)|n", ""], m.accounts.map((a) => row(m, `acct-${a.id}`, `<td>${esc(a.bank)} ${esc(a.name)}</td><td class="n">${amt(a.balance)}</td><td class="n">${evBtn(m, `acct-${a.id}`)}</td>`, 3)),
      `<tr id="r-acct"><th>합계</th><td class="n">${fw.noBalance ? "모름" : amt(fw.opening)}</td><td></td></tr>`)}`,
    in: lines("+"),
    out: `<div class="cs-two">${apBox}${lines("−")}</div>${apBox ? "" : `<p class="meta" id="r-ap">장부의 미지급금은 모두 자금계획에 지급이 잡혀 있습니다.</p>`}`,
    pay: `<div class="cs-two">${pay}<div>${unread}${req}</div></div>`,
    low: `<div class="cs-two"><div><div id="r-fw-low">${howTable(lowHow(m, pj))}</div>${s.minCash ?? `<span id="r-mincash"></span>`}${rw ? `<div id="r-runway"><p>지금 잔액으로 <strong>${cnt(rw.months, 1)}개월</strong> 버틸 수 있습니다${rw.level === "warn" ? "(주의)" : ""}.</p>${howTable(rw.how)}</div>` : ""}</div><div>${fw.noBalance ? "" : fourWeekChart(m, pj)}</div></div>`,
    exp: expected(m),
    card: cardWait(m),
    loans: s.loans ?? "",
    manual: s.manual ?? `<span id="r-manual"></span>`,
    flow: flows(m),
    whatif: s.whatIf ?? `<div id="r-o-whatif"></div>`,
  };
}

/** 예상 가운데 잔액에 넣는 것과 따로 두는 것. */
const EXP_HOW: How = [
  ["끝 잔액에 넣음(확실함)", "지급 요청 · 고정 지출 · 카드 대금 · 세금 · 차입금 상환 · 직접 입력한 예정 출금"],
  ["「예상까지 넣으면」 줄에만 넣음(추정)", "프로젝트 남은 예산 · 미수 입금"],
];

/** 예상(추정) 금액: 구분별 합계와 방법, 항목마다 계산식·쓴 자료·숫자. 확실한 예상은 잔액에 들어 있고 어림만 「예상까지」로. */
function expected(m: ReportModel): string {
  const four = m.fourWeeks.expected, all = m.expectedAll ?? four, ids = new Set(four.map((e) => e.id)), cats = expectedByCat(all), later = all.filter((e) => !ids.has(e.id));
  const item = (e: (typeof all)[number], withId: boolean) =>
    `<tr${withId ? ` id="r-exp-${esc(e.id)}"` : ""}><td>${cellDay(e.date, m.asOf)}</td><td>${e.kind} · ${esc(e.label)}${withId && !isRough(e) ? `<span class="sub">잔액에 넣음</span>` : ""}${howBox(e.how)}</td><td class="n">${signedAmt(e.kind === "나감" ? -e.amount : e.amount)}</td></tr>`;
  return `<div id="r-exp"><p class="meta">자금계획에 아직 없는 입출금을 장부·인트라넷 자료로 추정한 것입니다.</p>${howTable(EXP_HOW)}
<div class="cs-two"><div><h3>4주 안 ${cnt(four.length)}건 <span class="meta">그중 추정 ${cnt(four.filter(isRough).length)}건은 잔액 미반영</span></h3>${four.length ? table(["일자", "내용", "금액(원)|n"], four.map((e) => item(e, true))) : `<p>없습니다.</p>`}</div>
<div id="r-exp-how"><h3>예상(추정) 계산 방법 <span class="meta">6개월 ${cnt(all.length)}건</span></h3>${all.length ? table(["구분", "건수|n", "입금 예정|n", "출금 예정|n"], cats.map((c) => `<tr><td>${esc(c.cat)}${howTable(CAT_HOW[c.cat] ?? [])}</td><td class="n">${cnt(c.count)}</td><td class="n">${c.in ? amt(c.in) : ""}</td><td class="n">${c.out ? amt(c.out) : ""}</td></tr>`),
    `<tr><th>합계</th><td class="n">${cnt(all.length)}</td><td class="n">${amt(cats.reduce((a, c) => a + c.in, 0))}</td><td class="n">${amt(cats.reduce((a, c) => a + c.out, 0))}</td></tr>`) : `<p>없습니다.</p>`}</div></div>
${later.length ? `<details class="more"><summary>4주 뒤 예상 ${cnt(later.length)}건 보기</summary>${table(["일자", "내용", "금액(원)|n"], later.map((e) => item(e, false)))}</details>` : ""}</div>`;
}

/** 장부에 아직 없는 카드 사용(확정 대기) 건별 목록(docs/rules/ledger.md 「안 들어온 비용」). 없으면(null·undefined) 자료 없음. */
function cardWait(m: ReportModel): string {
  const xs = m.cardWait;
  if (!xs) return `<p class="meta" id="r-cardwait">${sayHtml(`위하고 신용카드 자료가 없어 장부에 아직 없는 카드 사용을 알 수 없습니다. 자료 수집에서 신용카드를 받으세요.`)}</p>`;
  if (!xs.length) return `<p class="meta" id="r-cardwait">장부에 아직 없는 카드 사용은 없습니다(위하고 신용카드 확정 대기 0건).</p>`;
  return `<h3 id="r-cardwait">장부에 아직 없는 카드 사용 <span class="meta">위하고 신용카드에서 전표 확정 전 · 최근 사용 순</span></h3>
${table(["사용일", "카드", "가맹점", "계정", "상태", "금액(원)|n"], xs.map((x) =>
    `<tr><td class="d">${cellDay(x.date, m.asOf)}</td><td>${esc(x.card) || `<span class="meta">카드사 모름</span>`}</td><td>${esc(x.shop)}</td><td>${x.account && x.account !== x.state ? esc(x.account) : `<span class="meta">미정</span>`}${x.cost ? `<span class="sub">원가</span>` : ""}</td><td>${esc(x.state)}</td><td class="n">${amt(x.amount)}</td></tr>`),
    `<tr><th colspan="5">합계 ${cnt(xs.length)}건</th><td class="n">${amt(sum(xs))}</td></tr>`)}`;
}

const depositNote = (f: MonthFlow) => (f.deposit ? ` <span class="meta">정기예금 ${f.deposit > 0 ? "예치" : "해지"} ${amt(Math.abs(f.deposit))}</span>` : "");
function flows(m: ReportModel): string {
  const y = m.asOf.slice(0, 4), all = [...m.yearMonths, ...m.sixMonths, ...m.nextYear].filter((f, i, a) => a.findIndex((g) => g.month === f.month) === i);
  return `<div id="r-o-flow">${table(["달", "입금|n", "출금|n", "월말 잔액|n"], all.map((f) =>
    `<tr id="r-flow-${f.month}"><td>${monthCell(f, y)}${pend(f.complete)}${depositNote(f)}</td><td class="n">${inCell(f, amt)}</td><td class="n">${amt(f.out)}</td><td class="n">${amt(f.end)}</td></tr>`))}
<p class="meta">보통예금과 정기예금 사이에 옮긴 금액(예치·해지)은 입금·출금에 반영하지 않고 달 옆에 따로 적었습니다.</p></div>`;
}

function fourWeekTable(m: ReportModel, rows: CashRow[], p: Record<string, string>, prev: string): string {
  const weeks = projection(m, { added: new Set() }).weeks, cols = weeks.length + 4;
  const lowAt = (r: CashRow) => (r.id === "end" ? r.cells.map((c) => c !== null && spareOf(m, c) < 0) : []);
  const body = rows.map((r) => {
    const ask = sayOf(r), bad = lowAt(r), blank = !!r.under;
    const name = `<td>${r.open ? caret(esc(r.label), r.open) : esc(r.label)}${sub(r.note)}</td>`;
    const tds = r.cells.map((c, i) => `<td class="n${bad[i] ? " is-low" : ""}" data-l="${weeks[i] ? `${md(weeks[i]!.from)}~` : ""}">${c === null ? "모름" : blank && !c ? "" : amt(c)}</td>`).join("");
    const head = `${name}${tds}<td class="n tot">${amt(r.total, "모름")}</td><td class="n pv">${r.was === null ? (blank && r.id !== "pay" || r.id === "exp" ? "" : "기록 없음") : amt(r.was)}</td><td class="wy">${askWhy(ask, r.why)}</td>`;
    const cls = [r.under ? "kid" : "sum", ask ? "nd" : ""].filter(Boolean).join(" "), at = ` data-row="${r.id}"`;
    return r.open ? pair(r.open, head, cols, p[r.open]!, at, cls) : `<tr class="${cls}"${at}>${head}</tr>`;
  }).join("");
  return `<table class="csh csh-w"><thead><tr><th>항목(단위: 원)</th>${weeks.map((w, i) => `<th class="n" id="r-fw-w${i}"><button type="button" class="lnk" data-proof="week-${i}" title="이 주의 입출금 보기">${md(w.from)}~${md(w.to)}</button></th>`).join("")}<th class="n tot">4주 합</th><th class="n">${esc(prev)}</th><th class="wy">확인할 것과 달라진 까닭</th></tr></thead><tbody>${body}</tbody></table>`;
}

/** 3개월: 월간 보고의 「앞으로 자금」과 같은 달(planWindow). 거래처별은 자료가 달 합계뿐이라 없다. */
function monthTable(m: ReportModel): string {
  const ms = withExpected(planWindow(m)), y = m.asOf.slice(0, 4);
  if (!ms.length) return `<p class="meta">자금계획을 수집하면 나옵니다.</p>`;
  const known = !m.fourWeeks.noBalance;
  const line = (id: string, label: string, f: (x: (typeof ms)[number]) => Won, cls = "sum", bal = false) =>
    `<tr class="${cls}" data-row="${id}"><td>${label}</td>${ms.map((x) => { const v = f(x); return `<td class="n${id === "end" && known && spareOf(m, v) < 0 ? " is-low" : ""}" data-l="${month(x.month, y)}">${bal && !known ? "모름" : id === "in" ? inCell(x, amt) : amt(v)}</td>`; }).join("")}</tr>`;
  return `<table class="csh csh-m"><thead><tr><th>항목(단위: 원)</th>${ms.map((x) => `<th class="n">${monthCell({ ...x, events: [] }, y)}</th>`).join("")}</tr></thead><tbody>${[
    line("open", "시작 잔액", (x) => x.end - x.in + x.out + (x.deposit ?? 0), "sum", true), line("in", "들어올 금액", (x) => x.in), line("out", "나갈 금액", (x) => x.out),
    ...(ms.some((x) => x.deposit) ? [line("dep", "정기예금에 넣는 금액", (x) => x.deposit ?? 0, "kid")] : []),
    line("end", "끝 잔액", (x) => x.end, "sum", true),
    ...(ms.some((x) => x.endExp !== x.end) ? [line("exp", "예상까지 넣으면", (x) => x.endExp, "sum", true)] : []),
  ].join("")}</tbody></table>`;
}

/** 표 아래 한 줄씩: 이름과 요약, 누르면 내역·입력 칸. */
function lower(m: ReportModel, rows: CashRow[], p: Record<string, string>): string {
  const loans = m.loans ?? [], card = m.cardWait, exp = m.expectedAll ?? m.fourWeeks.expected;
  const xs: [string, string, string][] = [
    ["card", "카드 확정 대기", card ? (card.length ? `${cnt(card.length)}건, ${wonT(sum(card))}이 아직 장부에 없습니다.` : "없습니다.") : "신용카드 자료가 없습니다."],
    ...(loans.length ? [["loans", "차입금", `${cnt(loans.length)}건, ${wonT(loans.reduce((a, x) => a + x.balance, 0))}. 만기일과 연장 여부를 여기서 정합니다.`] as [string, string, string]] : []),
    ["manual", "예정 출금 직접 입력", "장부와 인트라넷에 없는 출금, 통장 간 이체를 넣습니다."],
    ...(rows.some((r) => r.open === "exp") ? [] : [["exp", "예상 금액", exp.length ? `${cnt(exp.length)}건. 모두 끝 잔액에 넣었습니다.` : "없습니다."] as [string, string, string]]),
    ["flow", "매월 자금", "지난 달은 장부, 이번 달부터는 자금계획을 더한 달별 입금·출금과 월말 잔액입니다."],
    ["whatif", "가정 바꿔 보기", "입금이 늦거나 덜 들어오면 잔액이 어떻게 되는지 봅니다."],
  ];
  return lowerTable(xs.map(([x, label, text]) => ({ x, label, text, body: p[x]! })));
}

export function renderCash(m: ReportModel, st: ViewState, slots: CashSlots = {}): string {
  const rows = cashRows(m, st), p = panels(m, st, slots), pj = projection(m, st), c = weekCheck(m, st);
  const need = needCount({ rows });
  return sheetBox("r-o-cash", [
    { k: "4w", name: "4주", title: "주간 보고에 들어가는 4주 자금", lead: need ? `확인할 것 ${cnt(need)}가지가 남았습니다. 노란 줄입니다.` : "확인할 것이 없습니다.", html: fourWeekTable(m, rows, p, c.prev) },
    { k: "3m", name: "3개월", title: "월간 보고에 들어가는 3개월 자금", lead: `이번 달부터 ${month(addMonthsIso(m.asOf.slice(0, 7), 3))}까지입니다.`, html: monthTable(m) },
  ], `<button type="button" class="btn" data-xopen="whatif">가정 바꿔 보기</button><a class="btn pri" href="#money/pay">이체 파일 만들기</a>`,
  `${lower(m, rows, p)}
${pj.weeks.map((w, i) => weekProof(m, st, i, w)).join("")}`, "cash");
}

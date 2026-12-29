// 자금계획 변동 화면 한 장(사용자 승인 2026-12-26): 지난 주간 보고의 4주 끝 잔액에서 지금 4주 끝 잔액까지 줄마다 잇고, 옆 단추로 처음 계획과 견준다.
// 줄은 자금계획 기록의 원전표 열쇠로만 따라간다(calc/planchanges.ts). 잔액은 대표 보고 모델(projection·lastWeek) 그대로 읽는다.
import { say, linesOf } from "../calc/how";
import type { PlanFlow, ReportModel } from "../report/model";
import { projection, type ViewState } from "../report/docs";
import { movedWhy, planEnd } from "../report/changes";
import { esc } from "../report/format";
import { ftAttrs, ftSort, ftWrap, type FtOpt } from "../report/filterTable";
import { caret, dTd, ghName, nTd, pair, sheetBox, sumTd, th, type Span } from "../report/sheet";
import type { JournalLine } from "../calc/journal";
import { linesAt, logTimeOf, mondayOf, notInReport, planChanges, seoulDay, type ChangeRow, type NowLine, type PlanLog } from "../calc/planchanges";
import { mdKo, shortDate, toYmd, weekdayOf } from "../calc/util";
import { planDirection } from "../../../server/planrow.mjs";
import { amt, cnt, eokT, wonT } from "../calc/money";

export interface PlanCtx { log: PlanLog; now: { at: string; lines: Record<string, NowLine> }; journal: JournalLine[]; today: string }
export type WeekNow = { m: ReportModel; st: ViewState } | null;

/** 지난 보고와 견준 한 줄. effect = 4주 끝 잔액이 이 줄 때문에 달라진 금액(4주 밖 줄은 0). in4 = 지난 4주나 지금 4주에 든 줄. */
export interface BridgeRow extends ChangeRow { effect: number; in4: boolean; why: string; /** 까닭을 정하지 못함 */ open: boolean }
export interface Bridge { payDate: string; rows: BridgeRow[]; was: { open: number; end: number } | null; now: { open: number; end: number } | null; /** 줄로 못 잇는 나머지(지급 요청·예상·세금) */ rest: number | null }

const sideOf = (r: Pick<ChangeRow, "dir">) => (r.dir === "in" ? 0 : r.dir === "out" ? 1 : 2);
const SIDES = ["입금", "출금", "입금·출금 모름"] as const;
const goneWhy = (r: ChangeRow): string => r.gone === "입출금됨" ? `${mdKo(r.goneOn!)} 통장${r.dir === "in" ? "에 들어와" : "에서 나가"} 예정에서 빠졌습니다.`
  : r.gone === "취소 추정" ? "예정에서 빠졌고 원전표도 장부에 없어 취소된 것으로 봅니다."
  : r.gone === "아직 안 나감" ? "예정에서 빠졌는데 장부에는 원전표만 있고 입출금이 없습니다."
  : `예정에서 빠졌는데 까닭을 정하지 못했습니다.\n${r.note}`;
const pastWhy = (r: ChangeRow) => `예정일이 지났${r.dir ? `는데 아직 ${r.dir === "in" ? "들어오지" : "나가지"} 않았습니다` : "습니다"}.`;
const lost = (r: ChangeRow) => r.kind === "없어짐" && (r.gone === "모름" || r.gone === "아직 안 나감");

/** 지난 주간 보고와 지금을 잇는다. 지난 보고의 일정이 없거나 그때 기록을 못 찾으면 null. */
export function planBridge(c: PlanCtx, w: WeekNow): Bridge | null {
  const lw = w?.m.lastWeek;
  if (!w || !lw?.plan || !lw.payDate || !lw.asOf) return null;
  const from = toYmd(lw.asOf), to = toYmd(planEnd(lw)), fw = w.m.fourWeeks, asOf = toYmd(w.m.asOf), end = toYmd(fw.weeks.at(-1)!.to);
  // 4주 안: 기준일 다음 날부터. 출금 날이 기준일과 같으면 그날 출금도 보고에 든다(docs.ts payoutsOf 가 따로 더함).
  const inside = (a: string, z: string, pay: string) => (dir: ChangeRow["dir"], d: string | null) => !!d && d <= z && (d > a || (dir === "out" && d === a && d === toYmd(pay)));
  const wasIn = inside(from, to, lw.payDate), nowIn = inside(asOf, end, fw.payDate);
  const planOf = (plan: readonly PlanFlow[]) => plan.map((x) => ({ dir: x.kind === "들어옴" ? "in" as const : "out" as const, d: toYmd(x.date), a: x.amount, ref: x.ref, trade: x.key.startsWith("t:") ? x.key.slice(2) : undefined })), sent = planOf(lw.plan);
  const since = logTimeOf(c.log, sent, from, to, lw.at ?? `${lw.payDate}T15:00:00Z`);   // 저장한 때를 안 남긴 옛 기록은 그 출금 날이 끝날 때까지(서울)
  if (!since) return null;
  // 보고는 장부에서 이미 끝난 줄을 뺀 일정을 쓴다(inflow.ts openPlan). 그때도 지금도 보고에 없는 줄은 자금계획에 남아 있어도 4주 밖으로 본다.
  const absent = notInReport(linesAt(c.log, since), sent, from, to);
  const done = fw.plan ? notInReport(Object.entries(c.now.lines).map(([key, l]) => ({ key, dir: planDirection(l.io), d: l.d, a: l.a })), planOf(fw.plan), asOf, end) : new Set<string>();
  const rows = planChanges(c.log, c.now, c.journal, { since, absent, keep: (a, b, dir, key) => wasIn(dir, a.d) !== (nowIn(dir, b.d) && !done.has(key)) }).filter((r) => !(absent.has(r.key) && done.has(r.key))).map((r): BridgeRow => {
    const a = wasIn(r.dir, r.firstDate), b = nowIn(r.dir, r.nowDate) && !done.has(r.key), sign = r.dir === "in" ? 1 : r.dir === "out" ? -1 : 0;   // 입금·출금을 모르면 잔액에 더하지도 빼지도 않는다
    const why = r.kind === "없어짐" ? goneWhy(r) : linesOf(
      r.kind === "새로 생김" ? "새로 잡혔습니다." : movedWhy({ date: r.firstDate!, amount: r.firstAmt! }, { date: r.nowDate!, amount: r.nowAmt! }),
      done.has(r.key) ? `장부에서 이미 ${r.dir === "in" ? "들어온" : "나간"} 것으로 확인되어 이번 보고 일정에서 뺐습니다.` : r.nowDate! < asOf ? pastWhy(r) : r.nowDate === asOf && !b ? "예정일이 장부 기준일이라 4주 합계에는 없습니다."
        : r.kind === "그대로" ? "한 주가 지나 4주 안에 들어왔습니다." : a && !b ? "4주 밖으로 나갔습니다." : !a && b && r.kind !== "새로 생김" ? "4주 안에 들어왔습니다." : "",
      r.dir ? "" : "입금인지 출금인지 몰라 잔액에는 넣지 않았습니다.");
    return { ...r, in4: a || b, effect: sign * ((b ? r.nowAmt! : 0) - (a ? r.firstAmt! : 0)) + 0, why, open: lost(r) };
  });
  const last = projection(w.m, w.st).weeks.at(-1)!.end;
  const was = lw.opening == null || lw.end4w == null ? null : { open: lw.opening, end: lw.end4w }, now = fw.noBalance ? null : { open: fw.opening, end: last };
  return { payDate: lw.payDate, rows, was, now, rest: was && now ? now.end - was.end - (now.open - was.open) - rows.reduce((s, r) => s + r.effect, 0) : null };
}

// ───────── 그리기 ─────────

const WD = ["일", "월", "화", "수", "목", "금", "토"];
/** 바뀐 것 이름(거르기 이름과 같은 말). */
const kindWord = (r: ChangeRow) => (r.kind === "새로 생김" ? "신규" : r.kind === "없어짐" ? "삭제됨" : r.kind === "그대로" ? "그대로" : r.kind.replace("바뀜", "변경"));
const has = (r: ChangeRow, k: string) => (k === "date" ? r.kind.startsWith("일자") : k === "amt" ? r.kind.includes("금액") : k === "new" ? r.kind === "새로 생김" : k === "gone" ? r.kind === "없어짐" : false);
const KINDS = [["date", "일자 변경"], ["amt", "금액 변경"], ["new", "신규"], ["gone", "삭제됨"]] as const;
const keysOf = (r: ChangeRow) => KINDS.filter(([k]) => has(r, k)).map(([k]) => k as string);

/** 줄 하나의 바뀐 기록: 자료를 받은 날마다. 다른 해면 해를 붙인다(shortDate). */
function steps(r: ChangeRow, year: number): string {
  const d = (x: string | null) => (x ? `${shortDate(x, year)}(${WD[weekdayOf(x)]})` : "없음");
  return `<div class="cs-calc"><h3>바뀐 기록</h3><table><thead><tr>${th("자료를 받은 날")}${th("예정일")}${th("금액", "n")}${th("바뀐 것")}</tr></thead><tbody>${[...r.steps].reverse().map((s) => `<tr><td>${esc(d(seoulDay(s.at)))}</td><td>${esc(d(s.d))}</td><td class="n">${amt(s.a)}</td><td>${esc(s.note)}</td></tr>`).join("")}</tbody></table>
<p class="meta">원전표 ${esc(r.key)} · 거래처코드 ${esc(r.tradeCode)}${r.kind === "없어짐" ? ` · ${esc(r.note)}` : ""}</p></div>`;
}
const nameCell = (r: ChangeRow, x: string) => `<td>${caret(esc(r.trade || r.tradeCode), esc(x))}</td>`;
const attrsOf = (r: ChangeRow, k: string[], g: string[], s: Record<string, number | string | null>) => ftAttrs({ k, g, q: `${r.trade} ${r.tradeCode} ${r.key}`, by: { side: `${sideOf(r)}|${SIDES[sideOf(r)]}` },
  s: { name: r.trade || r.tradeCode, was: r.firstDate, now: r.nowDate, wasA: r.firstAmt, nowA: r.nowAmt, ...s } });
const wrap = (id: string, o: Omit<FtOpt, "find" | "ph" | "by">, headCells: string, html: string) => ftWrap(id, { find: "거래처·코드", ph: "거래처·코드", ...o,
  by: { options: [{ k: "side", label: "입금·출금" }], shut: [], always: [`0|${SIDES[0]}`, `1|${SIDES[1]}`], head: `<tr class="ft-gh sum">${ghName("건")}${headCells}</tr>` } }, html);

function lastSpan(c: PlanCtx, b: Bridge | null): Span {
  const base = { k: "last", name: "지난 보고와 견주기" }, y = +c.today.slice(0, 4), d = (x: string | null) => (x ? shortDate(x, y) : "없음");
  if (!b) return { ...base, title: "지난 주간 보고와 견준 자금계획", lead: "견줄 지난 주간 보고의 일정이 없습니다. 주간 보고를 인쇄하면 다음 주부터 견줍니다.", html: "" };
  const in4 = b.rows.filter((r) => r.in4), open = in4.filter((r) => r.open), diff = b.was && b.now ? b.now.end - b.was.end : null;
  const rows = [...b.rows].sort((p, q) => Number(q.open) - Number(p.open) || Math.abs(q.effect) - Math.abs(p.effect));
  const tr = rows.map((r) => { const x = `c-${r.key}`;
    return pair(esc(x), `${nameCell(r, x)}${dTd("지난 보고 날짜", d(r.firstDate))}${dTd("지금 날짜", r.kind === "없어짐" ? (r.gone === "입출금됨" ? (r.dir === "in" ? "들어옴" : "나감") : "없음") : d(r.nowDate))}${nTd("지난 보고 금액", amt(r.firstAmt))}${nTd("지금 금액", amt(r.nowAmt))}${nTd("4주 끝 잔액 변화", amt(r.effect), ` tot${r.effect < 0 ? " neg" : ""}`)}<td class="wy">${say(r.why)}</td>`, 7, steps(r, y),
      attrsOf(r, r.in4 ? ["in4"] : [], keysOf(r), { eff: r.effect }), `kid${r.open && r.in4 ? " nd" : ""}`); }).join("");
  const line = (label: string, a: number | null, z: number | null, diffN: number, why: string) => `<tr class="sum"><td>${label}</td><td></td><td></td>${nTd("지난 보고 금액", amt(a))}${nTd("지금 금액", amt(z))}${nTd("4주 끝 잔액 변화", amt(diffN), ` tot${diffN < 0 ? " neg" : ""}`)}<td class="wy">${why}</td></tr>`;
  const foot = b.was && b.now && b.rest !== null ? `<tfoot>${b.rest ? line("자금계획에 줄이 없는 것", null, null, b.rest, "지급 요청, 프로젝트 남은 예산, 미수 예상, 세금처럼 예상으로 넣은 금액이 달라진 몫입니다.") : ""}${line("시작 통장 잔액", b.was.open, b.now.open, b.now.open - b.was.open, "그동안 통장에 실제로 들어오고 나간 만큼 달라졌습니다.")}${line("4주 끝 잔액", b.was.end, b.now.end, b.now.end - b.was.end, "")}</tfoot>` : "";
  const html = wrap("chg-last", { chips: [{ k: "in4", label: "4주 안", n: in4.length }, { k: "all", label: "모든 기간", n: rows.length }], def: "in4", group: { label: "바뀐 것", options: KINDS.map(([k, l]): [string, string] => [k, l]) } },
    `<td></td><td></td><td></td><td></td>${sumTd("4주 끝 잔액 변화", "eff", " tot")}<td class="wy"></td>`,
    `<table class="csh csh-t csh-chg"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("지난 보고 날짜", "was", 1), "d")}${th(ftSort("지금 날짜", "now", 1), "d")}${th(ftSort("지난 보고 금액", "wasA"), "n")}${th(ftSort("지금 금액", "nowA"), "n")}${th(ftSort("4주 끝 잔액 변화", "eff"), "n tot")}${th("달라진 까닭", "wy")}</tr></thead><tbody>${tr}</tbody>${foot}</table>`);
  return { ...base, title: diff === null ? `지난 주간 보고(${shortDate(b.payDate, y)})와 견준 자금계획` : `지난 주간 보고(${shortDate(b.payDate, y)})보다 4주 끝 잔액이 ${diff ? `${eokT(Math.abs(diff))} ${diff < 0 ? "적습니다" : "많습니다"}` : "그대로입니다"}`,
    lead: !in4.length ? "4주 안에서 달라진 줄이 없습니다." : open.length ? `바뀐 ${cnt(in4.length)}건 중 ${cnt(open.length)}건은 까닭을 찾지 못했습니다.` : `바뀐 ${cnt(in4.length)}건 모두 까닭을 찾았습니다.`,
    html: rows.length || foot ? html : `<p class="meta">지난 주간 보고와 달라진 줄이 없습니다.</p>` };
}

function firstSpan(c: PlanCtx): Span {
  const y = +c.today.slice(0, 4), d = (x: string | null) => (x ? shortDate(x, y) : "없음"), rows = planChanges(c.log, c.now, c.journal);
  const n = (k: string) => rows.filter((r) => has(r, k)).length, changed = rows.filter((r) => r.kind.endsWith("바뀜")).length;
  const goneN = (["입출금됨", "아직 안 나감", "취소 추정", "모름"] as const).map((k) => [k === "모름" ? "미확인" : k, rows.filter((r) => r.gone === k).length] as const).filter(([, v]) => v).map(([k, v]) => `${k} ${cnt(v)}`).join(", ");
  const mon = mondayOf(c.today), ym = c.today.slice(0, 6), when = (r: ChangeRow) => [r.lastDay >= mon ? "week" : "", r.lastDay.slice(0, 6) === ym ? "month" : ""].filter(Boolean);
  const tr = rows.map((r) => { const x = `f-${r.key}`, why = r.kind === "새로 생김" ? `기록을 남긴 뒤 새로 잡혔습니다.${r.times ? "\n그 뒤 바뀌었습니다." : ""}` : r.kind === "없어짐" ? goneWhy(r) : movedWhy({ date: r.firstDate!, amount: r.firstAmt! }, { date: r.nowDate!, amount: r.nowAmt! });
    return pair(esc(x), `${nameCell(r, x)}${dTd("바뀐 것", kindWord(r))}${dTd("처음 날짜", d(r.firstDate))}${dTd("지금 날짜", d(r.nowDate))}${nTd("처음 금액", amt(r.firstAmt))}${nTd("지금 금액", amt(r.nowAmt), " tot")}${dTd("바뀐 횟수", r.times && r.kind !== "없어짐" ? `${cnt(r.times)}번` : "")}${dTd("마지막 바뀐 날", d(r.lastDay))}<td class="wy">${say(why)}</td>`, 9, steps(r, y),
      attrsOf(r, keysOf(r), when(r), { times: r.times, last: r.lastDay }), "kid"); }).join("");
  const html = wrap("chg-first", { sort: ["last", -1], chips: [{ k: "all", label: "전체", n: rows.length }, ...KINDS.map(([k, label]) => ({ k, label, n: n(k) }))], group: { label: "마지막 바뀐 때", options: [["week", "이번 주"], ["month", "이번 달"]] } }, `<td></td>`.repeat(7) + `<td class="wy"></td>`,
    `<table class="csh csh-t csh-chg csh-chg2"><thead><tr>${th(ftSort("거래처", "name", 1))}${th("바뀐 것", "d")}${th(ftSort("처음 날짜", "was", 1), "d")}${th(ftSort("지금 날짜", "now", 1), "d")}${th(ftSort("처음 금액", "wasA"), "n")}${th(ftSort("지금 금액", "nowA"), "n tot")}${th(ftSort("바뀐 횟수", "times"), "d")}${th(ftSort("마지막 바뀐 날", "last"), "d")}${th("달라진 까닭", "wy")}</tr></thead><tbody>${tr}</tbody></table>`);
  return { k: "first", name: "처음 계획과 견주기", title: `처음 적힌 계획과 달라진 것 ${cnt(rows.length)}건`,
    lead: `날짜나 금액이 바뀐 것 ${cnt(changed)}건, 신규 ${cnt(n("new"))}건, 삭제됨 ${cnt(n("gone"))}건${goneN ? `(${goneN})` : ""}입니다.${c.log.from ? `\n${shortDate(seoulDay(c.log.from), y)}부터 남긴 기록과 ${shortDate(seoulDay(c.now.at), y)}에 받은 자금계획을 견줍니다.` : ""}`,
    html: rows.length ? html : `<p class="meta">처음 기록과 달라진 줄이 없습니다.</p>` };
}

export const SHEET_ID = "r-chg";
/** 견줄 지난 보고가 없으면(처음 쓰는 때) 빈 화면 대신 처음 계획과 견준 것을 먼저 보인다. */
export function renderPlanChanges(c: PlanCtx, w: WeekNow, warn = ""): string {
  const b = planBridge(c, w), last = lastSpan(c, b), first = firstSpan(c);
  return sheetBox(SHEET_ID, b ? [last, first] : [first, last], "", warn ? `<p class="meta">${say(warn)}</p>` : "", "plan_changes");
}

// 업무 보고 문서: 일일·주간은 첫 장(업무 총괄·처리 내역·진행 중, sheet.ts), 주간은 붙임도. 월간은 두 쪽, 연간은 세 쪽(briefDoc.ts)이고 날짜별 내역은 본인 화면에만(사용자 2026-12-27). 결재란·결재 요청은 없다(사용자 2026-12-25).
// 한 일을 모두 육하원칙 표(언제·누가·어느 건·무엇을·왜·어떻게·결과)로 싣는다. 「성과」로 가르거나 그렇게 부르지 않는다(사용자 2026-12-25). 숫자는 원본 일지에서 다시 센 것만.
// 인쇄에는 원본 일지 글·메모·증빙 주소를 넣지 않는다(보고 줄과 근거 이름만).
import { periodWord } from "../calc/viewyear";
import type { Metric, Report, ReportKind, Worklog } from "./model";
import { AREAS, IMPACTS, IMPACT_TITLE, KIND_LABEL, MONEY_IN, REDO_CAUSES, ROLES, ROLE_NAME, STATE_LABEL, TRIGGER_NAME, forReport } from "./model";
import { DUTIES, dutyOf } from "./duty";
import { MAIN_MAX, mainDuty, mainOrder, mainWhy, type MainWork } from "./mainworks";
import { fitPick, fitLevel, type Level } from "./pagefit";
import type { Extra } from "./batch";
import { actsByDay, dayRows, join, rolePage, type OngoingRow, type RolePage, type Said, type SaidLine } from "./rolepage";
import { dayOffLine } from "./dayoff";
import { briefDoc, H2, HEADROW, MORE_H, type FirstPage, type MainPlan } from "./briefDoc";
import { digestOf, liveDigest } from "./digest";
import { periodFacts } from "./periodFacts";
import { docHead, firstPage, mainHeight, paperPeriod, whoText, type MainRow } from "./sheet";
import { approvalDates, getPayReviews, payReviewCount } from "./payreview";
import { getProjReviews, projectsByDay } from "./projreview";
import { cardByUseMonth, getLedger, inputLag, ledgerCount, nonOpByDept, SRC_ORDER } from "./ledger";
import { addDays, aggregate, compareQty, confirmedText, md, periodLabel, periodOf, prevPeriod, shownIn, units, type Period, type Unit } from "./aggregate";
import { clip, freshReport, impactOf, lines, priorityCheck, story, type Line } from "./draft";
import { routineIdOf, aheadRows, decisionRows, leadText, moneyIn, keptRows, monthMetrics, triggerCounts, yearGrid } from "./measures";
import { deadlineRows } from "./events";
import { asOf } from "./matter";
import { threadIndex } from "./thread";
import { docNo, esc } from "../report/format";
import { addMonths, dottedDate } from "../calc/util";
import { FS } from "../report/charts";

/** 업무 보고 표: 모든 줄이 비었거나 「—」뿐인 칸은 뺀다(빈 칸이 자리만 차지하지 않게). 합계 줄·합친 칸이 있는 표는 그대로. */
const CELL = /<td(?=[\s>])[^>]*>[\s\S]*?<\/td>/g;
const blank = (c: string) => /^[—–-]?$/.test(c.replace(/<[^>]*>/g, "").trim());
function grid(cols: string[], rows: string[], foot = ""): string {
  if (foot || !rows.length || rows.some((r) => /colspan|rowspan/.test(r))) return baseGrid(cols, rows, foot);
  const cells = rows.map((r) => r.match(CELL) ?? []);
  if (cells.some((c) => c.length !== cols.length)) return baseGrid(cols, rows, foot);
  const keep = cols.map((_, i) => !cells.every((c) => blank(c[i]!)));
  if (keep.every(Boolean) || !keep.some(Boolean)) return baseGrid(cols, rows, foot);
  const out = rows.map((r) => { let k = 0; return r.replace(CELL, (c) => (keep[k++] ? c : "")); });
  return baseGrid(cols.filter((_, i) => keep[i]), out, foot);
}
import { grid as baseGrid, item, sub } from "../report/docs";
import { amt, cnt, withUnit, wonT } from "../calc/money";

const reportNo = (r: Report, d: string) => docNo("업무", d, `${r.kind[0]!.toUpperCase()}${r.version > 1 ? `-${r.version}판` : ""}`);
const rows = (ls: Line[]) => ls.map((l, i) => `<tr><td class="n">${i + 1}</td><td>${esc(l.text).replace(/\n/g, "<br>")}</td></tr>`);
const listTable = (ls: Line[], empty: string) => (ls.length ? grid(["번호", "내용"], rows(ls)) : `<p class="plain">${empty}</p>`);


// 줄 문장 → 표 칸. 「12. 3. [꼬리표] 제목 — 이름: 값 — …」 꼴(자동 문장과 같은 꼴로 고친 문장도). 이름이 없는 조각은 rest.
const ALIAS: Record<string, string> = { "발견": "문제", "기존 상황": "문제", "내 판단·조치": "조치", "확인된 결과": "결과", "후속 결과": "결과", "수치": "전→후", "경영진 결정": "대표 결정", "필요한 결정": "결재 요청", "경영진 결정 필요": "결재 요청" };
export interface Parsed { date: string; tags: string[]; title: string; f: Record<string, string[]>; rest: string[]; segs: { name: string | null; raw: string }[] }
/** 표에서 쓰지 않는 조각(이름 없는 것 + 표가 모르는 「이름: 값」)을 원래 순서대로. 글이 사라지지 않게(검토 2026-11-30). */
const extra = (q: Parsed, used: string[]) => q.segs.filter((x) => !x.name || !used.includes(x.name)).map((x) => esc(x.raw)).join("<br>");
export function parse(text: string): Parsed {
  let t = text.trim(), date = "";
  const dm = /^(\d{1,2}\. \d{1,2}\.(?: ~ \d{1,2}\. \d{1,2}\.)?)\s+/.exec(t);
  if (dm) { date = dm[1]!; t = t.slice(dm[0].length); }
  const tags: string[] = [];
  // 꼬리표는 자동 문장이 붙이는 것(분야·상태·효과·기한)만. 제목의 「[긴급]」 같은 글은 제목에 남긴다(검토 다-9).
  for (let m = /^\[([^\]]*)\]\s*/.exec(t); m && isTag(m[1]!); m = /^\[([^\]]*)\]\s*/.exec(t)) { tags.push(m[1]!); t = t.slice(m[0].length); }
  const segs = t.split(/ — |\n/), title = (segs.shift() ?? "").trim();
  const f: Record<string, string[]> = {}, rest: string[] = [], all: Parsed["segs"] = [];
  for (const sg of segs) {
    const k = /^([^:]{1,12}):\s*([\s\S]*)$/.exec(sg.trim());
    if (k) { const name = ALIAS[k[1]!.trim()] ?? k[1]!.trim(); (f[name] ??= []).push(k[2]!.trim()); all.push({ name, raw: sg.trim() }); }
    else if (sg.trim()) { rest.push(sg.trim()); all.push({ name: null, raw: sg.trim() }); }
  }
  return { date, tags, title, f, rest, segs: all };
}
const TAG_WORDS = new Set<string>([...AREAS, ...Object.values(STATE_LABEL), "기한·시간"]);
const isTag = (x: string) => TAG_WORDS.has(x) || x.startsWith("기타: ") || Object.values(IMPACT_TITLE).some((v) => x === v || x.startsWith(`${v} · `));
const lab = (name: string, xs?: string[]) => (xs?.length ? xs.map((x) => `<div>${name ? `<b>${esc(name)}</b> ` : ""}${esc(x)}</div>`).join("") : "");
/** 문장 속 이름 → 육하원칙 칸. 여기 없는 이름은 「어떻게」. */
type WorkCell = "언제" | "누가" | "어느 건" | "왜" | "어떻게" | "결과";
const WORK_CELL: Record<string, WorkCell> = {
  횟수: "언제", 역할: "누가", 프로젝트: "어느 건", 범위: "어느 건",
  문제: "왜", 계기: "왜", "대표 지시": "왜", "예정돼 있던 사실": "왜", 사유: "왜",
  결과: "결과", 금액: "결과", 효과: "결과", "전→후": "결과", "대표 결정": "결과", 근거: "결과", "남은 일": "결과", "다음 조치": "결과", "결과 확인일": "결과",
};
/** 칸 제목과 같은 뜻이라 이름을 되풀이하지 않는 것. */
const PLAIN = new Set(["횟수", "역할", "프로젝트", "범위", "문제", "계기", "사유", "조치", "결과"]);
const PRI: Record<string, string> = { "결과 확인": "완료", "끝냄": "종료", "진행함": "진행", "기록 없음": "기록 없음" };
/** 자체 수행 업무를 대표가 물었을 때의 상태 글(업무 표·자체 수행 표가 함께 씀). */
const askedText = (did: string, asked: string) => `${md(did)} 처리, ${md(asked)} 대표 문의 때 이미 ${asked >= did ? "완료" : "진행 중"}`;
const monthRange = (ym: string): [string, string] => { const pp = periodOf("month", `${ym}-01`); return [pp.start, pp.end]; };

/** first = 월간·연간 1쪽에 실은 것(고르는 칸이 읽는다). html = 화면·인쇄용 문서(확정본은 얼린 문서 그대로). detail = 월간·연간의 날짜별 내역 등 본인 화면에만 보이는 것(예전 확정본은 붙임이 문서 안에 있어 비운다). */
export interface Paper { html: string; detail: string; first?: FirstPage }
export function reportPaper(r: Report, wl: Worklog, today: string): Paper {
  // 확정한 문서는 얼린 그대로, 날짜별 내역은 지금 일지로 새로 만든 줄(집계와 줄이 같은 일지를 보게, 코드 검토 2026-12-27).
  if (r.confirmed) return { html: r.confirmed.html, detail: r.confirmed.html.includes("wl-attach") ? "" : build(freshReport({ ...r, confirmed: undefined }, wl, r.generatedAt), wl, today, false).detail };
  return build(r, wl, today, true);
}
export const reportHtml = (r: Report, wl: Worklog, today: string): string => reportPaper(r, wl, today).html;
export const buildHtml = (r: Report, wl: Worklog, today: string, draft: boolean): string => build(r, wl, today, draft).html;
export const detailHtml = (r: Report, wl: Worklog, today: string): string => reportPaper(r, wl, today).detail;

/** 업무 줄: w: 이 기간 업무, s: 연간에 실은 업무, l: 지난 보고 뒤 확인된 결과(검토 결정 라-1). a: 는 예전 초안의 줄. */
const isWork = (k: string) => /^(w|s|l|a|e|g):/.test(k);
const DATED = /^\d{1,2}\. \d{1,2}\. (?:시작|진행|완료)$/;
/** 고친 문장에서 바뀐 칸만 읽는다(안 바뀐 칸은 첫 장의 자동 글 그대로). */
function saidLine(l: Line): SaidLine {
  const q = parse(l.text), was = parse(l.auto), segs = (p: Parsed) => p.segs.map((x) => x.raw).join("\n");
  const how = q.segs.filter((x) => !x.name || x.name === "조치" || x.name === "결과" || DATED.test(x.name)).map((x) => (x.name ? x.raw.slice(x.raw.indexOf(":") + 1).trim() : x.raw)).join(", ");
  const next = q.f["다음 조치"]?.[0]?.split(" · ")[0];
  return { line: l.item.key, ...(q.title !== was.title ? { title: q.title } : {}), ...(segs(q) !== segs(was) ? { how, ...(next && next !== was.f["다음 조치"]?.[0]?.split(" · ")[0] ? { next } : {}) } : {}) };
}
/** 첫 장의 계산: 장부·승인 사실과, 이 보고서에서 뺀 줄·고친 줄(보이는 줄이 이긴다)을 그대로 따른다. 업무 고르기 목록도 이것을 쓴다. */
export function buildPage(r: Report, wl: Worklog, today: string) {
  const lg = getLedger(), pr = getPayReviews(), projs = getProjReviews(), inP = (d: string) => d >= r.start && d <= r.end;
  const byDay = (xs: string[]) => { const m: Record<string, number> = {}; for (const d of xs) if (inP(d)) m[d] = (m[d] ?? 0) + 1; return Object.keys(m).length ? m : undefined; };
  const extra: Extra = { 전표: byDay((lg?.vouchers ?? []).map((v) => v.inserted)), "관리팀 승인": byDay(pr ? approvalDates(pr, wl.payApproved) : []), "프로젝트 수익 확인": projs ? projectsByDay(projs, wl.projSeen, inP) : undefined };
  const said: Said = new Map(), xs = lines(r).filter((l) => isWork(l.item.key) || l.item.key.startsWith("o:"));
  for (const hidden of [true, false]) for (const l of xs) if (l.hidden === hidden) for (const id of l.item.key.startsWith("o:") ? [l.item.key] : l.item.refs.length ? l.item.refs : [l.item.key.slice(2)])
    if (hidden) said.set(id, null); else if (l.state === "고침" || l.state === "원본 바뀜") said.set(id, saidLine(l)); else said.delete(id);
  // 진행 중 줄로만 실린 업무(연간)를 빼면 그 일지도 뺀 것이다: 자기 업무 줄이 있는 일지는 그 줄을 따른다.
  const own = new Set(xs.filter((l) => !l.item.key.startsWith("o:")).flatMap((l) => l.item.refs));
  for (const l of xs) if (l.hidden && l.item.key.startsWith("o:")) for (const id of l.item.refs) if (!own.has(id)) said.set(id, null);
  // 기한 판정 기준일: 지난 기간이면 끝난 다음 날(마지막 날이 기한인 회차도 판정되게, 검토 2026-11-30).
  const shown = shownIn(wl, r.kind, r.start).entries;
  const page = rolePage(wl, r.start, r.end, { today: today <= r.end ? today : addDays(r.end, 1), picks: r.dutyPicks, shown, extra, said });
  return { page, days: r.kind === "day" ? dayRows(wl, lg, r.start, { said, extra, shown }) : undefined };
}

/** 월간·연간의 「주요 업무」: 1쪽이 찰 때까지(pagefit.ts). 자리가 남으면 칸마다 더 길게 싣는다. 실을 업무는 연간이면 보고서 줄의 차례(draft.ts yearWorks 한 곳), 월간이면 직접 고른 업무 다음에 mainOrder 차례로 고르고(둘 다 직접 고른 업무, 직접 고친 줄이 먼저), 고른 뒤 업무 구분끼리 묶어 놓는다.
 *  끝난 업무로 차지 않으면 진행 중인 업무(이 기간에 적은 것, 그다음 앞에서 이어지기만 한 것)로, 그래도 남으면 늘 하던 업무로 채운다. 실을 업무가 하나도 없으면 장부 전표 같은 처리 내역(사용자 2026-12-27 「모든 업무가 진행중이어도 1쪽이 비면 안되는데?」).
 *  주요 과제(초안이 묶은 것)과 업무 줄의 자리도 여기 한 곳에서 나눈다(사용자 카드 2026-12-28 「체크하면 1쪽에 먼저」): 사람이 정한 업무(체크 → 직접 고친 줄)의 자리를 먼저 떼고 남는 자리에 주요 과제를, 그래도 남는 자리에 시스템이 고른 업무를 싣는다.
 *  주요 과제에 묶인 업무는 그 주요 과제가 1쪽에 실릴 때만 줄로 되풀이하지 않는다. 자리가 없어 밀린 주요 과제의 업무는 다른 업무와 똑같이 다룬다. 무엇을 실었는지(first)는 고르는 칸이 그대로 읽는다. */
function mainPlan(r: Report, wl: Worklog, page: RolePage, ls: Line[], left: number, big: readonly { name: string; ids: string[]; h: number }[]): MainPlan {
  // 고르는 데는 기간 끝까지의 기록만 쓴다(뒤에 확인한 결과의 금액·효과를 보지 않는다). 연간의 업무 줄(draft.ts works)과 같다.
  const by = new Map(asOf(wl, r.end).entries.map((e) => [e.id, e])), going = new Map(page.ongoing.map((x) => [x.key, x])), id = (l: Line) => l.item.key.slice(2), { byKey: threads, keys } = threadIndex(wl);
  // 진행 중 줄·처리 현황과 같은 업무 열쇠로 견준다: 늦게 확인된 결과 줄(l:)과 예전에 고른 열쇠는 일지 하나라 그 일지가 든 줄기로.
  const matter = (k: string) => (threads.has(k) ? k : keys.get(k.replace(/^e:/, "")) ?? k), goingOf = (l: Line) => going.get(matter(id(l)));
  const own = new Set(ls.filter((l) => !l.item.key.startsWith("l:")).map(id));
  const all = ls.filter((l) => !l.item.key.startsWith("l:") || !own.has(id(l))).map((l): MainWork & { l: Line } => ({ l, title: parse(l.text).title, entries: l.item.refs.flatMap((x) => by.get(x) ?? []), before: threads.get(id(l))?.entries.flatMap((e) => by.get(e.id) ?? []) }));
  const open = (x: { l: Line }) => !!goingOf(x.l);
  const ids = [0, 1].flatMap((i) => DUTIES.flatMap((d) => r.dutyPicks?.[d]?.[i] ?? [])), picked = [...new Set(ids.flatMap((x) => all.find((w) => w.l.item.refs.includes(x)) ?? []))];
  const cut = (x: string, n: number, l: Level) => brief(x, n * l), here = new Set([...all.map((x) => id(x.l)), ...(r.pickOff ?? [])].map(matter));
  const fixed = (l: Line) => l.state === "고침" || l.state === "원본 바뀜";
  // tier: 0 직접 체크한 업무, 1 직접 고친 줄, 2 시스템이 고르는 업무.
  type Cand = { key?: string; refs: readonly string[]; tier: 0 | 1 | 2; last?: boolean; row: (l: Level) => MainRow };
  // 늘 하던 업무는 이어지기만 한 업무보다도 뒤에(직접 고르거나 고친 줄은 제자리).
  const chosen = new Set(r.kind === "year" ? r.picks?.map(matter) : picked.map((x) => matter(id(x.l)))), usual = (x: MainWork) => mainWhy(x, wl, r.end).tier === "되풀이";
  const cand = new Map(all.map((x) => { const key = matter(id(x.l)), tier = chosen.has(key) ? 0 : fixed(x.l) ? 1 : 2; return [x, { key, refs: x.l.item.refs, tier, last: tier === 2 && usual(x), row: (l) => mainRow(x, goingOf(x.l)?.duty ?? mainDuty(x, wl), l, goingOf(x.l)) } as Cand]; }));
  // 앞에서 이어지기만 한 업무와 처리 내역은 업무 줄이 없어 2쪽과 같은 계산(rolepage.ts)의 글을 쓴다. 연간에서 뺀 업무는 여기서도 싣지 않는다(처리 내역은 업무를 묶은 글이라 뺀 업무가 있으면 통째로).
  const none = r.kind === "year" && !!r.pickOff?.length && !ls.length;
  const before = none ? [] : page.ongoing.filter((x) => !here.has(x.key) && !x.entries.some((e) => e.date >= r.start)).map((x): Cand => ({ key: x.key, refs: x.entries.map((e) => e.id), tier: 2, last: usual({ title: x.title, entries: [], before: x.entries.flatMap((e) => by.get(e.id) ?? []) }), row: (l) => ({ duty: x.duty, what: x.own.title ? x.title : clip(x.title, 30 * l), why: "", how: x.own.how ? x.how : cut(x.how, 48, l), result: GOING }) }));
  const acts = none || r.pickOff?.length || ls.length || before.length ? [] : page.done.map((x): Cand => ({ refs: [], tier: 2, row: (l) => ({ duty: x.duty, what: clip(x.title, 30 * l), why: "", how: cut(x.how, 48, l), result: "" }) }));
  /** 줄로 실을 수 있는 업무의 차례: 실은 주요 과제(on)에 든 업무는 뺀다. 볼 줄 수를 줄일 때도 체크한 업무와 고친 줄이 먼저(시스템 차례로 뒤에 있다고 빠지지 않게). */
  const orderOf = (on: readonly number[]) => {
    const inBig = new Set(on.flatMap((i) => big[i]!.ids)), out = (refs: readonly string[]) => !refs.some((x) => inBig.has(x)), free = all.filter((x) => out(x.l.item.refs)), mine = picked.filter((x) => free.includes(x));
    const xs = r.kind === "year" ? free : [...mine, ...mainOrder(free.filter((x) => !mine.includes(x)), wl, r.end, { after: mine, going: open })];
    const line = [...xs.map((x) => cand.get(x)!), ...before.filter((x) => out(x.refs))], order = [...line.filter((x) => !x.last), ...line.filter((x) => x.last), ...acts];
    const near = new Set([0, 1, 2].flatMap((n) => order.filter((x) => x.tier === n)).slice(0, MAIN_MAX));
    return order.filter((x) => near.has(x));
  };
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0), tall = new Map<Cand, number>(), h = (x: Cand) => { let n = tall.get(x); if (n === undefined) tall.set(x, n = mainHeight(x.row(1))); return n; };
  // ① 주요 과제의 차례: 사람이 정한 업무가 든 주요 과제부터. 하나는 꼭 싣고, 다 못 실으면 「외 N건」 한 줄도 자리를 쓴다.
  const over = H2 + HEADROW, man = [...cand.values()], tierOf = big.map((t) => { const has = new Set(t.ids); return Math.min(2, ...man.filter((x) => x.tier < 2 && x.refs.some((e) => has.has(e))).map((x) => x.tier)); });
  const lead = tierOf.indexOf(Math.min(...tierOf)), most = left - over - (big[lead]?.h ?? 0) - (big.length > 1 ? MORE_H : 0);
  /** ② 사람이 정한 업무 줄에 떼어 둘 높이(제목까지). 많아도 절반까지, 첫 줄은 절반보다 길어도 주요 과제 하나와 함께 들어가면 싣는다. 들어갈 줄이 없으면 떼지 않는다. */
  const claim = (ws: Cand[]) => {
    const mine = ws.filter((x) => x.tier < 2), hs = mine.map(h), tiers = mine.map((x) => x.tier), half = left / 2 - over;
    let on = fitPick(hs, half, tiers); if (sum(on.map((i) => hs[i]!)) > most) on = fitPick(hs, Math.min(half, most), tiers, false);
    return on.length ? over + sum(on.map((i) => hs[i]!)) : 0;
  };
  /** ③ 떼고 남은 자리에 주요 과제를 싣는다. 주요 과제가 밀리면 그 안의 체크한 업무가 줄로 나오므로 다시 뗀다(밀린 주요 과제는 되돌아오지 않아 늘 끝난다). */
  let top = big.map((_, i) => i), ws = orderOf(top);
  for (;;) {
    const room = left - claim(ws), cost = (on: number[]) => sum(on.map((i) => big[i]!.h)) + (on.length < big.length ? MORE_H : 0);
    if (!top.length || cost(top) <= room) break;
    const next = fitPick(top.map((i) => big[i]!.h), room - MORE_H, top.map((i) => tierOf[i]!)).map((n) => top[n]!);
    if (next.length === top.length) break;
    top = next; ws = orderOf(top);
  }
  // ④ 남는 자리를 업무 줄로 채운다. 주요 과제 아래에 시스템이 고른 업무뿐이면 자리가 얼마 안 남았을 때는 표를 따로 두지 않는다.
  const rest = left - sum(top.map((i) => big[i]!.h)) - (top.length < big.length ? MORE_H : 0), room = big.length ? rest - over : left - HEADROW;
  const fit = fitPick(ws.map(h), room, ws.map((x) => x.tier), !big.length).map((i) => ws[i]!), on = big.length && rest <= H2 + 110 && !fit.some((x) => x.tier < 2) ? [] : fit;
  const level = fitLevel((l) => sum(on.map((x) => mainHeight(x.row(l)))), room), inTop = new Map(top.flatMap((i) => big[i]!.ids.map((x) => [x, big[i]!.name] as const)));
  return { on: top, rows: on.map((x) => x.row(level)).sort((a, b) => DUTIES.indexOf(a.duty) - DUTIES.indexOf(b.duty)), first: { auto: new Set(on.flatMap((x) => (x.tier && x.key ? [x.key] : []))), big: inTop } };
}
/** 진행 중인 업무의 결과 칸: 끝난 일로 읽히지 않게 앞에 적는다. */
const GOING = "진행 중", goingResult = (x: string) => (!x ? GOING : /^진행 중(?=$|[ ,.(])/.test(x) ? x : `${GOING} (${x})`);
/** 주요 업무에 싣지 않는 조각: 날짜·횟수처럼 날짜별 내역에서 볼 것. */
const NOT_MAIN = new Set(["이전", "대표 보고", "처리량", "근거", "남은 일", "다음 조치", "결과 확인일"]), STEP_ONLY = /^(?:\d{1,2}\. \d{1,2}\. (?:시작|진행|완료)|중간: .*)$/;
/** 칸에 들어갈 만큼만: 같은 말은 한 번, 조각(쉼표·쌍반점)째 싣는다. 뺀 조각이 있으면 말줄임표. 금액이 든 조각은 자르지도 빼지도 않는다(코드 검토 2026-12-27). */
function brief(s: string, max: number): string {
  const xs = [...new Set(s.split(/[,;] /))], money = (x: string) => /\d[만억천]*원/.test(x), room = max - xs.filter(money).reduce((n, x) => n + x.length + 2, 0), on: string[] = [];
  let n = 0, full = false;
  for (const x of xs) {
    if (money(x)) { on.push(x); continue; }
    if (full) continue;
    if (n && n + x.length + 2 > room) { full = true; continue; }
    on.push(n ? x : clip(x, Math.max(room, 12))); n += x.length + 2;
    if (on.at(-1)!.endsWith("…")) full = true;
  }
  const out = on.map((x, i) => (i < on.length - 1 ? x.replace(/\.$/, "") : x)).join(", ");
  return on.length < xs.length && !out.endsWith("…") ? `${out.replace(/[.\s]+$/, "")}…` : out;
}
/** 이어진 일의 조치마다 붙는 역할 꼬리표(draft.ts workLine). */
const ROLE_TAG = new RegExp(`\\((?:${ROLES.map((x) => ROLE_NAME[x]).join("|")})\\)(?=$|[,;] )`, "g");
/** 업무 줄 → 주요 업무 한 줄. going = 진행 중 줄(그 줄에서 제목을 고쳤으면 여기도 고친 제목). 자동 문장은 단계(level)만큼 줄이고, 직접 고친 문장은 적은 그대로(고치며 새로 적은 조각은 이름까지). */
function mainRow({ l, entries }: MainWork & { l: Line }, duty: MainRow["duty"], level: Level, going?: OngoingRow): MainRow {
  const q = parse(l.text), auto = l.state === "자동" || l.state === "새 항목", was = new Set(auto ? [] : parse(l.auto).segs.map((x) => x.raw)), short = (x: string, n: number) => (auto ? brief(x, n * level) : x);
  const made = (raw: string) => auto || was.has(raw), sure = entries.flatMap((e) => (e.detail?.result?.trim() ? [` (${confirmedText(e.detail)})`] : []));
  const of = (c: WorkCell) => join(q.segs.filter((x) => !(made(x.raw) && ((x.name && NOT_MAIN.has(x.name)) || STEP_ONLY.test(x.raw))) && ((x.name && WORK_CELL[x.name]) || "어떻게") === c)
    .map((x) => (x.name && (made(x.raw) || PLAIN.has(x.name) || DATED.test(x.name)) ? x.raw.slice(x.raw.indexOf(":") + 1).trim() : x.raw)));
  // 언제·누가 확인했는지는 날짜별 내역에서 본다: 시스템이 붙인 글만 정확히 뺀다(적은 글의 괄호는 그대로).
  const result = of("결과"), plain = auto ? sure.reduce((t, x) => t.replaceAll(x, ""), result.replace(/앞의 \S+건 생략; /, "")) : result;
  return { duty, what: !auto ? q.title : going?.own.title ? going.title : clip(q.title, 30 * level), why: short(of("왜"), 46), how: short(auto ? of("어떻게").replace(ROLE_TAG, "") : of("어떻게"), 48), result: going ? goingResult(short(plain, 26)) : short(plain, 26) };
}
/** 월간·연간 문서: 세는 것과 초안을 모아 briefDoc.ts 에 넘긴다. 이 보고서에서 뺀 줄의 일지는 건수와 주요 과제에서도 뺀다. 확인하지 않은 초안은 화면에만 보이고 확정본(draft 아님)에는 들어가지 않는다. */
function readable(r: Report & { kind: ReportKind }, wl: Worklog, page: RolePage, work: Line[], head: { title: string; no: string; written: string; period: string; dayOff: string; draft: boolean }) {
  const kind = r.kind as "month" | "year", all = lines(r).filter((l) => isWork(l.item.key)), kept = new Set(all.filter((l) => !l.hidden).flatMap((l) => l.item.refs));
  const facts = periodFacts(wl, kind, r.start, r.end, new Set(all.filter((l) => l.hidden).flatMap((l) => l.item.refs).filter((id) => !kept.has(id))));
  const dg = digestOf(r), live = dg && !dg.off && (head.draft || dg.ok) ? liveDigest(dg, facts.entries) : null;
  return briefDoc({ ...head, kind, start: r.start, end: r.end, who: `${esc(whoText(wl.paper?.from, "from"))} / ${esc(whoText(wl.paper?.to, "to"))}`, dept: wl.paper?.from?.dept, facts, page, ledger: getLedger(), live, sure: !!dg?.ok,
    main: (left, big) => mainPlan(r, wl, page, work, left, big) });
}
function build(r: Report, wl0: Worklog, today: string, draft: boolean): Paper {
  const wl = forReport(wl0);
  const p = aggregate(wl, r.kind, r.start, r.end);
  // 이 문서 안에서만 필요할 때 앞 기간을 한 번 집계한다.
  let prev: Period | undefined;
  const previous = () => {
    const { start, end } = prevPeriod(p.kind, p.start);
    return prev ??= aggregate(wl, p.kind, start, end);
  };
  const allLines = lines(r);
  const ls = allLines.filter((l) => !l.hidden);
  const sec = (...ss: string[]) => ls.filter((l) => ss.includes(l.item.sec));
  const work = ls.filter((l) => isWork(l.item.key));
  const shown = new Set(work.flatMap((l) => l.item.refs));
  // 기한 판정 기준일: 지난 기간이면 끝난 다음 날(마지막 날이 기한인 회차도 판정되게, 검토 2026-11-30).
  const kAsOf = today <= r.end ? today : addDays(r.end, 1);
  const kept = keptRows(wl, r.start, r.end, kAsOf);
  const unitBy = new Map(units(wl).map((u) => [u.key, u]));
  const inShown = (u: Unit | undefined) => !!u?.entries.some((e) => shown.has(e.id));
  const saved = moneyKept([...p.achievements, ...p.late].filter(inShown), r.end);
  // 받아 온 돈·줄어든 세금·비용: 이 기간에 확정된 금액만 합계(결정 금액은 따로).
  const mi = moneyIn(wl, r.start, r.end);
  const miSum = MONEY_IN.map((t) => ({ t, sum: mi.rows.filter((x) => x.type === t).reduce((a, x) => a + x.amount, 0), n: mi.rows.filter((x) => x.type === t).length })).filter((x) => x.n);
  const miLine = miSum.map((x) => `${IMPACT_TITLE[x.t]} 확정 ${wonT(x.sum)}`).join(", ");
  // 자체 수행 업무(시작 계기 「스스로」, 사용자 2026-11-30): 날짜를 나란히, 판단 문구 없이. 없으면 절을 만들지 않는다.
  const aheadAll = aheadRows(wl, r.start, r.end);
  // 업무 표에 든 것은 그 줄에서 보이고 따로 싣지 않는다(한 일은 한 번만).
  const askedBy = new Map(aheadAll.filter((x) => x.asked).flatMap((x) => (unitBy.get(x.key)?.entries.map((e) => e.id) ?? [x.key.slice(2)]).map((id) => [id, askedText(x.did, x.asked!)] as const)));
  const ahead = aheadAll.filter((x) => !(unitBy.has(x.key) ? inShown(unitBy.get(x.key)) : shown.has(x.key.slice(2))));
  const d2 = (x: string) => md(x);
  const moneyHtml = () => {
    const kept = saved ? `<p class="note">오지급 방지: 지급 전에 바로잡은 금액 ${wonT(saved.sum)}</p>` : "";
    if (!mi.rows.length) return kept;   // 확정 금액이 없으면 절을 만들지 않는다(결정 금액은 업무 표 「결과」 칸에 이미 있음)
    const tbl = grid(["일자", "업무", "구분", "확정 금액|n", "근거"], mi.rows.map((x) => `<tr><td class="d">${md(x.date)}</td><td>${esc(x.title)}</td><td class="d">${IMPACT_TITLE[x.type]}</td><td class="n">${amt(x.amount)}</td><td>${esc(x.basis)}</td></tr>`));
    const dec = mi.decided.length ? `<p class="note">결정·미확정(미입금·신고 전 예상, 합계 제외): ${mi.decided.map((x) => `${esc(x.title)} ${wonT(x.amount)}${x.rest ? "(일부 확정 뒤 남은 금액)" : ""}`).join(", ")}</p>` : "";
    return sub(0, `지원금 수령·세액·비용 감면(확정)${miLine ? ` — ${miLine}` : ""}`, tbl + `<p class="note">확정 금액은 입금 전표·세금 신고 등 근거 번호가 있는 것만, 결과 확인일(들어오거나 반영된 날) 기간에 셉니다. 연간 환산하지 않습니다.</p>` + dec) + kept;
  };
  // 기간 이름: 오늘이 든 기간만 「이번 주·이번 달·올해」, 지난 기간은 그 기간 이름(1월에 쓰는 작년 보고, 연도 넘어갈 때 점검 #11).
  const word = periodWord(r.kind, r.start, r.end, today);
  // 장부 전표(사용자 2026-11-30): 분개장 입력일 기준 건수.
  const lg = getLedger(), lc = lg ? ledgerCount(lg, r.start, r.end) : null;
  const lgNote = lg ? "분개장 입력일 기준, 전표일자+전표번호 1건, 결산·잉여금 전표 제외" : "";   // 언제 받은 장부인지는 화면에서만(ledgerCutNote)

  const pr = getPayReviews(), pc = pr ? payReviewCount(pr, r.start, r.end, wl.payApproved) : null;
  const prNote = pr ? "승인 확인일 기준, 삭제 건 뺌" : "";
  const { page, days } = buildPage(r, wl, today);
  const dayOff = r.kind === "week" || r.kind === "month" ? dayOffLine(wl, r.start, r.end, actsByDay(page)) : "";
  const title = `${KIND_LABEL[r.kind]} 업무 보고`, docNo = reportNo(r, r.kind === "day" ? r.start : today), period = paperPeriod(r.kind, r.start, r.end), onePage = r.kind === "month" || r.kind === "year";
  const brief = r.kind === "month" || r.kind === "year" ? readable(r, wl, page, work, { title: `${periodLabel(r.kind, r.start, r.end)} ${title}`, no: docNo, written: today, period: `${dottedDate(r.start)} ~ ${md(today >= r.start && today < r.end ? today : r.end)}`, dayOff, draft }) : null;
  const first = brief ? brief.html : docHead(wl, { title, no: docNo, written: today, period, dayOff, draft }) + firstPage(page, r.kind, r.start, days);

  const body: string[] = [];
  let no = 0;
  const KO = "가나다라마바사아자차카타파하";
  const add = (title: string, html: string) => { if (!html) return; let k = 0; body.push(item(++no, title, html.replace(/<span class="ko">[^<]*\.<\/span>/g, () => `<span class="ko">${KO[k++] ?? k}.</span>`))); };
  const check = () => {
    const pc = priorityCheck(wl, p);
    if (!pc.length) return "";
    return sub(9, `지난 ${r.kind === "week" ? "주" : "달"} 계획 진행 결과`, grid(["업무", "결과"], pc.map((x) => `<tr><td>${esc(x.title)}</td><td>${PRI[x.result] ?? x.result}</td></tr>`)));
  };
  /** 업무 표(육하원칙): 문장의 「이름: 값」을 칸으로. 이름이 없거나 처음 보는 이름은 「어떻게」에 그대로(글이 사라지지 않게). 안 적은 칸은 「—」. */
  const workTable = (xs: Line[]) => {
    if (!xs.length) return "";
    const shownUnits = [...p.achievements, ...p.late].filter((u) => u.entries.some((e) => xs.some((l) => l.item.refs.includes(e.id))));
    return `<div class="wl-work">` + baseGrid(["언제", "누가", "어느 건", "무엇을", "왜", "어떻게", "결과"], xs.map((l) => {
      const q = parse(l.text), cell: Record<WorkCell, string[]> = { 언제: [], 누가: [], "어느 건": [], 왜: [], 어떻게: [], 결과: [] };
      for (const x of q.segs) {
        const c = (x.name && WORK_CELL[x.name]) || "어떻게", v = x.name ? x.raw.slice(x.raw.indexOf(":") + 1).trim() : x.raw;
        cell[c].push(`<div>${x.name && !PLAIN.has(x.name) ? `<b>${esc(x.raw.slice(0, x.raw.indexOf(":")))}</b> ` : ""}${esc(v)}</div>`);
      }
      for (const a of new Set(l.item.refs.map((id) => askedBy.get(id)).filter(Boolean))) cell.결과.push(`<div>${esc(a!)}</div>`);
      // 첫 장과 같은 역할 이름으로(분야 「기타」가 첫 장의 「총무」와 다르게 보이지 않게). 원래 일지를 못 찾으면 문장의 분야.
      const from = wl.entries.find((e) => l.item.refs.includes(e.id)), part = from || /^w:[tc]:/.test(l.item.key) ? dutyOf(from ?? { text: q.title }, wl) : q.tags.find((t) => (AREAS as readonly string[]).includes(t));
      if (part) cell["어느 건"].unshift(`<div>${esc(part)}</div>`);
      const td = (c: WorkCell) => `<td>${cell[c].join("") || "—"}</td>`;
      return `<tr><td>${esc(q.date) || "—"}${cell.언제.join("")}</td>${td("누가")}${td("어느 건")}<td>${esc(q.title)}</td>${td("왜")}${td("어떻게")}${td("결과")}</tr>`;
    })).replace('<table class="grid">', '<table class="grid stack">') + `</div>` + bars(shownUnits, r.end);
  };
  const lateTable = (xs: Line[]) => (xs.length ? sub(2, "지난 보고 뒤 결과가 확인된 업무", workTable(xs)) : "");
  const openTable = (xs: Line[]) => (xs.length ? grid(["상태", "업무", "다음 조치"], xs.map((l) => { const q = parse(l.text); return `<tr><td>${esc(q.tags[0] ?? "—")}</td><td>${esc(q.title)}</td><td>${lab("", q.f["다음 조치"])}${extra(q, ["결재 요청", "다음 조치"])}</td></tr>`; })) : "");
  const kvTable = (xs: Line[], h: [string, string]) => (xs.length ? grid(h, xs.map((l) => { const t = l.text, i = t.search(/: | — /); return `<tr><td>${esc(i > 0 ? t.slice(0, i) : t)}</td><td>${i > 0 ? esc(t.slice(i).replace(/^(: | — )/, "")) : ""}</td></tr>`; })) : "");
  // 자료 받을 곳이 있는 업무(사용자 2026-11-30 결정): 자료가 기한 뒤에 오면 받은 날 + 처리 날수까지면 준수. 탓하는 말은 쓰지 않는다.
  const keptState = (k: (typeof kept)[number]) => (k.waiting ? "자료 대기" : k.kept === null ? "기한 전" : k.kept ? (k.late ? "준수(자료 늦음)" : "준수") : "지연");
  const keptHtml = () => {
    if (!kept.length) return "";
    const src = kept.some((k) => k.source);
    const lates = kept.filter((k) => k.late);
    const note = (lates.length ? `<p class="note">자료 늦음: ${lates.map((k) => `${esc(k.task)} ${md(k.due)} 기한, ${esc(k.source!)} 자료 ${md(k.got!)} 받음 → ${md(k.dueEff!)}까지로 판정`).join("; ")}</p>` : "")
      + (kept.some((k) => k.moved) ? `<p class="note">기한이 주말·공휴일인 회차는 다음 영업일까지로 판정: ${kept.filter((k) => k.moved).map((k) => `${esc(k.task)} ${md(k.due)} → ${md(k.dueEff!)}`).join("; ")}</p>` : "")
      + (kept.some((k) => k.fixed) ? `<p class="note">(고침): 완료를 누른 날 대신 고쳐 적은 처리일로 판정한 회차. 누른 시각은 기록에 그대로 남아 있습니다.</p>` : "");
    // 미리 처리(사용자 2026-11-30): 완료 전에 나눠 한 날(일부 처리)과 기한보다 먼저 끝낸 날수.
    const pre = kept.some((k) => k.parts?.length || (k.done && k.done < (k.dueEff ?? k.due)));
    const preCell = (k: (typeof kept)[number]) => {
      const xs: string[] = [];
      if (k.parts?.length) xs.push(`일부 ${cnt(k.parts.length)}회(${k.parts.map(md).join("·")})${k.partsBeforeGot ? `, 자료 받기 전 ${cnt(k.partsBeforeGot)}회` : ""}`);
      const by = k.done ? Math.round((Date.parse(k.dueEff ?? k.due) - Date.parse(k.done)) / 864e5) : 0;
      if (by > 0 && !k.late) xs.push(`기한 ${by}일 전 완료`);
      return xs.join("<br>") || "—";
    };
    return grid(["업무", "기한", ...(src ? ["자료 받은 날"] : []), "처리일", ...(pre ? ["미리 처리"] : []), "준수 여부"], kept.map((k) => `<tr><td>${esc(k.task)}</td><td class="d">${md(k.due)}</td>${src ? `<td class="d">${k.source ? (k.got ? md(k.got) : "—") : ""}</td>` : ""}<td class="d">${k.done ? `${md(k.done)}${k.fixed ? "(고침)" : ""}` : "미처리"}</td>${pre ? `<td class="sm">${preCell(k)}</td>` : ""}<td>${keptState(k)}</td></tr>`)) + note;
  };
  // 카드 전표 미리 입력(사용자 2026-11-30): 사용 월 n월분을 처리하는 회차 = 「카드 전표」 표시한 반복 업무의 n+1월 회차. 그 회차의 자료 받은 날로 센다.
  const cardRt = new Set((wl.routines ?? []).filter((x) => x.ledger === "card").map((x) => x.id));
  const gotOf = (ym: string) => { const nx = addMonths(ym, 1); return wl.todos.find((t) => !t.deleted && t.fromRoutine && cardRt.has(routineIdOf(t)!) && t.due?.startsWith(nx) && t.gotOn)?.gotOn ?? null; };
  const cardHtml = () => {
    const cs = lg && r.kind !== "year" ? cardByUseMonth(lg, r.start, r.end, gotOf) : [];
    if (!cs.length) return "";
    const g = cs.some((c) => c.got);
    return grid(["사용 월", "카드 전표|n", "사용 월 안 입력|n", ...(g ? ["자료 받기 전 입력|n"] : []), "이 기간 입력|n"], cs.map((c) => `<tr><td>${+c.ym.slice(5, 7)}월분</td><td class="n">${cnt(c.n)}건</td><td class="n">${cnt(c.inMonth)}건</td>${g ? `<td class="n">${c.beforeGot === null ? "—" : `${cnt(c.beforeGot)}건(${md(c.got!)} 받음)`}</td>` : ""}<td class="n">${cnt(c.inPeriod)}건</td></tr>`))
      + `<p class="note">카드 전표: 분개장 외부자료 코드 88, 사용 월 = 전표일자 달, 입력일 기준.${g ? " 자료 받은 날은 「카드 전표」로 표시한 반복 업무의 다음 달 회차에 적은 날." : ""}</p>`;
  };
  const srcLine = (c: { bySrc: { src: string; n: number }[] }) => `자료 출처별: ${c.bySrc.map((x) => `${x.src} ${cnt(x.n)}건`).join(" · ")}(분개장 외부자료 코드 기준${c.bySrc.some((x) => x.src === "기타소득") ? ", 기타소득은 직접 입력 전표 중 적요에 「기타소득…예수」가 있는 것" : ""})`;
  // 영업외 수익(장부, 분개장 부서 코드별): 예전 프로그램처럼 경영관리 등 매출 없는 부서의 영업외 수익(정부지원금·이자 등)을 그 부서로(사용자 2026-12-01).
  const nonOpHtml = () => {
    const ds = lg?.nonOp ? nonOpByDept(lg.nonOp, r.start, r.end) : [];
    if (!ds.length) return "";
    const rows = ds.flatMap((d) => d.accounts.map((a, i) => `<tr>${i === 0 ? `<td rowspan="${d.accounts.length}">${esc(d.name)}</td>` : ""}<td>${esc(a.name)}</td><td class="n">${amt(a.amount)}</td></tr>`));
    const tot = ds.reduce((s, d) => s + d.total, 0);
    return grid(["부서", "계정", "금액|n"], rows, `<tr><td colspan="2">계</td><td class="n">${amt(tot)}</td></tr>`)
      + `<p class="note">위하고 분개장 영업외 수익 계정을 분개장 부서 코드로 나눈 값(장부 그대로, ${word} 전표일자 기준). 회사 영업이익에는 들어가지 않고 세전 이익에 더해집니다.</p>`;
  };
  const ledgerHtml = () => (lc && lc.n ? grid(["전표 유형", "건수|n"], lc.byType.map((x) => `<tr><td>${esc(x.type)}</td><td class="n">${cnt(x.n)}건</td></tr>`), `<tr><td>계</td><td class="n">${cnt(lc.n)}건</td></tr>`) + `<p class="note">${srcLine(lc)}. ${lgNote}.</p>` + cardHtml() : "");
  // 연간: 월별 × 자료 출처(입력일 기준).
  const ledgerYearHtml = () => {
    if (!lg || !lc?.n) return "";
    const ms = Array.from({ length: 12 }, (_, i) => `${r.start.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`).map((ym) => ({ ym, c: ledgerCount(lg, ...monthRange(ym)) })).filter((x) => x.c.n);
    const cols = SRC_ORDER.filter((s) => lc.bySrc.some((x) => x.src === s));
    const cell = (c: ReturnType<typeof ledgerCount>, s: string) => cnt(c.bySrc.find((x) => x.src === s)?.n ?? 0);
    return grid(["월", ...cols.map((c) => `${c}|n`), "계|n"], ms.map(({ ym, c }) => `<tr><td>${+ym.slice(5, 7)}월</td>${cols.map((s) => `<td class="n">${cell(c, s)}</td>`).join("")}<td class="n">${cnt(c.n)}</td></tr>`),
      `<tr><td>계</td>${cols.map((s) => `<td class="n">${cell(lc, s)}</td>`).join("")}<td class="n">${cnt(lc.n)}</td></tr>`) + `<p class="note">단위: 건. 자료 출처는 분개장 외부자료 코드 기준${cols.includes("기타소득") ? "(기타소득은 직접 입력 전표 중 적요에 「기타소득…예수」가 있는 것)" : ""}. ${lgNote}.</p>`;
  };
  const routine = (...parts: ([string, string] | string)[]) => parts.map((x) => (typeof x === "string" ? x : x[1] ? sub(0, x[0], x[1]) : "")).join("");
  // 대표 결정 표: 줄(r:)을 빼면 표에서도 빼고, 고친 문장은 그대로 싣는다(검토 2026-11-30).
  const lineOf = (key: string) => allLines.find((l) => l.item.key === key);
  const decHtml = () => {
    const ds = decisionRows(p).filter((d) => !lineOf(`r:${d.id}`)?.hidden);
    return ds.length ? grid(["결정일", "대표 결정", "관련 업무", "보고 자료"], ds.map((d) => { const l = lineOf(`r:${d.id}`), ed = l && l.state !== "자동" && l.state !== "새 항목";
      return `<tr><td>${md(d.date)}</td><td>${esc(ed ? l!.text.replace(/^대표 결정:\s*/, "") : d.what)}</td><td>${ed ? "" : esc(d.about)}</td><td>${esc(d.mine) || "—"}</td></tr>`; })) : ""; };
  const trig = () => { if (r.kind === "week") return ""; const ts = triggerCounts(wl, p); return ts.length ? `<p class="plain">업무 계기: ${ts.map((t) => `${TRIGGER_NAME[t.trigger as keyof typeof TRIGGER_NAME] ?? t.trigger} ${[t.total ? `${cnt(t.total)}건 중 ${cnt(t.done)}건 완료` : "", t.routine ? `정기 ${cnt(t.routine)}건` : ""].filter(Boolean).join(" · ")}`).join(", ")}</p>` : ""; };
  const metrics = (n: number) => {
    const ms = monthMetrics(wl, periodOf("month", r.end).start, n, kAsOf, lg ? (ym) => ledgerCount(lg, ...monthRange(ym)).n > 0 : undefined);
    if (!ms.length) return "";
    const lgOf = (ym: string) => (lg ? ledgerCount(lg, ...monthRange(ym)).n : null);
    const dl = ms.some((m) => m.dataLate);
    // 입력 소요일(사용자 2026-11-30 「입력 습관」): 전표일자 달 기준 중앙값. 세금계산서·카드만(직접 입력은 성격이 섞여 뺌).
    // 입력 소요일: 계산서·카드, 장부 받은 날까지 다음 달 말일이 지난 달만 — 규칙은 ledger.ts inputLag 한 곳(경영 살핌도 씀).
    const lagOf = (ym: string) => (lg ? inputLag(lg, ym) : []);
    const lagOn = ms.some((m) => lagOf(m.month).length);
    const leadOn = ms.some((m) => m.lead);
    return grid(["월", "월 결산 소요일|n", "재작업|n", "오지급 방지|n", "기한 준수|n", ...(dl ? ["자료 늦음|n"] : []), ...(pr ? ["지급요청 승인|n"] : []), ...(lg ? ["장부 전표|n"] : []), ...(lagOn ? ["입력 소요일|n"] : []), ...(leadOn ? ["할 일 처리 소요일|n"] : [])], ms.map((m) => `<tr><td>${+m.month.slice(5, 7)}월</td><td class="n">${m.closeDays == null ? "—" : `${cnt(m.closeDays)}일`}</td><td class="n">${cnt(m.redo)}건</td><td class="n">${cnt(m.corrected)}건</td><td class="n">${m.keptTotal ? `${cnt(m.kept)}/${cnt(m.keptTotal)}` : "—"}</td>${dl ? `<td class="n">${cnt(m.dataLate)}회</td>` : ""}${pr ? `<td class="n">${cnt(payReviewCount(pr, ...monthRange(m.month), wl.payApproved))}건</td>` : ""}${lg ? `<td class="n">${cnt(lgOf(m.month)!)}건</td>` : ""}${lagOn ? `<td class="n sm">${lagOf(m.month).map((x) => `${x.src === "카드" ? "카드" : "계산서"} ${cnt(x.median)}일`).join("<br>") || "—"}</td>` : ""}${leadOn ? `<td class="n">${(() => { const x = m.lead; return x ? `${leadText(x.median)}(${cnt(x.n)}건)` : "—"; })()}</td>` : ""}</tr>`))
      + `<p class="note">매달 같은 기준으로 셉니다.${lg ? ` 장부 전표: ${lgNote}.` : ""}${lagOn ? " 입력 소요일: 전표일자부터 입력일까지 날수의 중앙값(그 달 전표일자 기준, 다음 달 말일이 지난 달만)." : ""}${pr ? ` 지급요청 승인: ${prNote}.` : ""}${leadOn ? " 할 일 처리 소요일: 그 달 완료한 할 일의 등록 시각→완료를 누른 시각 중앙값(정기 업무는 자료 받은 날→완료, 자료 받을 곳이 없는 정기 업무와 기한을 정해 둔 할 일은 뺌)." : ""}</p>`;
  };
  const aheadHtml = () => (ahead.length ? grid(["처리일", "업무", "대표 보고일", "진행 상태"], ahead.map((x) =>
    `<tr><td class="d">${d2(x.did)}</td><td>${esc(x.what)}</td><td class="d">${x.told ? d2(x.told) : "—"}</td><td>${x.asked ? askedText(x.did, x.asked) : esc(STATE_LABEL[x.state] ?? x.state)}</td></tr>`)) : "");
  // 근거 메일(사용자 2026-12-01): 대표가 메일을 열 수 없으니 적어 둔 날짜·상대·제목·요지를 표로. 메일 주소는 싣지 않는다.
  const mailHtml = () => {
    const ms = p.entries.flatMap((e) => (e.detail?.evidence ?? []).filter((x) => x.mail).map((x) => ({ m: x.mail!, e }))).sort((a, b) => (a.m.date < b.m.date ? -1 : 1));
    return ms.length ? grid(["날짜", "구분", "상대", "제목", "요지", "관련 업무"], ms.map(({ m, e }) => `<tr><td class="d">${md(m.date)}</td><td>${m.dir}</td><td>${esc(m.who)}</td><td>${esc(m.subject)}</td><td>${esc(m.gist)}</td><td>${esc(e.text)}</td></tr>`)) : "";
  };
  const empty = !ls.length && !p.entries.length && !kept.length && !mi.rows.length && !ahead.length && !(lc && lc.n) && !page.done.length && !page.ongoing.length;
  if (empty && onePage) { /* 월간·연간 문서뿐. 「이 기간 기록 없음」은 briefDoc.ts */ }
  else if (empty) add("이 기간 기록 없음", `<p class="plain">이 기간에 적은 업무일지가 없습니다.</p>`);
  else if (r.kind === "day") { /* 하루치는 첫 장 한 장뿐 */ }
  else if (r.kind === "week") {
    add("주간 업무 내역", workTable(sec("1")) + lateTable(sec("1l")));
    add("확정 금액", moneyHtml());
    add("정기 업무 처리 현황", routine(["기한 준수", keptHtml()], ["장부 전표 처리", ledgerHtml()]));
    add("진행 업무 및 차주 계획", openTable(sec("3")) + check());
    add("근거 메일", mailHtml());
  } else if (r.kind === "month") {
    add("월간 업무 내역", workTable(sec("2").filter((l) => !l.item.key.startsWith("r:"))) + lateTable(sec("2l")));
    add("확정 금액", moneyHtml());
    add("영업외 수익(장부, 부서별)", nonOpHtml());
    add("대표 결정 사항", decHtml());
    add("분야별 업무", kvTable(sec("1"), ["분야", "내용"]));
    add("정기 업무 처리 현황", routine(["기한 준수", keptHtml()], qtyHtml(p, previous, word), ["장부 전표 처리", ledgerHtml()], redoHtml(p, previous, word, allLines)) + trig());
    add("월별 관리 지표", metrics(6));
    add("차월 중점 관리", openTable(sec("5")) + check());
    add("근거 메일", mailHtml());
  } else {
    const yg = yearGrid(wl, r.start.slice(0, 4), kAsOf);
    add("연간 업무 내역", workTable(sec("2")));
    add("확정 금액", moneyHtml());
    add("영업외 수익(장부, 부서별)", nonOpHtml());
    add("대표 결정 사항", decHtml());
    add("담당 업무 범위", kvTable(sec("1"), ["분야", "내용"]) + trig());
    add("자체 수행 업무", aheadHtml());
    add("정기 업무 기한 준수(월별)", yg.length ? grid(["업무", ...Array.from({ length: 12 }, (_, i) => `${i + 1}`)], yg.map((g) => `<tr><td>${esc(g.task)}</td>${g.months.map((m) => `<td class="c">${m}</td>`).join("")}</tr>`)) + `<p class="note">● 모두 기한 내 · ○ 지연 회차 있음 · 빈칸 기록 없음</p>` : "");
    add("월별 관리 지표", metrics(12));
    add("장부 전표 처리(월별)", ledgerYearHtml());
    add("처리량·재작업(연 합계)", qtyHtml(p, previous, word) + redoHtml(p, previous, word, allLines));
    add("이월 과제", openTable(sec("4")));
  }
  const inside = onePage ? [] : body;   // 월간·연간의 날짜별 내역은 문서 밖(본인 화면)
  const html = `<article class="doc kdoc wl-doc">
${first}
${inside.length && !empty ? `<p class="wl-enc"><b>붙임</b> 업무 처리 ${/ 업무 내역</.test(body[0]!) ? "내역(날짜별)" : "현황"} 1부</p>\n<h2 class="wl-attach">붙임</h2>` : ""}
${inside.join("\n")}
</article>`;
  return { html, detail: onePage && body.length ? `<article class="doc kdoc wl-doc">${body.join("\n")}</article>` : "", ...(brief ? { first: brief.first } : {}) };
}

/** 지급 전에 바로잡은 금액: 「돈을 지킴」 업무의 원자료 금액 합(절감·수익으로 부르지 않음). */
function moneyKept(us: Unit[], end: string) {
  const xs = us.map((u) => impactOf(u, end)).filter((x) => x?.type === "돈을 지킴" && x.amount != null);
  return xs.length ? { sum: xs.reduce((a, x) => a + x!.amount!, 0), own: xs.filter((x) => !x!.basis?.trim()).length } : null;
}
/** 전후 값이 둘 다 있을 때만 흑백 막대 두 개(가-8). */
function bars(us: Unit[], end: string): string {
  const ms = us.flatMap((u) => story(u, end).metricsRaw.filter((m) => m.before != null && m.after != null).map((m) => ({ u, m })));
  if (!ms.length) return "";
  const one = ({ u, m }: { u: Unit; m: Metric }) => {
    const max = Math.max(m.before!, m.after!, 1), w = (v: number) => Math.max(2, Math.round((v / max) * 180));
    return `<figure class="wl-bar"><figcaption>${esc(u.title)} · ${esc(m.name)}</figcaption><svg viewBox="0 0 300 46" width="300" height="46" role="img" aria-label="${esc(m.name)} 전 ${m.before}${esc(m.unit)}, 후 ${m.after}${esc(m.unit)}">
<text x="0" y="15" font-size="${FS}">전</text><rect x="22" y="5" width="${w(m.before!)}" height="13" fill="#888"/><text x="${28 + w(m.before!)}" y="15" font-size="${FS}">${esc(withUnit(m.before!, m.unit))}</text>
<text x="0" y="37" font-size="${FS}">후</text><rect x="22" y="27" width="${w(m.after!)}" height="13" fill="#000"/><text x="${28 + w(m.after!)}" y="37" font-size="${FS}">${esc(withUnit(m.after!, m.unit))}</text></svg></figure>`;
  };
  return sub(7, "전후 비교", `<div class="wl-bars">${ms.map(one).join("")}</div>`);
}

/** 처리량(월간·연간): 같은 항목·단위끼리만. 앞 기간에 같은 항목이 있을 때만 비교 칸을 채운다.
 *  사이트 기록에서 온 양은 출처 칸에 나눠 적는다(검토 결정 라-2). */
function qtyHtml(p: Period, previous: () => Period, now: string): string {
  if (!p.qty.length) return "";
  const prev = previous();
  const cmp = new Map(compareQty(p.qty, prev.qty).map((c) => [`${c.item}|${c.unit}`, c.prev]));
  const site = p.qty.some((q) => q.site);
  const before = p.kind === "year" ? "전년" : "전월";
  const src = (q: (typeof p.qty)[number]) => (!q.site ? "일지" : q.site === q.amount ? "처리 기록" : `일지 ${cnt(q.amount - q.site)} · 처리 기록 ${cnt(q.site)}`);
  return sub(0, "처리량(같은 항목끼리만, 서로 더하지 않음)", grid(["항목", `${now}|n`, `${before}|n`, ...(site ? ["출처"] : [])], p.qty.map((q) => {
    const pvv = cmp.get(`${q.item}|${q.unit}`);
    return `<tr><td>${esc(q.item)}</td><td class="n">${esc(withUnit(q.amount, q.unit))}</td><td class="n">${pvv == null ? "—" : `${esc(withUnit(pvv, q.unit))}`}</td>${site ? `<td class="sm">${src(q)}</td>` : ""}</tr>`;
  })) + (site ? `<p class="note">처리 기록: 대량이체 처리·대표 보고 작성·근거 대조·보고 수정 횟수를 그대로 셉니다. 일지로 옮긴 기록은 한 번만 셉니다.</p>` : ""));
}
/** 다시 작업: 원인별. 두 달 모두 기록이 있을 때만 전월 칸. 사람 이름은 넣지 않는다. */
function redoHtml(p: Period, previous: () => Period, now: string, ls: Line[]): string {
  if (!p.redo.length) return "";
  // 줄(m1r:)을 빼면 그 원인을 빼고, 고친 줄이 있으면 고친 문장 그대로 싣는다(검토 2026-11-30).
  const rl = ls.filter((l) => l.item.key.startsWith("m1r:"));
  if (rl.length && rl.every((l) => l.hidden)) return "";
  if (rl.some((l) => !l.hidden && l.state !== "자동" && l.state !== "새 항목")) return sub(1, "다시 작업(원인별 기록 수)", listTable(rl.filter((l) => !l.hidden), ""));
  const off = new Set(rl.filter((l) => l.hidden).map((l) => l.item.key.slice(4)));
  const prev = previous();
  const both = prev.redo.length > 0;
  const before = p.kind === "year" ? "전년" : "전월";
  // 네 원인(내 실수 포함)을 모두 싣는다(검토 반영 2026-11-30). 사람 이름은 넣지 않는다.
  return sub(1, "다시 작업(원인별 기록 수)", grid(["원인", `${now}|n`, ...(both ? [`${before}|n`] : [])], REDO_CAUSES.filter((c) => !off.has(c)).map((c) =>
    `<tr><td>${esc(c)}</td><td class="n">${cnt(p.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>${both ? `<td class="n">${cnt(prev.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>` : ""}</tr>`)));
}

/** 기한표(제안 4): 화면 참고용. */
export const deadlineTable = (wl: Worklog, start: string, end: string) => {
  const rs = deadlineRows(wl, start, end);
  return rs.length ? grid(["지급일", "일", "한 날", "기한"], rs.map((x) => `<tr><td>${md(x.due)}</td><td>${esc(x.type)}</td><td>${md(x.date)}</td><td>${x.onTime ? "지킴" : "늦음"}</td></tr>`)) : "";
};

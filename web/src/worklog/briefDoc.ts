// 월간·연간 업무 보고 문서(사용자 카드 2026-12-28 「A 글로 읽는 안」). 연간 세 쪽: 요약·주요 업무 / 분야별·월별 / 과제별 추진 현황. 월간 두 쪽: 요약·주요 업무 / 이번 달 현황.
// 건수·금액·그래프는 일지와 장부에서 센 것(periodFacts.ts·ledger.ts), 주요 과제 묶음과 글은 초안(digest.ts)이다. 초안이 없으면 자동으로 고른 주요 업무와 업무 처리 현황이 그 자리를 채운다.
// 그래프는 SVG 속성으로만 그린다(사이트 보안 설정이 HTML 안의 style 을 막음). 쪽에 몇 줄 실을지는 인쇄 높이 어림으로 정하고, 남는 높이는 07-worklog.css 가 나눈다.
import { josa } from "../calc/str";
import { cnt, wonT } from "../calc/money";
import { addMonths, dottedDate, isoMonthEnd } from "../calc/util";
import { grid } from "../report/docs";
import { esc } from "../report/format";
import { addDays, md } from "./aggregate";
import type { Live, LiveTopic } from "./digest";
import { clip } from "./draft";
import { ledgerCount, SRC_ORDER, type Ledger } from "./ledger";
import type { Entry } from "./model";
import { fold, linesOf, share, type Metric, type Part } from "./pagefit";
import { kindText, monthsText, nonOpByRemark, type Facts, type KindCount } from "./periodFacts";
import type { RolePage } from "./rolepage";
import { goingTable, mainTable, statusAndGoing, statusFit, type MainRow } from "./sheet";

export interface BriefInput {
  kind: "month" | "year"; start: string; end: string;
  title: string; no: string; written: string; period: string; who: string; dept?: string; dayOff: string; draft: boolean;
  facts: Facts; page: RolePage; ledger: Ledger | null;
  live: Live | null; sure: boolean;                                  // sure = 초안을 확인함(표시 없이)
  main: (room: number, big: readonly { name: string; ids: string[]; h: number }[]) => MainPlan;  // 1쪽 「주요 업무」에 실을 주요 과제와 업무(paper.ts mainPlan 한 곳에서 정한다)
}

/** 1쪽 「주요 업무」에 실은 것. on = 주요 과제의 차례 번호(나머지는 「외 N건」), rows = 업무 줄. 고르는 칸(uiParts.ts)은 first 를 읽기만 한다. */
export interface MainPlan { on: number[]; rows: MainRow[]; first: FirstPage }
/** auto = 시스템이 채운 업무 열쇠, big = 1쪽에 실린 주요 과제에 든 일지 → 그 주요 과제 이름(자리가 없어 밀린 주요 과제는 없다). */
export interface FirstPage { auto: ReadonlySet<string>; big: ReadonlyMap<string, string> }

/** 쪽마다 쓸 수 있는 높이(px)와 인쇄 치수. 07-worklog.css 「글로 읽는 월간·연간」 인쇄 규칙과 짝이다. */
export const H2 = 37, HEADROW = 25, MORE_H = 20, GAIN_H = 11 * HEADROW;   // 제목 · 표 머리 · 「외 N건」 한 줄 · 영업외 수익 항목들
const PAGE = 1005, HEAD = 64, TEXT: Metric = { line: 17.4, pad: 13, side: 6 }, BOX: Metric = { ...TEXT, side: 52 }, ROW: Metric = { line: 16.2, pad: 7, side: 16 };
const textH = (s: string | undefined, m = TEXT) => (s ? linesOf(s, 100, m) * TEXT.line : 0);
const rowH = (cells: [string, number][]) => Math.max(...cells.map(([t, p]) => linesOf(t, p, ROW))) * ROW.line + ROW.pad;
const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

const FILL = { 정기: "#1b1d21", 이슈: "#a8a8a8", 개선: "#fff" } as const, KINDS = ["정기", "이슈", "개선"] as const;
const bar = (v: number, max: number) => `<svg class="wl-hb" viewBox="0 0 100 8" preserveAspectRatio="none" width="100%" height="8" aria-hidden="true"><rect width="100" height="8" fill="#ececec"/><rect width="${((v / Math.max(max, 1)) * 100).toFixed(1)}" height="8" fill="#444"/></svg>`;
/** 달·주차별 쌓은 막대. */
function chart(slots: Facts["slots"], height: number): string {
  const max = Math.max(1, ...slots.map((s) => s.c.n)), px = (n: number) => (n ? Math.max(2, Math.round((n / max) * height)) : 0);
  const col = ({ name, c }: { name: string; c: KindCount }) => {
    let y = 0;
    const parts = [...KINDS].reverse().flatMap((k) => { const h = px(c[k]); if (!h) return []; const r = `<rect x="1" y="${y + 0.5}" width="98" height="${Math.max(h - 1, 1)}" fill="${FILL[k]}"${k === "개선" ? ` stroke="#1b1d21" vector-effect="non-scaling-stroke"` : ""}/>`; y += h; return [r]; });
    return `<div class="wl-col"><b>${c.n ? cnt(c.n) : "—"}</b>${y ? `<svg viewBox="0 0 100 ${y}" preserveAspectRatio="none" width="100%" height="${y}" aria-hidden="true">${parts.join("")}</svg>` : ""}<span>${name}</span></div>`;
  };
  const key = (k: (typeof KINDS)[number]) => `<span><svg width="10" height="10" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" fill="${FILL[k]}" stroke="#1b1d21"/></svg>${k === "이슈" ? "요청·이슈 대응" : k}</span>`;
  return `<div class="wl-chart">${slots.map(col).join("")}</div><p class="wl-legend">${KINDS.map(key).join("")}</p>`;
}

const sec = (title: string, small: string, html: string, rows = 0) => `<section class="wl-part wl-sec" data-rows="${rows}"><h2>${title}${small ? `<small>${small}</small>` : ""}</h2>${html}</section>`;
const td = (html: string, c = "") => `<td${c ? ` class="${c}"` : ""}>${html || "—"}</td>`;
const MORE = (n: string, cols: number) => `<tr><td colspan="${cols}">외 ${n}</td></tr>`;

export function briefDoc(x: BriefInput): { html: string; first: FirstPage } {
  const { kind, start, end, facts: f, live, page } = x, year = kind === "year", pages = year ? 3 : 2;
  const ai = (s: string) => (x.sure || !s ? esc(s) : `<span class="wl-ai">${esc(s)}</span>`);
  const head = (n: number, title: string, sub: string, right: string) => `<header class="wl-bh"><div>${n === 1 ? `<h1>${title}${x.draft ? `<span class="wl-draft">초안</span>` : ""}</h1>` : `<p class="t">${title}</p>`}<p>${n} / ${pages} · ${sub}</p></div><div class="wl-bm">${right}</div></header>`;
  const pg = (...parts: string[]) => `<div class="wl-pg">${parts.join("")}</div>`;
  const when = (es: readonly Entry[]) => (year ? monthsText(es.map((e) => e.date)) : days(es[0]!.date, es.at(-1)!.date));

  // ── 장부: 영업외 수익과 전표
  // 이번 달에 없고 지난달에만 있으면 지난달 부서로 0과 견준다(끊긴 수익이 표에서 사라지지 않게).
  const nonOp = x.ledger?.nonOp ?? [], now = nonOpByRemark(nonOp, start, end, x.dept), prevStart = addMonths(start.slice(0, 7), -1), prevEnd = isoMonthEnd(prevStart);
  const was = year ? null : nonOpByRemark(nonOp, `${prevStart}-01`, prevEnd, now?.dept ?? x.dept), before = was && (!now || was.dept === now.dept) ? was : null;
  const gain = now ?? (before && { dept: before.dept, rows: [], total: 0 });
  const count = x.ledger ? ledgerCount(x.ledger, start, end) : null, countWas = x.ledger && !year ? ledgerCount(x.ledger, `${prevStart}-01`, prevEnd) : null;
  /** 주요 과제 옆 장부 수익: 아래 수익 표의 줄을 그대로 읽는다(부서와 기간을 따로 고르지 않는다). */
  const bookOf = (t: LiveTopic) => { const sum = total((gain?.rows ?? []).filter((g) => t.books?.includes(g.head)).map((g) => g.amount)); return sum ? `장부 수익 ${wonT(sum)}` : ""; };

  // ── 1쪽: 요약 · 영업외 수익 · 주요 업무
  const top = f.repeats[0], why = f.triggers[0], span = year ? "한 해 동안" : `${+start.slice(5, 7)}월에`;
  const earned = gain?.dept ? `${esc(gain.dept)}에서 확보한 영업외 수익` : "영업외 수익";
  const sum: string[] = !f.total.n && !count?.n ? [page.done.length ? `일지 없이 처리한 업무가 <b>${cnt(page.done.length)}건</b> 있습니다.` : "이 기간 기록 없음"] : [
    `업무일지 기준 ${span} 업무 <b>${cnt(f.total.n)}건</b>을 처리했습니다(${kindText(f.total)}).`,
    ...(count?.n ? [`장부 전표 <b>${cnt(count.n)}건</b>을 입력했습니다${countWas?.n ? `(지난달 ${cnt(countWas.n)}건)` : ""}.`] : []),
    ...(live?.sum.length ? live.sum.map(ai) : f.areas.length > 1 ? [`업무가 많은 분야는 ${f.areas.slice(0, 3).map((a) => `${esc(a.area)} ${cnt(a.c.n)}건`).join(", ")}입니다.`] : []),
    ...(year && top ? [`처리 건수가 가장 많은 업무는 ${esc(top.type)}(${cnt(top.n)}건)입니다.`] : []),
    ...(year && why ? [`추진 계기가 확인된 ${cnt(f.triggered)}건 가운데 ${esc(why.name)}${josa(why.name, "이", "가")} ${cnt(why.n)}건으로 가장 많습니다.`] : []),
    ...(gain ? [`${earned}은 ${gain.rows.length ? `장부 기준 <b>${wonT(gain.total)}</b>입니다` : "이번 달에 없습니다"}.`] : []),
  ];
  const summary = `<div class="wl-sum"><b>보고 요약</b><ul>${sum.map((s) => `<li>${s}</li>`).join("")}</ul></div>`;
  const won = (n: number) => (n ? cnt(n) : "—"), gainH = (h: string) => Math.max(HEADROW, rowH([[h, 40]]));
  // 항목 수는 장부 적요에 달려 끝이 없다: 이번 달과 지난달 가운데 큰 금액부터 GAIN_H 만큼 싣고 나머지는 한 줄로 더한다(합계는 그대로).
  const all = [...new Set([...(gain?.rows ?? []), ...(before?.rows ?? [])].map((g) => g.head))].map((head) => { const g = gain?.rows.find((r) => r.head === head); return { head, n: g?.n ?? 0, amount: g?.amount ?? 0, was: before?.rows.find((b) => b.head === head)?.amount ?? 0 }; });
  const size = (h: (typeof all)[number]) => Math.max(Math.abs(h.amount), Math.abs(h.was)), rank = [...all].sort((a, b) => size(b) - size(a));
  const kept = new Set(fold(rank.map((h) => gainH(h.head)), GAIN_H, HEADROW).ids.map((i) => rank[i]!)), folded = all.filter((h) => !kept.has(h)), of = (k: "n" | "amount" | "was") => total(folded.map((h) => h[k]));
  const heads = [...all.filter((h) => kept.has(h)), ...(folded.length ? [{ head: `그 밖의 ${cnt(folded.length)}개 항목`, n: of("n"), amount: of("amount"), was: of("was") }] : [])];
  const gains = !gain ? "" : sec(earned, "위하고 장부 적요별", grid(year ? ["항목", "전표|n", "금액(원)|n"] : ["항목", "전표|n", `${+start.slice(5, 7)}월(원)|n`, `${+prevStart.slice(5, 7)}월(원)|n`],
    heads.map((h) => `<tr>${td(esc(h.head))}${td(h.n ? cnt(h.n) : "", "n")}${td(won(h.amount), "n")}${year ? "" : td(won(h.was), "n")}</tr>`),
    `<tr><td>합계</td><td class="n">${cnt(total(gain.rows.map((g) => g.n)))}</td><td class="n">${cnt(gain.total)}</td>${year ? "" : `<td class="n">${won(before?.total ?? 0)}</td>`}</tr>`, "wl-gain"));
  const big = live?.topics.filter((t) => t.title && t.what) ?? [];
  const topicH = (t: LiveTopic) => TEXT.pad + 24 + textH(t.what) + textH(t.mean && `의미 ${t.mean}`);
  const left = PAGE - HEAD - (x.dayOff ? textH(`근무 사항 ${x.dayOff}`) + 6 : 0) - (58 + total(sum.map((s) => textH(s.replace(/<[^>]*>/g, ""), BOX)))) - (gain ? H2 + 2 * HEADROW + total(heads.map((h) => gainH(h.head))) : 0) - H2;
  const plan = x.main(left, big.map((t) => ({ name: t.name, ids: t.entries.map((e) => e.id), h: topicH(t) }))), on = plan.on.map((i) => big[i]!), off = big.length - on.length, auto = plan.rows;
  const topic = (t: LiveTopic, i: number) => { const book = bookOf(t); return `<li><h3>${i + 1}. ${ai(t.title!)}<em>${when(t.entries)} · 기록 ${cnt(t.entries.length)}건${book ? ` · ${book}` : ""}</em></h3><p>${ai(t.what!)}</p>${t.mean ? `<p class="m"><b>의미</b> ${ai(t.mean)}</p>` : ""}</li>`; };
  const works = on.length ? sec("주요 업무", year ? "연간 주요 과제" : "당월 주요 과제", `<ol class="wl-big">${on.map(topic).join("")}</ol>${off ? `<p class="plain">외 ${cnt(off)}건</p>` : ""}`, Math.max(1, on.length * 2)) : "";
  const rest = auto.length || !on.length ? sec(on.length ? "그 밖의 업무" : "주요 업무", "", auto.length ? mainTable(auto) : `<p class="plain">${f.total.n || page.done.length || page.ongoing.length ? "해당 없음" : "이 기간 기록 없음"}</p>`, auto.length) : "";
  const one = pg(head(1, x.title, year ? "한 해 요약과 주요 업무" : "이번 달 요약과 주요 업무", `문서번호 ${x.no}<br>기간 ${x.period}<br>작성 ${dottedDate(x.written)} · ${x.who}`), x.dayOff ? `<p class="wl-off"><b>근무 사항</b> ${esc(x.dayOff)}</p>` : "", summary, gains, works, rest);

  // ── 2·3쪽: 칸마다 가질 몫을 먼저 정하고(share), 글이 긴 칸은 자기 몫 안에서 줄인다. 차례는 자리를 먼저 받는 차례다.
  const room = PAGE - HEAD;
  // ── 2쪽: 어디에 얼마나
  const most = f.areas[0]?.c.n ?? 0, mainly = (a: Facts["areas"][number], n: number) => clip(live?.areas[a.area] ?? a.types.slice(0, 3).join(", "), n);
  const areaH = (n: number) => (f.areas.length ? H2 + HEADROW + total(f.areas.map((a) => rowH([[mainly(a, n), 40], [a.area, 17]]))) : 0);
  const areas: Part = { least: areaH(20), draw: (r) => {
    const n = [99, 40, 20].find((k) => areaH(k) <= r) ?? 20;
    return { h: areaH(n), html: !f.areas.length ? "" : sec("분야별 업무", "", grid(["분야", "건수|n", "|b", "정기·이슈·개선|n", "주요 처리 내용"], f.areas.map((a) => `<tr>${td(esc(a.area))}${td(`<b>${cnt(a.c.n)}</b>`, "n")}<td>${bar(a.c.n, most)}</td>${td(KINDS.map((k) => cnt(a.c[k])).join(" · "), "n")}${td(live?.areas[a.area] ? ai(mainly(a, n)) : esc(mainly(a, n)))}</tr>`), "", "wl-areas"), f.areas.length) };
  } };
  const steps = live?.steps.length ? live.steps.map((s) => ({ entry: s.entry, text: ai(s.text), plain: s.text })) : f.entries.filter((e) => e.kind === "개선").map((e) => ({ entry: e, text: esc(clip(e.text, 60)), plain: clip(e.text, 60) }));
  const stepHs = steps.map((s) => linesOf(s.plain, 88, TEXT) * TEXT.line + 4);
  const stepPart = (title: string): Part => ({ least: steps.length ? H2 + Math.min(total(stepHs), 90) : 0, draw: (r) => {
    if (!steps.length) return { h: 0, html: "" };
    const { ids, off, h } = fold(stepHs, r - H2, MORE_H);
    return { h: H2 + h, html: sec(title, "", `<ol class="wl-time">${ids.map((i) => steps[i]!).map((s) => `<li><b>${year ? `${+s.entry.date.slice(5, 7)}월` : md(s.entry.date)}</b>${s.text}</li>`).join("")}</ol>${off ? `<p class="plain">외 ${cnt(off)}건</p>` : ""}`) };
  } });
  const goingPart = (title: string, least: number): Part => ({ least: page.ongoing.length ? least : H2 + HEADROW, draw: (r) => { const g = goingTable(page, r - H2 - HEADROW); return { h: r, html: sec(title, "", g.html, g.n) }; } });
  const topName = `<b>${x.title}</b><br>${x.period}`;
  if (!year) {
    const src = count?.n || countWas?.n ? SRC_ORDER.flatMap((s) => { const a = count!.bySrc.find((y) => y.src === s)?.n ?? 0, b = countWas!.bySrc.find((y) => y.src === s)?.n ?? 0; return a || b ? [`<tr>${td(s)}${td(won(a), "n")}${td(won(b), "n")}</tr>`] : []; }) : [];
    const books = src.length ? sec("장부 전표 입력", "입력일 기준", grid(["자료", `${+start.slice(5, 7)}월(건)|n`, `${+prevStart.slice(5, 7)}월(건)|n`], src, `<tr><td>합계</td><td class="n">${won(count!.n)}</td><td class="n">${won(countWas!.n)}</td></tr>`, "wl-src")) : "";
    const [area, step, going] = share(room - H2 - Math.max(170, books ? HEADROW * (src.length + 2) : 0), [areas, stepPart("절차 신설·변경"), goingPart("다음 달 이월 업무", 170)]);
    return { html: `<div class="wl-sheet wl-brief wl-read">${one}${pg(head(2, "이번 달 업무 현황", "분야별 처리 건수와 이월 업무", topName), `<div class="wl-two">${sec("주차별 기록", "단위: 건", chart(f.slots, 110))}${books}</div>`, area!, step!, going!)}</div>`, first: plan.first };
  }
  const rep = f.repeats.slice(0, 10), pairs = Array.from({ length: Math.ceil(rep.length / 2) }, (_, i) => [rep[i * 2], rep[i * 2 + 1]]), pairH = pairs.map((p) => rowH(p.map((r) => [r?.type ?? "", 32])));
  const againH = (n: number) => (n ? H2 + HEADROW + total(pairH.slice(0, n)) : 0);
  const again: Part = { least: againH(Math.min(2, pairs.length)), draw: (r) => {
    let n = pairs.length; while (n > 2 && againH(n) > r) n--;
    return { h: againH(n), html: !n ? "" : sec("반복 업무", "", grid(["업무", "건수|n", "달 수|n", "업무", "건수|n", "달 수|n"], pairs.slice(0, n).map((p) => `<tr>${p.map((r) => (r ? `${td(esc(r.type))}${td(cnt(r.n), "n")}${td(`${cnt(r.months)}개월`, "n")}` : "<td></td><td></td><td></td>")).join("")}</tr>`), "", "wl-again"), n) };
  } };
  const whys = !f.triggers.length ? "" : sec("업무 추진 계기", `계기가 확인된 ${cnt(f.triggered)}건`, grid(["계기", "건수|n", "|b"], f.triggers.map((t) => `<tr>${td(esc(t.name))}${td(cnt(t.n), "n")}<td>${bar(t.n, f.triggered)}</td></tr>`), "", "wl-why"), f.triggers.length);
  const CHART = H2 + 60, slots: Part = { least: CHART + 80, draw: (r) => { const h = Math.max(80, Math.min(150, Math.floor(r - CHART))); return { h: CHART + h, html: sec("월별 기록", "단위: 건", chart(f.slots, h)) }; } };
  const [area, twice, months] = share(room - (whys ? H2 + HEADROW * (f.triggers.length + 1) : 0), [areas, again, slots]);
  const second = pg(head(2, "분야별·월별 업무", "월별·분야별 처리 건수와 추진 계기", topName), months!, area!, twice!, whys);

  // ── 3쪽: 과제별 추진 현황 · 절차 개선 · 미완료 업무. 칸마다 자기 글이 있으면 그 글, 없으면 자동으로 센 것(한 칸이 비었다고 다른 칸의 글을 빼지 않는다). 셋 다 비면 업무 처리 현황과 진행 중인 업무.
  const ts = live?.topics ?? [], opens = live?.open ?? [];
  if (!ts.length && !opens.length && !live?.steps.length) { const s = statusAndGoing(page, room - 2 * H2 - 2 * HEADROW); return { html: `<div class="wl-sheet wl-brief wl-read">${one}${second}${pg(head(3, "업무 처리 현황", "업무 종류별 처리 건수와 진행 업무", topName), sec("업무 처리 현황", "단위: 건", s.status, s.types), sec("진행 중인 업무", "", s.going, s.rows))}</div>`, first: plan.first }; }
  const openHs = opens.map((o) => rowH([[o.what, 40], [o.left, 44]])), openLeast = H2 + HEADROW + 170;
  const open: Part = !opens.length ? goingPart("미완료 업무", openLeast) : { least: Math.min(openLeast, H2 + HEADROW + total(openHs)), draw: (r) => {
    const { ids, off, h } = fold(openHs, r - H2 - HEADROW, HEADROW);
    return { h: H2 + HEADROW + h, html: sec("미완료 업무", "", grid(["업무", "마지막 기록|c", "잔여 사항"], [...ids.map((i) => opens[i]!).map((o) => `<tr>${td(ai(o.what))}${td(md(o.entry.date), "c")}${td(ai(o.left))}</tr>`), ...(off ? [MORE(`${cnt(off)}건`, 3)] : [])], "", "wl-open"), ids.length) };
  } };
  // 주제가 많고 글이 길면 최근 글부터 줄이고, 그래도 모자라면 뒤쪽 주제를 「외 N개 과제」로 적는다.
  const recent = (t: LiveTopic, n: number) => { const e = t.entries.at(-1)!; return `${clip(e.text, n)}(${md(e.date).replace(" ", "\u00a0")})`; };
  const topicHs = (n: number) => ts.map((t) => rowH([[t.name, 22], [recent(t, n), 38], [monthsText(t.entries.map((e) => e.date)), 17]])), topMost = Math.max(0, ...ts.map((t) => t.entries.length));
  const topics: Part = { least: 0, draw: (r) => {
    const list = r - H2 - HEADROW, n = [44, 30, 16].find((k) => total(topicHs(k)) <= list) ?? 16, { ids, off, h } = fold(topicHs(n), list, HEADROW);
    return { h: H2 + HEADROW + h, html: sec("과제별 추진 현황", "", grid(["과제", "기간", "기록|n", "|b", "최근 처리 내용"], [...ids.map((i) => ts[i]!).map((t) => `<tr>${td(ai(t.name))}${td(monthsText(t.entries.map((e) => e.date)))}${td(cnt(t.entries.length), "n")}<td>${bar(t.entries.length, topMost)}</td>${td(esc(recent(t, n)))}</tr>`), ...(off ? [MORE(`${cnt(off)}개 과제`, 5)] : [])], "", "wl-topics"), ids.length) };
  } };
  const statusTop = H2 + 2 * HEADROW, status: Part = { least: statusTop + statusFit(page, 0).h, draw: (r) => { const s = statusFit(page, r - statusTop); return { h: statusTop + s.h, html: sec("업무 처리 현황", "단위: 건", s.html, s.types) }; } };
  const step = stepPart("절차 개선"), third = ts.length ? share(room, [topics, step, open]) : (([b, a, c]) => [a!, b!, c!])(share(room, [step, status, open]));
  return { html: `<div class="wl-sheet wl-brief wl-read">${one}${second}${pg(head(3, ts.length ? "과제별 추진 현황과 절차 개선" : "업무 처리 현황과 절차 개선", ts.length ? "과제 추진 경과와 절차 개선 내역" : "처리 건수와 절차 개선 내역", topName), ...third)}</div>`, first: plan.first };
}
/** 「12. 1. ~ 5.」 */
const days = (a: string, b: string) => (a === b ? md(a) : addDays(a, 0).slice(0, 7) === b.slice(0, 7) ? `${md(a)} ~ ${+b.slice(8)}.` : `${md(a)} ~ ${md(b)}`);

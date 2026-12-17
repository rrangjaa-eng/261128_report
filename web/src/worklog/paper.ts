// 업무 보고 문서(사용자 2026-11-30 「성과」는 주요 성과 절에만): 대표 보고와 같은 결재 양식(결재란·제목·문서 정보·보고 요약·1. 2. 3.·괘선 표, 끝. 없음).
// 대표가 성과로 알아보게(사용자 2026-11-30): 확인된 성과를 맨 앞, 업무량은 뒤. 숫자는 원본 일지에서 다시 센 것만.
// 인쇄에는 원본 일지 글·메모·증빙 주소를 넣지 않는다(보고 줄과 근거 이름만).
import { periodWord } from "../calc/viewyear";
import type { Metric, Report, Worklog } from "./model";
import { AREAS, EVENT_AREA, IMPACTS, IMPACT_TITLE, KIND_LABEL, MONEY_IN, REDO_CAUSES, STATE_LABEL, TRIGGER_NAME, evDismissed, forReport } from "./model";
import { getPayReviews, payReviewCount } from "./payreview";
import { cardByUseMonth, getLedger, ledgerCount, ledgerLag, nonOpByDept, SRC_ORDER } from "./ledger";
import { addDays, aggregate, compareQty, dot, latestNext, md, pendingDecision, periodLabel, periodOf, prevPeriod, units, type Unit } from "./aggregate";
import { impactOf, lines, priorityCheck, story, type Line } from "./draft";
import { aheadRows, decisionRows, leadSummary, leadText, moneyIn, keptRows, keptSummary, monthMetrics, triggerCounts, yearGrid } from "./measures";
import { deadlineRows } from "./events";
import { esc } from "../report/format";
import { FS } from "../report/charts";

/** 업무 보고 표: 모든 줄이 비었거나 「–」뿐인 칸은 뺀다(빈 칸이 자리만 차지하지 않게). 합계 줄·합친 칸이 있는 표는 그대로. */
const CELL = /<td(?=[\s>])[^>]*>[\s\S]*?<\/td>/g;
const blank = (c: string) => /^[–-]?$/.test(c.replace(/<[^>]*>/g, "").trim());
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

const docNo = (r: Report, d: string) => `업무-${d.replace(/-/g, "").slice(2)}-${r.kind[0]!.toUpperCase()}${r.version > 1 ? `-${r.version}판` : ""}`;
const head = (t: string) => esc(t.split(" — ")[0]!);
const rows = (ls: Line[]) => ls.map((l, i) => `<tr><td class="n">${i + 1}</td><td>${esc(l.text).replace(/\n/g, "<br>")}</td></tr>`);
const listTable = (ls: Line[], empty: string) => (ls.length ? grid(["번호", "내용"], rows(ls)) : `<p class="plain">${empty}</p>`);


// 줄 문장 → 표 칸. 「12. 3. [꼬리표] 제목 — 이름: 값 — …」 꼴(자동 문장과 같은 꼴로 고친 문장도). 이름이 없는 조각은 rest.
const ALIAS: Record<string, string> = { "발견": "문제", "기존 상황": "문제", "내 판단·조치": "조치", "확인된 결과": "결과", "후속 결과": "결과", "수치": "전→후", "경영진 결정": "대표 결정", "필요한 결정": "결재 요청", "경영진 결정 필요": "결재 요청" };
export interface Parsed { date: string; tags: string[]; title: string; f: Record<string, string[]>; rest: string[]; segs: { name: string | null; raw: string }[] }
/** 표에서 쓰지 않는 조각(이름 없는 것 + 표가 모르는 「이름: 값」)을 원래 순서대로. 글이 사라지지 않게(검토 2026-11-30). */
const extra = (q: Parsed, used: string[]) => q.segs.filter((x) => !x.name || !used.includes(x.name)).map((x) => esc(x.raw)).join("<br>");
export function parse(text: string): Parsed {
  let t = text.trim(), date = "";
  const dm = /^(\d{1,2}\. \d{1,2}\.)\s+/.exec(t);
  if (dm) { date = dm[1]!; t = t.slice(dm[0].length); }
  const tags: string[] = [];
  // 꼬리표는 자동 문장이 붙이는 것(분야·상태·성과 유형·기한)만. 제목의 「[긴급]」 같은 글은 제목에 남긴다(검토 다-9).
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
const IMPACT_NAMES = Object.values(IMPACT_TITLE);
const isImpactTag = (t: string) => t.startsWith("기타: ") || IMPACT_NAMES.some((v) => t.startsWith(v));
const PRI: Record<string, string> = { "결과 확인": "완료", "끝냄": "종료", "진행함": "진행", "기록 없음": "기록 없음" };
const monthRange = (ym: string): [string, string] => { const pp = periodOf("month", `${ym}-01`); return [pp.start, pp.end]; };

/** 화면·인쇄용 문서. 확정본은 얼린 문서를 그대로 쓴다. */
export function reportHtml(r: Report, wl: Worklog, today: string): string {
  if (r.confirmed) return r.confirmed.html;
  return buildHtml(r, wl, today, true);
}

export function buildHtml(r: Report, wl0: Worklog, today: string, draft: boolean, opts: { layout?: "A" | "B" } = {}): string {
  const wl = forReport(wl0);
  const p = aggregate(wl, r.kind, r.start, r.end);
  const ls = lines(r).filter((l) => !l.hidden);
  const sec = (...ss: string[]) => ls.filter((l) => ss.includes(l.item.sec));
  const ach = ls.filter((l) => /^(a|s|l):/.test(l.item.key));   // l: = 지난 기간 추가 성과(검토 결정 라-1)
  const lateN = ach.filter((l) => l.item.key.startsWith("l:")).length;
  const need = p.open.filter((u) => pendingDecision(u, r.end));
  const asOf = today < r.end ? today : r.end;
  // 기한 판정 기준일: 지난 기간이면 끝난 다음 날(마지막 날이 기한인 회차도 판정되게, 검토 2026-11-30).
  const kAsOf = today <= r.end ? today : addDays(r.end, 1);
  const kept = keptRows(wl, r.start, r.end, kAsOf), ksum = keptSummary(kept);
  const kOk = ksum.reduce((a, x) => a + x.kept, 0), kAll = ksum.reduce((a, x) => a + x.total, 0);
  const unitBy = new Map(units(wl).map((u) => [u.key, u]));
  const unitOfLine = (l: Line) => unitBy.get(l.item.key.replace(/^(a|s|l):/, ""));
  const saved = moneyKept(ach.map(unitOfLine).filter((u): u is Unit => !!u), r.end);
  // 받아 온 돈·줄어든 세금·비용: 이 기간에 확정된 금액만 합계(결정 금액은 따로).
  const mi = moneyIn(wl, r.start, r.end);
  const miSum = MONEY_IN.map((t) => ({ t, sum: mi.rows.filter((x) => x.type === t).reduce((a, x) => a + x.amount, 0), n: mi.rows.filter((x) => x.type === t).length })).filter((x) => x.n);
  const miLine = miSum.map((x) => `${IMPACT_TITLE[x.t]} 확정 ${wonT(x.sum)}`).join(", ");
  // 자체 수행 업무(시작 계기 「스스로」, 사용자 2026-11-30): 날짜를 나란히, 판단 문구 없이. 없으면 절을 만들지 않는다.
  const aheadAll = aheadRows(wl, r.start, r.end);
  const achKeys = new Set(ach.map((l) => l.item.key.replace(/^(a|s|l):/, "")));
  const aheadBy = new Map(aheadAll.filter((x) => achKeys.has(x.key)).map((x) => [x.key, x]));
  const ahead = aheadAll.filter((x) => !achKeys.has(x.key));   // 주요 성과에 든 것은 그 줄에 「자체 수행」로 표시하고 여기선 뺀다
  const d2 = (x: string) => md(x);
  const moneyHtml = () => {
    if (!mi.rows.length) return "";   // 확정 금액이 없으면 절을 만들지 않는다(결정 금액은 성과 줄의 꼬리표에 이미 있음)
    const tbl = grid(["일자", "업무", "구분", "확정 금액|n", "근거"], mi.rows.map((x) => `<tr><td class="d">${md(x.date)}</td><td>${esc(x.title)}</td><td class="d">${IMPACT_TITLE[x.type]}</td><td class="n">${amt(x.amount)}</td><td>${esc(x.basis)}</td></tr>`));
    const dec = mi.decided.length ? `<p class="note">결정·미확정(미입금·신고 전 예상, 합계 제외): ${mi.decided.map((x) => `${esc(x.title)} ${wonT(x.amount)}${x.rest ? "(일부 확정 뒤 남은 금액)" : ""}`).join(", ")}</p>` : "";
    return sub(0, `지원금 수령·세액·비용 감면(확정)${miLine ? ` — ${miLine}` : ""}`, tbl + `<p class="note">확정 금액은 입금 전표·세금 신고 등 근거 번호가 있는 것만, 결과 확인일(들어오거나 반영된 날) 기간에 셉니다. 연간 환산하지 않습니다.</p>` + dec);
  };
  // 기간 이름: 오늘이 든 기간만 「이번 주·이번 달·올해」, 지난 기간은 그 기간 이름(1월에 쓰는 작년 보고, 연도 넘어갈 때 점검 #11).
  const word = periodWord(r.kind, r.start, r.end, today);
  // 장부 전표(사용자 2026-11-30): 분개장 입력일 기준 건수. 성과와 더하지 않는다.
  const lg = getLedger(), lc = lg ? ledgerCount(lg, r.start, r.end) : null;
  const lgTypes = (c: { byType: { type: string; n: number }[] }) => c.byType.map((x) => `${esc(x.type.replace(/전표/, ""))} ${cnt(x.n)}`).join(" · ");
  // 장부를 받은 날이 기간 끝(또는 오늘)보다 앞이면 그 뒤 입력한 전표는 빠져 있다(검토 다-3).
  const lgCut = lg?.asOf && lg.asOf.slice(0, 10) < (today < r.end ? today : r.end) ? lg.asOf.slice(0, 10) : null;
  const lgNote = lg ? `분개장 입력일 기준, 전표일자+전표번호 1건, 결산·잉여금 전표 제외${lg.asOf ? `, ${md(lg.asOf.slice(0, 10))} 수집` : ""}${lgCut ? `(${md(lgCut)} 뒤 입력분은 다음 수집 때 반영)` : ""}` : "";

  const pr = getPayReviews(), pc = pr ? payReviewCount(pr, r.start, r.end, wl.payApproved) : null;
  const prNote = pr ? `승인 확인일 기준(수집에서 처음 관리팀 수락완료로 본 날, 기록 시작 전 승인된 건은 등록일), 삭제 건 뺌${pr.asOf ? `, ${md(pr.asOf.slice(0, 10))} 수집` : ""}` : "";
  // 업무 범위: 기간 안 일지·사이트 기록이 닿은 분야(목록 순서, 기타는 맨 뒤). 건수 = 일지 + 일지로 옮기지 않은 사이트 기록.
  const usedEv = new Set(wl.entries.filter((e) => !e.deleted).map((e) => e.fromEvent).filter(Boolean));
  const spanEv = (wl.events ?? []).filter((ev) => ev.date >= r.start && ev.date <= r.end && !usedEv.has(ev.id) && !evDismissed(wl, ev.id));
  const siteN = spanEv.length;
  const spanAreas = AREAS.filter((a) => p.entries.some((e) => e.area === a && !e.areaCheck) || spanEv.some((ev) => EVENT_AREA[ev.type] === a));
  // 보고 요약: 구분·내용·건수. 숫자 하나씩.
  const gistRows = [
    `<tr class="strong"><td class="q">주요 성과</td><td class="a">${ach.length ? ach.slice(0, 3).map((l) => esc(parse(l.text).title)).join("<br>") + (ach.length > 3 ? `<br>외 ${cnt(ach.length - 3)}건` : "") + (saved ? `<br>오지급 방지 금액 ${wonT(saved.sum)}` : "") : `${word} 결과가 확인된 성과 없음`}</td><td class="n">${cnt(ach.length)}건${lateN ? `<br><span class="sm">지난 기간 추가 ${cnt(lateN)}건 포함</span>` : ""}</td></tr>`,
    ...miSum.map((x) => `<tr class="strong"><td class="q">${IMPACT_TITLE[x.t]} 확정</td><td class="a">${mi.rows.filter((y) => y.type === x.t).map((y) => `${esc(y.title)} ${wonT(y.amount)}`).join("<br>")}</td><td class="n">${amt(x.sum)}</td></tr>`),
    // 업무 범위(사용자 2026-11-30 「분야를 나누면 처리량이 적어 보이지 않나」): 분야는 나눠 세지 않고, 맡은 분야의 넓이로 보인다.
    ...(spanAreas.length ? [`<tr><td class="q">업무 범위</td><td class="a">담당 분야 ${cnt(spanAreas.length)}개: ${spanAreas.map(esc).join(", ")}</td><td class="n">${cnt(p.entries.length + siteN)}건</td></tr>`] : []),
    `<tr><td class="q">정기 업무 기한 준수</td><td class="a">${ksum.length ? ksum.map((x) => `${esc(x.task)} ${x.kept}/${x.total}${x.late ? `(자료 늦음 ${cnt(x.late)}회)` : ""}`).join("<br>") : kept.length ? `기한 도래 전 ${cnt(kept.length)}건` : "기한이 정해진 정기 업무 기록 없음"}</td><td class="n">${kAll ? `${cnt(kOk)}/${cnt(kAll)}회` : "–"}</td></tr>`,
    `<tr><td class="q">결재·결정 요청</td><td class="a">${need.length ? need.slice(0, 3).map((u) => `${esc(u.title)}: ${esc(pendingDecision(u, r.end)!)}`).join("<br>") : "없음"}</td><td class="n">${cnt(need.length)}건</td></tr>`,
    ...(pc !== null ? [`<tr><td class="q">지급요청서 관리팀 승인</td><td class="a">${pc ? "승인 확인일 기준" : "이 기간 승인한 요청 없음"}</td><td class="n">${cnt(pc)}건</td></tr>`] : []),
    ...(lc ? [`<tr><td class="q">장부 전표 처리</td><td class="a">${lc.n ? lgTypes(lc) : "입력한 전표 없음"}</td><td class="n">${cnt(lc.n)}건</td></tr>`] : []),
  ];
  const gist = grid(["구분", "내용", "건수·금액|n"], gistRows)
    + `<p class="note">주요 성과는 결과가 확인된 이슈·개선만 셉니다(한 건은 한 번만). 업무 일지 ${cnt(p.entries.length)}건${siteN ? `·처리 기록 ${cnt(siteN)}건` : ""}${lc ? "·장부 전표" : ""}·처리량은 성과에 더하지 않습니다. 처리량은 분야로 나누지 않고 전체로 셉니다.${lc ? ` 장부 전표: ${lgNote}.` : ""}</p>`;

  const body: string[] = [];
  let no = 0, attachAt = -1;
  const KO = "가나다라마바사아자차카타파하";
  const add = (title: string, html: string) => { if (!html) return; let k = 0; body.push(item(++no, title, html.replace(/<span class="ko">[^<]*\.<\/span>/g, () => `<span class="ko">${KO[k++] ?? k}.</span>`))); };
  // 양식 B(1쪽 요약 + 붙임)가 기본. A = 한 문서로 이어서.
  const layout = opts.layout ?? "B";
  const attach = () => { if (layout === "B" && attachAt < 0) { attachAt = body.length; no = 0; } };
  const check = () => {
    const pc = priorityCheck(wl, p);
    if (!pc.length) return "";
    return sub(9, `지난 ${r.kind === "week" ? "주" : "달"} 계획 진행 결과`, grid(["업무", "결과"], pc.map((x) => `<tr><td>${esc(x.title)}</td><td>${PRI[x.result] ?? x.result}</td></tr>`)));
  };
  // 주요 성과 표: 구분(성과 유형)·업무·문제 및 조치·결과. 고친 문장도 같은 꼴(「제목 — 문제: … — 조치: … — 결과: …」)이면 칸으로 나뉜다.
  const achTable = (xs: Line[]) => {
    if (!xs.length) return "";
    const order = (l: Line) => { const t = impactOf(unitOfLine(l)!, r.end)?.type; const i = t ? IMPACTS.indexOf(t) : -1; return i < 0 ? 99 : i; };
    // 연간 사례는 고른 순서 그대로(검토 2026-11-30), 주간·월간은 성과 유형 순.
    const sorted = r.kind === "year" ? xs : [...xs].sort((x, y) => (unitOfLine(x) && unitOfLine(y) ? order(x) - order(y) : 0));
    // 휴대폰: 빈 「구분」 칸이 빠져 3칸이 돼도 줄마다 쌓는다(좁은 칸에 글이 세로로 늘어지지 않게, 2026-12-01).
    return `<div class="wl-ach">` + grid(["구분", "업무", "문제 및 조치", "결과"], sorted.map((l) => {
      const q = parse(l.text), tag = q.tags.find(isImpactTag);
      const [tt, ...amt] = tag ? tag.split(" · ") : ["–"];
      const ah = aheadBy.get(l.item.key.replace(/^(a|s):/, ""));
      const ahTxt = ah ? `<div class="sm">자체 수행${ah.asked ? ` · ${d2(ah.did)} 처리, ${d2(ah.asked)} 대표 문의 때 이미 ${ah.asked >= ah.did ? "완료" : "진행 중"}` : ah.told ? ` · ${d2(ah.told)} 대표 보고` : ""}</div>` : "";
      return `<tr><td>${esc(tt!.replace(/^기타: /, ""))}${amt.length ? `<br><span class="amt">${esc(amt.join(" · "))}</span>` : ""}</td><td>${esc(q.title)}${ahTxt}</td><td>${lab("문제", q.f["문제"])}${lab("예정 사실", q.f["예정돼 있던 사실"])}${lab("조치", q.f["조치"])}${extra(q, ["문제", "예정돼 있던 사실", "조치", "결과", "전→후", "대표 결정", "근거"])}</td><td>${lab("", q.f["결과"])}${lab("전→후", q.f["전→후"])}${lab("대표 결정", q.f["대표 결정"])}${lab("근거", q.f["근거"])}</td></tr>`;
    })).replace('<table class="grid">', '<table class="grid stack">') + `</div>` + bars(xs.map(unitOfLine).filter((u): u is Unit => !!u), r.end);
  };
  // 확정 금액 표가 있으면 성과 표에도 소제목을 단다(표가 떠 보이지 않게).
  const achSec = (xs: Line[], late: Line[] = []) => {
    const m = moneyHtml(), a = achTable(xs), l = late.length ? sub(2, "지난 기간 추가 성과(지난 기간 확정 뒤 결과를 적은 것, 지난 확정본은 그대로)", achTable(late)) : "";
    return (m && a ? m + sub(1, "성과 내역", a) : m + a) + l;
  };
  const issueTable = (xs: Line[]) => (xs.length ? grid(["일자", "업무", "문제", "조치"], xs.map((l) => { const q = parse(l.text); return `<tr><td class="d">${esc(q.date)}</td><td>${esc(q.title)}</td><td>${lab("", q.f["문제"])}</td><td>${lab("", q.f["조치"])}${extra(q, ["문제", "조치"])}</td></tr>`; })) : "");
  const openTable = (xs: Line[]) => (xs.length ? grid(["상태", "업무", "다음 조치·요청"], xs.map((l) => { const q = parse(l.text); return `<tr><td>${esc(q.tags[0] ?? "–")}</td><td>${esc(q.title)}</td><td>${lab("결재 요청", q.f["결재 요청"])}${lab("", q.f["다음 조치"])}${extra(q, ["결재 요청", "다음 조치"])}</td></tr>`; })) : "");
  const reqTable = (xs: Line[]) => (xs.length ? grid(["업무", "요청 내용"], xs.map((l) => { const q = parse(l.text); return `<tr><td>${esc(q.title)}</td><td>${lab("결재 요청", q.f["결재 요청"])}${lab("협조 요청", q.f["협조 필요"])}${extra(q, ["결재 요청", "협조 필요"])}</td></tr>`; })) : "");
  // 주간 업무 내역: 업무(제목·수량)와 처리 내용(범위·조치·결과·계기·근거 등 적힌 칸, 입력 그대로)을 나눠 보인다(사용자 2026-12-01).
  const segHtml = (q: Parsed) => q.segs.map((x) => { const i = x.raw.indexOf(": "); return x.name && i > 0 ? `<div><b>${esc(x.raw.slice(0, i))}</b> ${esc(x.raw.slice(i + 2))}</div>` : `<div>${esc(x.raw)}</div>`; }).join("") || "–";
  const logTable = (xs: Line[]) => (xs.length ? grid(["일자", "분야", "업무", "처리 내용"], xs.map((l) => { const q = parse(l.text); return `<tr><td class="d">${esc(q.date)}</td><td>${esc(q.tags[0] ?? "")}</td><td${q.title.startsWith("└ ") ? ` style="padding-left:1.4em"` : ""}>${esc(q.title)}</td><td>${segHtml(q)}</td></tr>`; })) : "");
  const kvTable = (xs: Line[], h: [string, string]) => (xs.length ? grid(h, xs.map((l) => { const t = l.text, i = t.search(/: | — /); return `<tr><td>${esc(i > 0 ? t.slice(0, i) : t)}</td><td>${i > 0 ? esc(t.slice(i).replace(/^(: | — )/, "")) : ""}</td></tr>`; })) : "");
  const decList = (xs: Line[]) => (xs.length ? grid(["대표 결정"], xs.map((l) => `<tr><td>${esc(l.text.replace(/^대표 결정: /, ""))}</td></tr>`)) : "");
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
      return xs.join("<br>") || "–";
    };
    return grid(["업무", "기한", ...(src ? ["자료 받은 날"] : []), "처리일", ...(pre ? ["미리 처리"] : []), "준수 여부"], kept.map((k) => `<tr><td>${esc(k.task)}</td><td class="d">${md(k.due)}</td>${src ? `<td class="d">${k.source ? (k.got ? md(k.got) : "–") : ""}</td>` : ""}<td class="d">${k.done ? `${md(k.done)}${k.fixed ? "(고침)" : ""}` : "미처리"}</td>${pre ? `<td class="sm">${preCell(k)}</td>` : ""}<td>${keptState(k)}</td></tr>`)) + note;
  };
  // 카드 전표 미리 입력(사용자 2026-11-30): 사용 월 n월분을 처리하는 회차 = 「카드 전표」 표시한 반복 업무의 n+1월 회차. 그 회차의 자료 받은 날로 센다.
  const cardRt = new Set((wl.routines ?? []).filter((x) => x.ledger === "card").map((x) => x.id));
  const gotOf = (ym: string) => { const nx = addDays(monthRange(ym)[1], 1).slice(0, 7); return wl.todos.find((t) => !t.deleted && t.fromRoutine && cardRt.has(t.fromRoutine.split("|")[0]!) && t.due?.startsWith(nx) && t.gotOn)?.gotOn ?? null; };
  const cardHtml = () => {
    const cs = lg && r.kind !== "year" ? cardByUseMonth(lg, r.start, r.end, gotOf) : [];
    if (!cs.length) return "";
    const g = cs.some((c) => c.got);
    return grid(["사용 월", "카드 전표|n", "사용 월 안 입력|n", ...(g ? ["자료 받기 전 입력|n"] : []), "이 기간 입력|n"], cs.map((c) => `<tr><td>${+c.ym.slice(5, 7)}월분</td><td class="n">${cnt(c.n)}건</td><td class="n">${cnt(c.inMonth)}건</td>${g ? `<td class="n">${c.beforeGot === null ? "–" : `${cnt(c.beforeGot)}건(${md(c.got!)} 받음)`}</td>` : ""}<td class="n">${cnt(c.inPeriod)}건</td></tr>`))
      + `<p class="note">카드 전표: 분개장 외부자료 코드 88, 사용 월 = 전표일자 달, 입력일 기준.${g ? " 자료 받은 날은 「카드 전표」로 표시한 반복 업무의 다음 달 회차에 적은 날." : ""}</p>`;
  };
  const srcLine = (c: { bySrc: { src: string; n: number }[] }) => `자료 출처별: ${c.bySrc.map((x) => `${x.src} ${cnt(x.n)}건`).join(" · ")}(분개장 외부자료 코드 기준${c.bySrc.some((x) => x.src === "기타소득") ? ", 기타소득은 직접 입력 전표 중 적요에 「기타소득…예수」가 있는 것" : ""})`;
  // 영업외 수익(장부, 분개장 부서 코드별): 예전 프로그램처럼 경영관리 등 매출 없는 부서의 영업외 수익(정부지원금·이자 등)을 그 부서 성과로(사용자 2026-12-01).
  const nonOpHtml = () => {
    const ds = lg?.nonOp ? nonOpByDept(lg.nonOp, r.start, r.end) : [];
    if (!ds.length) return "";
    const rows = ds.flatMap((d) => d.accounts.map((a, i) => `<tr>${i === 0 ? `<td rowspan="${d.accounts.length}">${esc(d.name)}</td>` : ""}<td>${esc(a.name)}</td><td class="n">${amt(a.amount)}</td></tr>`));
    const tot = ds.reduce((s, d) => s + d.total, 0);
    return grid(["부서", "계정", "금액|n"], rows, `<tr><td colspan="2">계</td><td class="n">${amt(tot)}</td></tr>`)
      + `<p class="note">위하고 분개장 영업외 수익 계정을 분개장 부서 코드로 나눈 값(장부 그대로, ${word} 전표일자 기준). 매출이 없는 경영관리 부서로 잡힌 정부지원금·이자 등은 경영관리 성과로 봅니다. 회사 영업이익에는 들어가지 않고 세전 이익에 더해집니다.</p>`;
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
  const allLines = lines(r);
  const lineOf = (key: string) => allLines.find((l) => l.item.key === key);
  const decHtml = () => {
    const ds = decisionRows(wl, r.kind, r.start, r.end).filter((d) => !lineOf(`r:${d.id}`)?.hidden);
    return ds.length ? grid(["결정일", "대표 결정", "관련 업무", "보고 자료"], ds.map((d) => { const l = lineOf(`r:${d.id}`), ed = l && l.state !== "자동" && l.state !== "새 항목";
      return `<tr><td>${md(d.date)}</td><td>${esc(ed ? l!.text.replace(/^대표 결정:\s*/, "") : d.what)}</td><td>${ed ? "" : esc(d.about)}</td><td>${esc(d.mine) || "–"}</td></tr>`; })) : ""; };
  const needHtml = () => (need.length ? grid(["업무", "결재·결정 요청", "기한"], need.map((u) => { const nx = latestNext(u, r.end); return `<tr><td>${esc(u.title)}</td><td>${esc(pendingDecision(u, r.end)!)}</td><td>${nx?.due ? md(nx.due) : "–"}</td></tr>`; })) : "");
  const trig = () => { if (r.kind === "week") return ""; const ts = triggerCounts(wl, r.kind, r.start, r.end); return ts.length ? `<p class="plain">업무 계기: ${ts.map((t) => `${TRIGGER_NAME[t.trigger as keyof typeof TRIGGER_NAME] ?? t.trigger} ${[t.total ? `${cnt(t.total)}건 중 ${cnt(t.done)}건 완료` : "", t.routine ? `정기 ${cnt(t.routine)}건` : ""].filter(Boolean).join(" · ")}`).join(", ")}</p>` : ""; };
  const metrics = (n: number) => {
    const ms = monthMetrics(wl, periodOf("month", r.end).start, n, kAsOf, lg ? (ym) => ledgerCount(lg, ...monthRange(ym)).n > 0 : undefined);
    if (!ms.length) return "";
    const lgOf = (ym: string) => (lg ? ledgerCount(lg, ...monthRange(ym)).n : null);
    const dl = ms.some((m) => m.dataLate);
    // 입력 소요일(사용자 2026-11-30 「입력 습관」): 전표일자 달 기준 중앙값. 세금계산서·카드만(직접 입력은 성격이 섞여 뺌).
    // 다음 달 말일이 지나지 않은 달은 아직 안 넣은 전표가 빠져 짧게 나오므로 셈하지 않는다(카드는 보통 다음 달 중순에 입력).
    const lagReady = (ym: string) => addDays(monthRange(addDays(monthRange(ym)[1], 1).slice(0, 7))[1], 0) < asOf;
    const lagOf = (ym: string) => (lg && lagReady(ym) ? ledgerLag(lg, ym).filter((x) => x.src === "전자세금계산서" || x.src === "카드") : []);
    const lagOn = ms.some((m) => lagOf(m.month).length);
    const leadOf = (ym: string) => leadSummary(wl, ...monthRange(ym));
    const leadOn = ms.some((m) => leadOf(m.month));
    return grid(["월", "월 결산 소요일|n", "재작업|n", "오지급 방지|n", "기한 준수|n", ...(dl ? ["자료 늦음|n"] : []), ...(pr ? ["지급요청 승인|n"] : []), ...(lg ? ["장부 전표|n"] : []), ...(lagOn ? ["입력 소요일|n"] : []), ...(leadOn ? ["할 일 처리 소요일|n"] : [])], ms.map((m) => `<tr><td>${+m.month.slice(5, 7)}월</td><td class="n">${m.closeDays == null ? "–" : `${cnt(m.closeDays)}일`}</td><td class="n">${cnt(m.redo)}건</td><td class="n">${cnt(m.corrected)}건</td><td class="n">${m.keptTotal ? `${cnt(m.kept)}/${cnt(m.keptTotal)}` : "–"}</td>${dl ? `<td class="n">${cnt(m.dataLate)}회</td>` : ""}${pr ? `<td class="n">${cnt(payReviewCount(pr, ...monthRange(m.month), wl.payApproved))}건</td>` : ""}${lg ? `<td class="n">${cnt(lgOf(m.month)!)}건</td>` : ""}${lagOn ? `<td class="n sm">${lagOf(m.month).map((x) => `${x.src === "카드" ? "카드" : "계산서"} ${cnt(x.median)}일`).join("<br>") || "–"}</td>` : ""}${leadOn ? `<td class="n">${(() => { const x = leadOf(m.month); return x ? `${leadText(x.median)}(${cnt(x.n)}건)` : "–"; })()}</td>` : ""}</tr>`))
      + `<p class="note">매달 같은 기준으로 셉니다.${lg ? ` 장부 전표: ${lgNote}.` : ""}${lagOn ? " 입력 소요일: 전표일자부터 입력일까지 날수의 중앙값(그 달 전표일자 기준, 다음 달 말일이 지난 달만)." : ""}${pr ? ` 지급요청 승인: ${prNote}.` : ""}${leadOn ? " 할 일 처리 소요일: 그 달 완료한 할 일의 등록 시각→완료를 누른 시각 중앙값(정기 업무는 자료 받은 날→완료, 자료 받을 곳이 없는 정기 업무와 기한을 정해 둔 할 일은 뺌)." : ""}</p>`;
  };
  const aheadHtml = () => (ahead.length ? grid(["처리일", "업무", "대표 보고일", "진행 상태"], ahead.map((x) =>
    `<tr><td class="d">${d2(x.did)}</td><td>${esc(x.what)}</td><td class="d">${x.told ? d2(x.told) : "–"}</td><td>${x.asked ? `${d2(x.did)} 처리, ${d2(x.asked)} 대표 문의 때 이미 ${x.asked >= x.did ? "완료" : "진행 중"}` : esc(STATE_LABEL[x.state] ?? x.state)}</td></tr>`)) : "");
  // 근거 메일(사용자 2026-12-01): 대표가 메일을 열 수 없으니 적어 둔 날짜·상대·제목·요지를 표로. 메일 주소는 싣지 않는다.
  const mailHtml = () => {
    const ms = p.entries.flatMap((e) => (e.detail?.evidence ?? []).filter((x) => x.mail).map((x) => ({ m: x.mail!, e }))).sort((a, b) => (a.m.date < b.m.date ? -1 : 1));
    return ms.length ? grid(["날짜", "구분", "상대", "제목", "요지", "관련 업무"], ms.map(({ m, e }) => `<tr><td class="d">${md(m.date)}</td><td>${m.dir}</td><td>${esc(m.who)}</td><td>${esc(m.subject)}</td><td>${esc(m.gist)}</td><td>${esc(e.text)}</td></tr>`)) : "";
  };
  const achRefs = new Set(ach.flatMap((l) => l.item.refs));
  const notAch = (xs: Line[]) => xs.filter((l) => !l.item.refs.length || !l.item.refs.every((x) => achRefs.has(x)));

  if (!ls.length && !p.entries.length && !kept.length && !mi.rows.length && !ahead.length && !(lc && lc.n)) add("이 기간 기록 없음", `<p class="plain">이 기간에 적은 업무일지가 없습니다.</p>`);
  else if (r.kind === "week") {
    add("주요 성과", achSec(sec("1c"), sec("1l")) + (notAch(sec("1d")).length ? sub(5, "대표 결정 사항", decList(notAch(sec("1d")))) : "") || `<p class="plain">${word} 결과가 확인된 성과 없음</p>`);
    add("결재·결정 요청", reqTable(sec("4")));
    attach();
    add("이슈 및 조치", issueTable(notAch(sec("2"))));
    add("자체 수행 업무", aheadHtml());
    add("정기 업무 처리 현황", routine(["기한 준수", keptHtml()], ["장부 전표 처리", ledgerHtml()]));
    add("진행 업무 및 차주 계획", openTable(sec("3")) + check());
    add("주간 업무 내역", logTable(sec("1")));
    add("근거 메일", mailHtml());
  } else if (r.kind === "month") {
    add("주요 성과", achSec(ls.filter((l) => l.item.sec === "2" && l.item.key.startsWith("a:")), sec("2l")) || `<p class="plain">${word} 결과가 확인된 성과 없음</p>`);
    add("영업외 수익(장부, 부서별)", nonOpHtml());
    add("결재·결정 요청", needHtml());
    add("대표 결정 사항", decHtml());
    attach();
    add("자체 수행 업무", aheadHtml());
    add("정기 업무 처리 현황", routine(["기한 준수", keptHtml()], ["분야별 정기 업무", kvTable(sec("1"), ["분야", "내용"])], qtyHtml(wl, r, today), ["장부 전표 처리", ledgerHtml()], redoHtml(wl, r, allLines, today)) + trig());
    add("월별 관리 지표", metrics(6));
    add("개선 과제 진행", kvTable(sec("4"), ["업무", "내용"]));
    add("완료·종료 사안 후속 기록", kvTable(sec("4f"), ["업무", "내용"]));
    add("차월 중점 관리", openTable(sec("5")) + check());
    add("근거 메일", mailHtml());
  } else {
    const yg = yearGrid(wl, r.start.slice(0, 4), kAsOf);
    add("주요 성과 사례", achSec(sec("2")) || `<p class="plain">${word} 결과가 확인된 성과 없음</p>`);
    add("영업외 수익(장부, 부서별)", nonOpHtml());
    add("대표 결정 사항", decHtml());
    attach();
    add("비매출 기여", [["3a", "의사결정 지원"], ["3b", "리스크 사전 발견"], ["3c", "반복 업무 개선"]].filter(([s]) => sec(s!).length).map(([s, t], i) => sub(i, t!, kvTable(sec(s!), ["업무", "상태"]).replace(/<td>상태: /g, "<td>"))).join("") + trig());
    add("자체 수행 업무", aheadHtml());
    add("정기 업무 기한 준수(월별)", yg.length ? grid(["업무", ...Array.from({ length: 12 }, (_, i) => `${i + 1}`)], yg.map((g) => `<tr><td>${esc(g.task)}</td>${g.months.map((m) => `<td class="c">${m}</td>`).join("")}</tr>`)) + `<p class="note">● 모두 기한 내 · ○ 지연 회차 있음 · 빈칸 기록 없음</p>` : "");
    add("월별 관리 지표", metrics(12));
    add("장부 전표 처리(월별)", ledgerYearHtml());
    add("처리량·재작업(연 합계)", qtyHtml(wl, r, today) + redoHtml(wl, r, allLines, today));
    add("담당 업무 범위", kvTable(sec("1"), ["분야", "내용"]));
    add("이월 과제", openTable(sec("4")));
  }
  if (attachAt >= 0 && attachAt < body.length) body.splice(attachAt, 0, `<h2 class="wl-attach">붙임</h2>`);

  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  return `<article class="doc kdoc wl-doc">
<header class="kdoc-head">${draft ? `<p class="wl-draft">초안</p>` : ""}<h1 class="kdoc-title">${r.kind === "week" ? "업무 보고" : "업무 실적 및 성과 보고"}(${KIND_LABEL[r.kind]})</h1><div class="kdoc-top">${approve}</div></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo(r, today)}</td><th>작성일</th><td>${dot(today)}</td></tr>
<tr><th>수신</th><td>대표이사</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>보고 기간</th><td colspan="3">${periodLabel(r.kind, r.start, r.end)}${r.end > today ? ` (${md(today)} 기준)` : ""}</td></tr>
</table>
<section class="gist-sec gist-box"><h2>보고 요약</h2>${gist}</section>
${body.join("\n")}
</article>`;
}

/** 지급 전에 바로잡은 금액: 「돈을 지킴」 성과의 원자료 금액 합(절감·수익으로 부르지 않음). */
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
function qtyHtml(wl: Worklog, r: Report, today: string): string {
  const kind = r.kind === "year" ? "year" : "month";
  const p = aggregate(wl, kind, r.start, r.end);
  if (!p.qty.length) return "";
  const pv = prevPeriod(kind, r.start), prev = aggregate(wl, kind, pv.start, pv.end);
  const cmp = new Map(compareQty(p.qty, prev.qty).map((c) => [`${c.item}|${c.unit}`, c.prev]));
  const site = p.qty.some((q) => q.site);
  const [now, before] = [periodWord(kind, r.start, r.end, today), kind === "year" ? "전년" : "전월"];
  const src = (q: (typeof p.qty)[number]) => (!q.site ? "일지" : q.site === q.amount ? "처리 기록" : `일지 ${cnt(q.amount - q.site)} · 처리 기록 ${cnt(q.site)}`);
  return sub(0, "처리량(같은 항목끼리만, 서로 더하지 않음)", grid(["항목", `${now}|n`, `${before}|n`, ...(site ? ["출처"] : [])], p.qty.map((q) => {
    const pvv = cmp.get(`${q.item}|${q.unit}`);
    return `<tr><td>${esc(q.item)}</td><td class="n">${esc(withUnit(q.amount, q.unit))}</td><td class="n">${pvv == null ? "–" : `${esc(withUnit(pvv, q.unit))}`}</td>${site ? `<td class="sm">${src(q)}</td>` : ""}</tr>`;
  })) + (site ? `<p class="note">처리 기록: 대량이체 처리·대표 보고 작성·근거 대조·보고 수정 횟수를 그대로 셉니다. 일지로 옮긴 기록은 한 번만 셉니다.</p>` : ""));
}
/** 다시 작업: 원인별. 두 달 모두 기록이 있을 때만 전월 칸. 사람 이름은 넣지 않는다. */
function redoHtml(wl: Worklog, r: Report, ls: Line[], today: string): string {
  const kind = r.kind === "year" ? "year" : "month";
  const p = aggregate(wl, kind, r.start, r.end);
  if (!p.redo.length) return "";
  // 줄(m1r:)을 빼면 그 원인을 빼고, 고친 줄이 있으면 고친 문장 그대로 싣는다(검토 2026-11-30).
  const rl = ls.filter((l) => l.item.key.startsWith("m1r:"));
  if (rl.length && rl.every((l) => l.hidden)) return "";
  if (rl.some((l) => !l.hidden && l.state !== "자동" && l.state !== "새 항목")) return sub(1, "다시 작업(원인별 기록 수)", listTable(rl.filter((l) => !l.hidden), ""));
  const off = new Set(rl.filter((l) => l.hidden).map((l) => l.item.key.slice(4)));
  const pv = prevPeriod(kind, r.start), prev = aggregate(wl, kind, pv.start, pv.end);
  const both = prev.redo.length > 0;
  const [now, before] = [periodWord(kind, r.start, r.end, today), kind === "year" ? "전년" : "전월"];
  // 네 원인(내 실수 포함)을 모두 싣는다(검토 반영 2026-11-30). 사람 이름은 넣지 않는다.
  return sub(1, "다시 작업(원인별 기록 수)", grid(["원인", `${now}|n`, ...(both ? [`${before}|n`] : [])], REDO_CAUSES.filter((c) => !off.has(c)).map((c) =>
    `<tr><td>${esc(c)}</td><td class="n">${cnt(p.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>${both ? `<td class="n">${cnt(prev.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>` : ""}</tr>`)));
}

/** 기한표(제안 4): 화면 참고용. */
export const deadlineTable = (wl: Worklog, start: string, end: string) => {
  const rs = deadlineRows(wl, start, end);
  return rs.length ? grid(["지급일", "일", "한 날", "기한"], rs.map((x) => `<tr><td>${md(x.due)}</td><td>${esc(x.type)}</td><td>${md(x.date)}</td><td>${x.onTime ? "지킴" : "늦음"}</td></tr>`)) : "";
};

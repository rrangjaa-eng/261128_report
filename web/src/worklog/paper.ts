// 업무 성과 보고 문서: 대표 보고와 같은 결재 양식(결재란·제목·문서 정보·보고 요지·1. 2. 3.·괘선 표·끝.).
// 대표가 성과로 알아보게(사용자 2026-11-30): 확인된 성과를 맨 앞, 업무량은 뒤. 숫자는 원본 일지에서 다시 센 것만.
// 인쇄에는 원본 일지 글·메모·증빙 주소를 넣지 않는다(보고 줄과 근거 이름만).
import type { Metric, Report, Worklog } from "./model";
import { IMPACTS, IMPACT_TITLE, KIND_LABEL, MONEY_IN, REDO_CAUSES } from "./model";
import { aggregate, compareQty, dot, latestNext, md, pendingDecision, periodLabel, periodOf, prevPeriod, units, type Unit } from "./aggregate";
import { impactOf, lines, priorityCheck, story, type Line } from "./draft";
import { aheadRows, decisionRows, moneyIn, keptRows, keptSummary, monthMetrics, triggerCounts, yearGrid } from "./measures";
import { deadlineRows } from "./events";
import { esc } from "../report/format";
import { grid, item, sub } from "../report/docs";

const nf = (v: number) => v.toLocaleString("ko-KR");
const docNo = (r: Report, d: string) => `업무-${d.replace(/-/g, "").slice(2)}-${r.kind[0]!.toUpperCase()}${r.version > 1 ? `-${r.version}판` : ""}`;
const head = (t: string) => esc(t.split(" — ")[0]!);
const rows = (ls: Line[]) => ls.map((l, i) => `<tr><td class="n">${i + 1}</td><td>${esc(l.text).replace(/\n/g, "<br>")}</td></tr>`);
const listTable = (ls: Line[], empty: string) => (ls.length ? grid(["번호", "내용"], rows(ls), "", false) : `<p class="plain">${empty}</p>`);

/** 화면·인쇄용 문서. 확정본은 얼린 문서를 그대로 쓴다. */
export function reportHtml(r: Report, wl: Worklog, today: string): string {
  if (r.confirmed) return r.confirmed.html;
  return buildHtml(r, wl, today, true);
}

export function buildHtml(r: Report, wl: Worklog, today: string, draft: boolean): string {
  const p = aggregate(wl, r.kind, r.start, r.end);
  const ls = lines(r).filter((l) => !l.hidden);
  const sec = (...ss: string[]) => ls.filter((l) => ss.includes(l.item.sec));
  const ach = ls.filter((l) => /^(a|s):/.test(l.item.key));
  const need = p.open.filter((u) => pendingDecision(u, r.end));
  const asOf = today < r.end ? today : r.end;
  const kept = keptRows(wl, r.start, r.end, asOf), ksum = keptSummary(kept);
  const kOk = ksum.reduce((a, x) => a + x.kept, 0), kAll = ksum.reduce((a, x) => a + x.total, 0);
  const unitBy = new Map(units(wl).map((u) => [u.key, u]));
  const unitOfLine = (l: Line) => unitBy.get(l.item.key.replace(/^(a|s):/, ""));
  const saved = moneyKept(ach.map(unitOfLine).filter((u): u is Unit => !!u), r.end);
  // 받아 온 돈·줄어든 세금·비용: 이 기간에 확정된 금액만 합계(결정 금액은 따로).
  const mi = moneyIn(wl, r.start, r.end);
  const miSum = MONEY_IN.map((t) => ({ t, sum: mi.rows.filter((x) => x.type === t).reduce((a, x) => a + x.amount, 0), n: mi.rows.filter((x) => x.type === t).length })).filter((x) => x.n);
  const miLine = miSum.map((x) => `${IMPACT_TITLE[x.t]} 확정 ${nf(x.sum)}원`).join(", ");
  // 지시 없이 스스로 한 일(사용자 2026-11-30): 날짜를 나란히, 판단 문구 없이. 없으면 절을 만들지 않는다.
  const ahead = aheadRows(wl, r.start, r.end);
  const d2 = (x: string) => md(x);
  const aheadAdd = () => { if (ahead.length) add("지시 없이 스스로 한 일", grid(["처리한 날", "한 일", "대표께 알린 날", "지금 상태"], ahead.map((x) =>
    `<tr><td>${d2(x.did)}</td><td>${esc(x.what)}</td><td>${x.told ? d2(x.told) : "–"}</td><td>${x.asked ? `${d2(x.did)} 처리, ${d2(x.asked)} 대표 문의 때 이미 ${x.asked >= x.did ? "완료" : "진행 중"}` : esc(x.state)}</td></tr>`), "", false)); };
  const moneyHtml = () => {
    if (!mi.rows.length && !mi.decided.length) return "";
    const tbl = mi.rows.length ? grid(["날짜", "사안", "구분", "확정 금액|n", "근거"], mi.rows.map((x) => `<tr><td>${md(x.date)}</td><td>${esc(x.title)}</td><td>${IMPACT_TITLE[x.type]}</td><td class="n">${nf(x.amount)}원</td><td>${esc(x.basis)}</td></tr>`), "", false) : `<p class="plain">이 기간에 확정된 금액 없음</p>`;
    const dec = mi.decided.length ? `<p class="note">결정만 되고 아직 확정 전(아직 안 들어옴·신고 전 예상, 합계에 넣지 않음): ${mi.decided.map((x) => `${esc(x.title)} ${nf(x.amount)}원`).join(", ")}</p>` : "";
    return sub(0, `받아 온 돈·줄어든 세금·비용${miLine ? ` — ${miLine}` : ""}`, tbl + `<p class="note">확정 금액은 입금 전표·세금 신고 등 근거 번호가 있는 것만, 들어오거나 반영된 기간에 셉니다. 연간 환산하지 않습니다.</p>` + dec);
  };
  const word = r.kind === "week" ? "이번 주" : r.kind === "month" ? "이번 달" : "올해";

  // 보고 요지(가-2): 세 줄, 줄마다 숫자 하나.
  const gist = grid(["구분", "내용", "건수|n"], [
    `<tr class="strong"><td class="q">확인된 성과</td><td class="a">${ach.length ? ach.slice(0, 3).map((l) => head(l.text)).join("<br>") + (ach.length > 3 ? `<br>외 ${ach.length - 3}건` : "") + (miLine ? `<br>${miLine}` : "") + (saved ? `<br>지급 전에 바로잡은 금액 ${nf(saved.sum)}원` : "") : miLine || `${word} 확인된 성과 없음`}</td><td class="n">${nf(p.achievements.length)}건</td></tr>`,
    `<tr><td class="q">지킨 것</td><td class="a">${ksum.length ? ksum.map((x) => `${esc(x.task)} ${x.kept}/${x.total}`).join("<br>") : kept.length ? `아직 기한 전 ${kept.length}건(기한이 지나면 셈)` : "약속한 기한이 있는 정기 업무 기록 없음"}</td><td class="n">${kAll ? `${kOk}/${kAll}회` : "–"}</td></tr>`,
    `<tr><td class="q">대표께 필요한 것</td><td class="a">${need.length ? need.slice(0, 3).map((u) => `${esc(u.title)}: ${esc(pendingDecision(u, r.end)!)}`).join("<br>") : "없음"}</td><td class="n">${nf(need.length)}건</td></tr>`,
  ], "", false) + `<p class="note">성과는 결과가 확인된 이슈·개선만 셉니다(한 건은 한 번만). 업무 기록 ${nf(p.entries.length)}건·처리량은 성과와 더하지 않습니다.</p>`;

  const body: string[] = [];
  let no = 0;
  // 절 안의 가·나·다는 실제로 나온 순서대로 다시 매긴다(빈 하위 절이 있어도 건너뛰지 않게).
  const KO = "가나다라마바사아자차카타파하";
  const add = (title: string, html: string) => { let k = 0; body.push(item(++no, title, html.replace(/<span class="ko">[^<]*\.<\/span>/g, () => `<span class="ko">${KO[k++] ?? k}.</span>`))); };
  const check = () => {
    const pc = priorityCheck(wl, p);
    if (!pc.length) return "";
    return sub(9, `지난 ${r.kind === "week" ? "주" : "달"} 우선순위는 어떻게 됐나`, grid(["사안", "이번 결과"], pc.map((x) => `<tr><td>${esc(x.title)}</td><td>${x.result}</td></tr>`), "", false));
  };
  // 확인된 성과를 회사에 남은 것으로 묶음(가-1). 문장·금액은 그대로.
  const grouped = (xs: Line[], empty: string) => {
    if (!xs.length) return `<p class="plain">${empty}</p>`;
    const groups = [...IMPACTS, null].map((t) => ({ t, xs: xs.filter((l) => (impactOf(unitOfLine(l)!, r.end)?.type ?? null) === t) })).filter((g) => g.xs.length);
    return groups.map((g, i) => sub(i, `${g.t ? IMPACT_TITLE[g.t] : "그 밖의 성과"} ${g.xs.length}건${g.t === "돈을 지킴" && saved ? ` — 지급 전에 바로잡은 금액 ${nf(saved.sum)}원(원자료 값${saved.own ? `, 본인 기록 ${saved.own}건 포함` : ""})` : ""}`, listTable(g.xs, ""))).join("") + bars(xs.map(unitOfLine).filter((u): u is Unit => !!u), r.end);
  };
  const keptHtml = () => (kept.length ? grid(["업무", "약속한 기한", "실제", "지킴"], kept.map((k) => `<tr><td>${esc(k.task)}</td><td>${md(k.due)}</td><td>${k.done ? md(k.done) : "안 함"}</td><td>${k.kept === null ? "기한 전" : k.kept ? "지킴" : "못 지킴"}</td></tr>`), "", false) : `<p class="plain">약속한 기한이 있는 정기 업무 기록 없음</p>`);
  const decHtml = () => { const ds = decisionRows(wl, r.kind, r.start, r.end); return ds.length ? grid(["결정한 날", "대표 결정", "사안", "내가 준비한 자료"], ds.map((d) => `<tr><td>${md(d.date)}</td><td>${esc(d.what)}</td><td>${esc(d.about)}</td><td>${esc(d.mine) || "–"}</td></tr>`), "", false) : `<p class="plain">없음</p>`; };
  const needHtml = () => (need.length ? grid(["사안", "필요한 결정", "기한"], need.map((u) => { const nx = latestNext(u, r.end); return `<tr><td>${esc(u.title)}</td><td>${esc(pendingDecision(u, r.end)!)}</td><td>${nx?.due ? md(nx.due) : "–"}</td></tr>`; }), "", false) : `<p class="plain">없음</p>`);
  const trig = () => { if (r.kind === "week") return ""; const ts = triggerCounts(wl, r.kind, r.start, r.end); return ts.length ? sub(8, "시작 계기", `<p class="plain">${ts.map((t) => `${t.trigger} ${[t.total ? `${t.total}건 중 ${t.done}건 결과 확인` : "", t.routine ? `정기 ${t.routine}건` : ""].filter(Boolean).join(" · ")}`).join(", ")}</p>`) : ""; };
  const metrics = (n: number) => {
    const ms = monthMetrics(wl, periodOf("month", r.end).start, n, asOf);
    if (!ms.length) return `<p class="plain">쌓인 값 없음</p>`;
    return grid(["달", "월 마감 날수|n", "다시 작업|n", "지급 전 바로잡음|n", "기한 지킴|n"], ms.map((m) => `<tr><td>${+m.month.slice(5, 7)}월</td><td class="n">${m.closeDays == null ? "–" : `${m.closeDays}일`}</td><td class="n">${m.redo}건</td><td class="n">${m.corrected}건</td><td class="n">${m.keptTotal ? `${m.kept}/${m.keptTotal}` : "–"}</td></tr>`), "", false)
      + `<p class="note">매달 같은 기준으로 셉니다.${ms.length < 3 ? " 세 달이 쌓이기 전이라 값만 보입니다." : ""}</p>`;
  };

  if (!ls.length && !kept.length) add("이 기간 기록 없음", `<p class="plain">이 기간에 적은 업무일지가 없습니다.</p>`);
  else if (r.kind === "week") {
    add("확인된 성과", moneyHtml() + grouped(sec("1c"), "이번 주 확인된 성과 없음") + (sec("1d").length ? sub(5, "받은 경영진 결정", listTable(sec("1d"), "")) : ""));
    add("지킨 것", keptHtml());
    add("대표께 필요한 것", listTable(sec("4"), "없음"));
    aheadAdd();
    add("문제 발견과 내 조치", listTable(sec("2"), "없음"));
    add("진행 중과 다음 주 우선순위", listTable(sec("3"), "없음") + check());
    add("이번 주 업무 기록", listTable(sec("1"), "없음"));
  } else if (r.kind === "month") {
    add("확인된 성과", moneyHtml() + grouped(ls.filter((l) => l.item.sec === "2" && l.item.key.startsWith("a:")), "이번 달 확인된 성과 없음"));
    add("대표께서 내린 결정", decHtml());
    add("대표께 필요한 것", needHtml());
    aheadAdd();
    add("지킨 것", keptHtml());
    add("매달 같은 기준 지표", metrics(6));
    add("정기 운영", listTable(sec("1", "1r"), "없음") + monthQty(wl, r) + monthRedo(wl, r) + trig());
    add("반복 이슈·개선 진행", listTable(sec("4"), "없음"));
    add("다음 달 중점(후속 관리)", listTable(sec("5"), "없음") + check());
  } else {
    const yg = yearGrid(wl, r.start.slice(0, 4), asOf);
    add("대표 사례", moneyHtml() + listTable(sec("2"), "올해 결과가 확인된 건 없음") + bars(sec("2").map(unitOfLine).filter((u): u is Unit => !!u), r.end));
    add("매출 외 기여", [["3a", "의사결정 지원"], ["3b", "리스크 사전 발견"], ["3c", "반복 업무 개선"]].map(([s, t], i) => sub(i, t!, listTable(sec(s!), "없음"))).join("") + trig());
    add("대표께서 내린 결정", decHtml());
    aheadAdd();
    add("지킨 것(정기 업무 × 달)", yg.length ? grid(["업무", ...Array.from({ length: 12 }, (_, i) => `${i + 1}`)], yg.map((g) => `<tr><td>${esc(g.task)}</td>${g.months.map((m) => `<td class="c">${m}</td>`).join("")}</tr>`), "", false) + `<p class="note">● 모두 기한 안 · ○ 못 지킨 회차 있음 · 빈칸 기록 없음</p>` : `<p class="plain">약속한 기한이 있는 정기 업무 기록 없음</p>`);
    add("매달 같은 기준 지표", metrics(12));
    add("업무 범위", listTable(sec("1"), "없음"));
    add("남은 과제", listTable(sec("4"), "없음"));
  }

  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  return `<article class="doc kdoc wl-doc">
${draft ? `<p class="wl-draft">초안</p>` : ""}<div class="kdoc-top">${approve}</div>
<h1 class="kdoc-title">업무 성과 보고(${KIND_LABEL[r.kind]})</h1>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo(r, today)}</td><th>작성일</th><td>${dot(today)}</td></tr>
<tr><th>수신</th><td>대표이사</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>보고 기간</th><td colspan="3">${periodLabel(r.kind, r.start, r.end)}${r.end > today ? ` (${md(today)} 기준)` : ""}</td></tr>
</table>
<section class="gist-sec"><h2>보고 요지</h2>${gist}</section>
${body.join("\n")}
<p class="end-only">끝.</p>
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
<text x="0" y="15" font-size="11">전</text><rect x="22" y="5" width="${w(m.before!)}" height="13" fill="#888"/><text x="${28 + w(m.before!)}" y="15" font-size="11">${nf(m.before!)}${esc(m.unit)}</text>
<text x="0" y="37" font-size="11">후</text><rect x="22" y="27" width="${w(m.after!)}" height="13" fill="#000"/><text x="${28 + w(m.after!)}" y="37" font-size="11">${nf(m.after!)}${esc(m.unit)}</text></svg></figure>`;
  };
  return sub(7, "전후 비교", `<div class="wl-bars">${ms.map(one).join("")}</div>`);
}

/** 처리량: 같은 항목·단위끼리만. 전월과 같은 항목이 있을 때만 비교 칸을 채운다. */
function monthQty(wl: Worklog, r: Report): string {
  const p = aggregate(wl, "month", r.start, r.end);
  if (!p.qty.length) return "";
  const pv = prevPeriod("month", r.start), prev = aggregate(wl, "month", pv.start, pv.end);
  const cmp = new Map(compareQty(p.qty, prev.qty).map((c) => [`${c.item}|${c.unit}`, c.prev]));
  return sub(0, "처리량(같은 항목끼리만, 서로 더하지 않음)", grid(["항목", "이번 달|n", "전월|n"], p.qty.map((q) => {
    const pvv = cmp.get(`${q.item}|${q.unit}`);
    return `<tr><td>${esc(q.item)}</td><td class="n">${nf(q.amount)}${esc(q.unit)}</td><td class="n">${pvv == null ? "–" : `${nf(pvv)}${esc(q.unit)}`}</td></tr>`;
  }), "", false));
}
/** 다시 작업: 원인별. 두 달 모두 기록이 있을 때만 전월 칸. 사람 이름은 넣지 않는다. */
function monthRedo(wl: Worklog, r: Report): string {
  const p = aggregate(wl, "month", r.start, r.end);
  if (!p.redo.length) return "";
  const pv = prevPeriod("month", r.start), prev = aggregate(wl, "month", pv.start, pv.end);
  const both = prev.redo.length > 0;
  // 네 원인(내 실수 포함)을 모두 싣는다(검토 반영 2026-11-30). 사람 이름은 넣지 않는다.
  return sub(1, "다시 작업(원인별 기록 수)", grid(["원인", "이번 달|n", ...(both ? ["전월|n"] : [])], REDO_CAUSES.map((c) =>
    `<tr><td>${esc(c)}</td><td class="n">${nf(p.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>${both ? `<td class="n">${nf(prev.redo.find((y) => y.cause === c)?.entries ?? 0)}건</td>` : ""}</tr>`), "", false));
}

/** 기한표(제안 4): 화면 참고용. */
export const deadlineTable = (wl: Worklog, start: string, end: string) => {
  const rs = deadlineRows(wl, start, end);
  return rs.length ? grid(["지급일", "일", "한 날", "기한"], rs.map((x) => `<tr><td>${md(x.due)}</td><td>${esc(x.type)}</td><td>${md(x.date)}</td><td>${x.onTime ? "지킴" : "늦음"}</td></tr>`), "", false) : "";
};

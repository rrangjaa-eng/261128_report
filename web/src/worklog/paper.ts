// 업무 성과 보고 문서: 대표 보고와 같은 결재 양식(결재란·제목·문서 정보·보고 요지·1. 2. 3.·괘선 표·끝.).
// 대표가 성과로 알아보게(사용자 2026-11-30): 확인된 성과를 맨 앞, 업무량은 뒤. 숫자는 원본 일지에서 다시 센 것만.
// 인쇄에는 원본 일지 글·메모·증빙 주소를 넣지 않는다(보고 줄과 근거 이름만).
import type { Report, Worklog } from "./model";
import { KIND_LABEL, REDO_CAUSES } from "./model";
import { aggregate, compareQty, dot, md, pendingDecision, periodLabel, prevPeriod } from "./aggregate";
import { lines, priorityCheck, qtyText, type Line } from "./draft";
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
  const onTime = sec("1t");
  const need = p.open.filter((u) => pendingDecision(u, r.end));
  const qtyTop = p.qty.slice(0, 3).map(qtyText).join(", ");

  // 보고 요지: 대표가 볼 순서 = 성과 → 결정 필요 → 진행 중 → 정기 운영
  const gist = grid(["구분", "내용", "건수|n"], [
    `<tr class="strong"><td class="q">확인된 성과</td><td class="a">${ach.length ? ach.slice(0, 3).map((l) => head(l.text)).join("<br>") + (ach.length > 3 ? `<br>외 ${ach.length - 3}건` : "") : "이 기간 결과가 확인된 건 없음"}</td><td class="n">${nf(p.achievements.length)}건</td></tr>`,
    `<tr><td class="q">대표 결정 필요</td><td class="a">${need.length ? need.slice(0, 3).map((u) => esc(u.title)).join("<br>") : "없음"}</td><td class="n">${nf(need.length)}건</td></tr>`,
    `<tr><td class="q">진행 중</td><td class="a">${p.open.length ? "아래 후속 관리 참조" : "없음"}</td><td class="n">${nf(p.open.length)}건</td></tr>`,
    `<tr><td class="q">정기 운영</td><td class="a">${[...onTime.map((l) => esc(l.text.replace(/^\[기한·시간\] /, "").replace(/ — 사이트 기록$/, ""))), qtyTop ? `처리량: ${esc(qtyTop)}${p.qty.length > 3 ? " 등" : ""}` : ""].filter(Boolean).join("<br>") || "기록 없음"}</td><td class="n">기록 ${nf(p.entries.length)}건</td></tr>`,
  ], "", false) + `<p class="note">성과는 결과가 확인된 이슈·개선만 셉니다. 업무 기록 수·처리량·성과 건수는 서로 더하지 않습니다.</p>`;

  const body: string[] = [];
  let no = 0;
  const add = (title: string, html: string) => body.push(item(++no, title, html));
  const check = () => {
    const pc = priorityCheck(wl, p);
    if (!pc.length) return;
    add(`지난 ${r.kind === "week" ? "주" : "달"} 우선순위 점검`, grid(["사안", "이번 결과"], pc.map((x) => `<tr><td>${esc(x.title)}</td><td>${x.result}</td></tr>`), "", false));
  };

  if (!ls.length) add("이 기간 기록 없음", `<p class="plain">이 기간에 적은 업무일지가 없습니다.</p>`);
  else if (r.kind === "week") {
    add("확인된 성과", listTable([...sec("1c"), ...onTime], "이번 주 결과가 확인된 건 없음") + (sec("1d").length ? sub(0, "받은 경영진 결정", listTable(sec("1d"), "")) : ""));
    add("결정·협조 필요", listTable(sec("4"), "없음"));
    add("문제 발견과 내 조치", listTable(sec("2"), "없음"));
    add("진행 중과 다음 주 우선순위", listTable(sec("3"), "없음"));
    check();
    add("이번 주 업무 기록", listTable(sec("1"), "없음"));
  } else if (r.kind === "month") {
    add("확인된 성과", listTable(sec("2"), "이번 달 결과가 확인된 건 없음"));
    add("결정·협조 필요", need.length ? grid(["사안", "필요한 결정"], need.map((u) => `<tr><td>${esc(u.title)}</td><td>${esc(pendingDecision(u, r.end)!)}</td></tr>`), "", false) : `<p class="plain">없음</p>`);
    add("정기 운영", listTable([...onTime, ...sec("1")], "없음") + monthQty(wl, r) + monthRedo(wl, r));
    add("반복 이슈·개선 진행", listTable(sec("4"), "없음"));
    check();
    add("다음 달 중점(후속 관리)", listTable(sec("5"), "없음"));
  } else {
    add("대표 사례", listTable(sec("2"), "올해 결과가 확인된 건 없음"));
    add("매출 외 기여", [["3a", "의사결정 지원"], ["3b", "리스크 사전 발견"], ["3c", "반복 업무 개선"]].map(([s, t], i) => sub(i, t!, listTable(sec(s!), "없음"))).join(""));
    add("업무 범위와 정기 운영", listTable([...onTime, ...sec("1")], "없음"));
    add("남은 과제", listTable(sec("4"), "없음"));
  }

  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  return `<article class="doc kdoc wl-doc">
${draft ? `<p class="wl-draft">초안</p>` : ""}<div class="kdoc-top">${approve}</div>
<h1 class="kdoc-title">업무 성과 보고(${KIND_LABEL[r.kind]})</h1>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo(r, today)}</td><th>작성일</th><td>${dot(today)}</td></tr>
<tr><th>수신</th><td>대표이사</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>보고 기간</th><td colspan="3">${periodLabel(r.kind, r.start, r.end)}${r.end >= today ? ` (${md(today)} 기준)` : ""}</td></tr>
</table>
<section class="gist-sec"><h2>보고 요지</h2>${gist}</section>
${body.join("\n")}
<p class="end-only">끝.</p>
</article>`;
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

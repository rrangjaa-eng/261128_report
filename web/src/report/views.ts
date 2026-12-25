// 보고 화면 다섯 개의 HTML. 모두 ReportModel 하나만 받아 그린다(가짜든 실제든).
// 본인 화면 항목에는 id="r-<ref>"가 붙고, 대표·팀장 보고의 숫자·글자는 #own/<ref> 로 이어진다.
import { AR_DAYS } from "../calc/inflow";
import { termShow } from "../termShow";
import type { ClientRow, ReportModel } from "./model";
import { isLongLate, sum, LATE_DAYS } from "./derive";
import { chkRef, esc, isCashRef, md } from "./format";

import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { renderCash } from "./cashSheet";
import { renderPl } from "./plSheet";
import { renderProj } from "./projSheet";
import { evBtn, evRow } from "./ownRow";
import { table, type ViewState } from "./docs";
import { AUTO_DONE, TODO_LABEL } from "./checkActs";
import { FIX_NAMES, isFixKind } from "../calc/fixes";
import { amt, cnt, wonT } from "../calc/money";
import { REOPENED } from "../calc/judge";
export { payoutsOf, projection, renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, type ViewState } from "./docs";

// ───────── 본인 확인표: 모든 숫자 + 근거 전표 + 조언 ─────────

const own = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;

/** 본인 확인표의 네 부분. 한 번에 하나만 보이고(버튼), #own/<항목> 으로 오면 그 항목이 든 부분으로 바뀐다. */
export const OWN_PARTS = [["todo", "할 일"], ["cash", "자금"], ["in", "입금 예정"], ["pl", "매출·이익"], ["proj", "프로젝트"], ["client", "거래처"], ["req", "지급 요청"], ["check", "점검"]] as const;
export type OwnPart = (typeof OWN_PARTS)[number][0];
const LEVEL_ORDER = { 주의: 0, 확인: 1, 참고: 2 } as const;

/** 거래처 한눈에(사용자 선택 2026-12-02 「거래처 탭」). */
function clientPart(m: ReportModel): string {
  const cs: ClientRow[] = m.clients ?? [];
  const body = ftWrap("client", { ph: "거래처", def: cs.some((c) => c.ar > 0) ? "ar" : "all", sort: ["ar", -1], find: "거래처", limit: 30, stack: true,
    chips: [{ k: "all", label: "전부", n: cs.length }, { k: "ar", label: "미수 있음", n: cs.filter((c) => c.ar > 0).length }, { k: "late", label: "약속일 지남", n: cs.filter((c) => c.arLate > 0).length }, { k: "ap", label: "미지급 있음", n: cs.filter((c) => c.ap > 0).length }] },
    table([ftSort("거래처", "name", 1), `${ftSort("올해 매출", "sales")}|n`, `${ftSort("올해 매입", "buy")}|n`, `${ftSort("미수", "ar")}|n`, `${ftSort("약속일 지남", "late")}|n`, `${ftSort("미지급", "ap")}|n`, ftSort("다음 입금 예정", "next", 1), `${ftSort("평균 회수일", "days")}|n`],
      cs.map((c) => `<tr id="r-cl-${esc(c.id)}"${ftAttrs({ k: [...(c.ar > 0 ? ["ar"] : []), ...(c.arLate > 0 ? ["late"] : []), ...(c.ap > 0 ? ["ap"] : [])], q: c.client, s: { name: c.client, sales: c.sales, buy: c.purchases, ar: c.ar, late: c.arLate, ap: c.ap, next: c.nextIn?.date ?? null, days: c.avgDays } })}><td class="c-name">${esc(c.client)}</td><td class="n" data-l="올해 매출">${c.sales ? amt(c.sales) : "—"}</td><td class="n" data-l="올해 매입">${c.purchases ? amt(c.purchases) : "—"}</td><td class="n" data-l="미수">${c.ar ? amt(c.ar) : "—"}</td><td class="n${c.arLate ? " bad" : ""}" data-l="약속일 지남">${c.arLate ? amt(c.arLate) : "—"}</td><td class="n" data-l="미지급">${c.ap ? amt(c.ap) : "—"}</td><td data-l="다음 입금 예정">${c.nextIn ? `${md(c.nextIn.date)} · ${amt(c.nextIn.amount)}` : "—"}</td><td class="n" data-l="평균 회수일">${c.avgDays == null ? "—" : `${cnt(c.avgDays)}일`}</td></tr>`),
      `<tr class="ft-total"><th>합계 <span data-ft-n></span>곳</th><td class="n" data-ft-sum="sales"></td><td class="n" data-ft-sum="buy"></td><td class="n" data-ft-sum="ar"></td><td class="n" data-ft-sum="late"></td><td class="n" data-ft-sum="ap"></td><td colspan="2"></td></tr>`));
  return `<section class="doc-sec" id="r-o-client"><h2 class="vh">거래처</h2>
${cs.length ? body : `<p class="meta">거래처 자료가 없습니다.</p>`}
<p class="meta">단위 원. 올해 매출·매입은 부가세를 제외한 장부 금액, 미수·미지급은 부가세를 더한 장부 잔액입니다. 거래처코드로 연결된 것만 반영했습니다.</p>
</section>`;
}

/** 지급 요청 한눈에(사용자 선택 2026-12-02 「지급 요청 탭」). 승인 전 요청만 앞으로 나갈 출금이다. */
function requestPart(m: ReportModel): string {
  const rs = m.requests ?? [], of = (s: string) => rs.filter((r) => r.state === s), open = of("승인 전");
  const key = { "승인 전": "open", "승인 끝남": "done" } as const;
  const body = ftWrap("rq", { ph: "거래처·프로젝트", sort: ["date", -1], def: open.length ? "open" : "all", find: "거래처·프로젝트 번호·이름", limit: 30, stack: true,
    chips: [{ k: "open", label: "승인 전", n: open.length }, { k: "done", label: "승인 완료 (최근 90일)", n: of("승인 끝남").length }, { k: "all", label: "전부", n: rs.length }] },
    table([ftSort("등록일", "date"), ftSort("거래처", "name", 1), ftSort("프로젝트", "proj", 1), `${ftSort("금액", "amt")}|n`, ftSort("상태", "st", 1), ftSort("지급 예정일", "due", 1), "자금계획"],
      rs.map((r) => `<tr id="r-rq-${esc(r.id)}"${ftAttrs({ k: [key[r.state]], q: `${r.client} ${r.project?.code ?? ""} ${r.project?.name ?? ""}`, s: { date: r.date, name: r.client, proj: r.project?.code ?? null, amt: r.amount, st: r.state, due: r.due } })}><td class="d">${md(r.date)}</td><td class="c-name">${esc(r.client)}</td><td data-l="프로젝트">${r.project ? `<a href="#own/proj-${esc(r.project.code)}">${esc(r.project.code)}</a> ${esc(r.project.name)}` : "—"}</td><td class="n" data-l="금액">${amt(r.amount, "모름")}</td><td data-l="상태">${termShow(r.state)}${r.approval ? `<span class="sub">${esc(r.approval)}</span>` : ""}</td><td class="d" data-l="지급 예정일">${r.due ? md(r.due) : "—"}</td><td data-l="자금계획">${r.state === "승인 끝남" ? "—" : r.inPlan ? "있음" : "없음"}</td></tr>`),
      `<tr class="ft-total"><th colspan="3">합계 <span data-ft-n></span>건</th><td class="n" data-ft-sum="amt"></td><td colspan="3"></td></tr>`));
  return `<section class="doc-sec" id="r-o-req"><h2 class="vh">지급 요청</h2>
${rs.length ? body : `<p class="meta">지급 요청 자료가 없습니다.</p>`}
<p class="meta">단위 원. 인트라넷 지급요청서 그대로입니다. 대표 승인이 완료된 요청은 이미 출금된 것으로 봅니다.</p>
</section>`;
}

/** 약속일이 지난 미수를 경과 구간으로 나눈 합계 한 줄(입금 예정 표 아래). LATE_DAYS 넘은 구간 합계는 굵게(줄의 굵게와 같은 기준). 지난 미수가 없으면 빈 글. */
function ageRow(overdue: ReportModel["overdue"]): string {
  if (!overdue.length) return "";
  const cut = [{ name: `${LATE_DAYS}일 이하`, to: LATE_DAYS }, { name: `${LATE_DAYS + 1}~${LATE_DAYS * 2}일`, to: LATE_DAYS * 2 }, { name: `${LATE_DAYS * 2 + 1}일 넘음`, to: Infinity }];
  const part = cut.map((c, i) => { const xs = overdue.filter((r) => r.daysLate <= c.to && r.daysLate > (i ? cut[i - 1].to : -Infinity));
    return `${c.name} ${cnt(xs.length)}건 ${i >= 1 && xs.length ? `<b>${amt(sum(xs))}</b>` : amt(sum(xs))}`; });
  return `<tr id="r-ar-age"><td colspan="5" class="meta">지난 것 경과일별 · ${part.join(" · ")}</td></tr>`;
}

/** cash: 자금 부분(cashSheet.ts), pl: 월별 손익(plSheet.ts), proj: 프로젝트(projSheet.ts). 사이트는 주간·월간 보고와 같은 모델로 그린 것을 넘긴다. */
export function renderOwn(m: ReportModel, st: ViewState, part: OwnPart = "todo", cash = renderCash(m, st), pl = renderPl(m, m, null), proj = renderProj(m, m)): string {
  const st3 = { ok: "통과", fail: "불일치", unknown: "미확인" } as const;
  const fails = m.checks.filter((c) => c.status === "fail"), unknowns = m.checks.filter((c) => c.status === "unknown"), mineChecks = m.checks.filter((c) => c.title === "직접 정한 것"), oks = m.checks.filter((c) => c.status === "ok" && c.title !== "직접 정한 것");

  // ── 확인할 것: 표(구분·분야·내용·금액). 주의 → 확인 → 참고 순, 앞 5건만 보이고 「더 보기」, 구분 버튼·분야·찾기로 거른다 ──
  const adv = [...m.advice].sort((a, b) => LEVEL_ORDER[a.level ?? "확인"] - LEVEL_ORDER[b.level ?? "확인"]);
  const areaOf = (r: string) => (isCashRef(r) || /^ar/.test(r) ? ["cash", "자금"] : r.startsWith("proj-") ? ["proj", "프로젝트"] : r === "o-check" || r.startsWith("chk-") || r.startsWith("hold-") ? ["check", "점검"] : r === "o-advice" ? ["etc", "기타"] : ["pl", "매출·이익"]) as [string, string];
  const lvCls = (l?: string) => (l === "주의" ? "bad" : l === "참고" ? "info" : "warn");
  const advTr = (a: (typeof adv)[number]) => { const [ak, al] = areaOf(a.ref), lv = a.level ?? "확인";
    return `<tr${ftAttrs({ k: [lv], g: ak, q: `${lv} ${al} ${a.text}`, s: { lv: LEVEL_ORDER[lv], area: al, txt: a.text, amt: a.figure } })} class="todo-row is-${lvCls(lv)}"><td class="c-tag"><span class="todo-tag">${esc(lv)}</span></td><td class="c-area">${esc(al)}</td><td class="todo-text">${esc(a.text)}</td><td class="n c-go">${a.ref.startsWith("hold-") ? `<a class="ref" href="#data/sources">수집 자료</a>` : own(a.ref, a.figure === null ? "보기" : `${wonT(a.figure)}`)}</td></tr>`; };
  const lvN = (l: string) => adv.filter((a) => (a.level ?? "확인") === l).length;
  const areas = [...new Map(adv.map((a) => areaOf(a.ref))).entries()];
  const todo = adv.length ? `<section class="own-todo" id="r-o-advice"><h2>확인할 것</h2>${ftWrap("advice", { chips: [{ k: "all", label: "전체", n: adv.length }, ...(["주의", "확인", "참고"] as const).filter(lvN).map((l) => ({ k: l, label: l, n: lvN(l) }))], group: areas.length > 1 ? { label: "분야", options: areas } : undefined, find: "내용·거래처·코드", limit: 5, stack: true },
    table([ftSort("구분", "lv", 1), ftSort("분야", "area", 1), ftSort("내용", "txt", 1), `${ftSort("금액", "amt")}|n`], adv.map(advTr)))}</section>` : "";

  const seg = OWN_PARTS.map(([k, t]) => `<button type="button" class="seg-btn" data-opart="${k}" aria-pressed="${k === part}">${t}${k === "todo" && adv.length ? ` <span class="seg-n">${adv.length}</span>` : ""}${k === "check" && fails.length ? ` <span class="seg-n">${fails.length}</span>` : ""}</button>`).join("");
  const opart = (k: OwnPart, body: string) => `<div class="opart" data-opart="${k}"${k === part ? "" : " hidden"}>${body}</div>`;

  // 점검에 걸린 건 전체: 항목 아래에서 펼쳐 본다(요청 번호·전표·금액). 숫자 칸은 오른쪽 맞춤.
  // _fix = "종류|열쇠": 그 줄을 본인이 직접 고칠 수 있음(ownPage 가 버튼을 받아 고르기 창을 연다). _undo = 직접 정한 것 되돌리기. 밑줄로 시작하는 칸은 표에 안 보인다.
  const rowActs = (r: Record<string, unknown>) => !!(r._fix || r._undo || r._seen || r._collect || r._upload || r._look || r._todo || r._reopen);
  const checkRows = (c: (typeof m.checks)[number]) => {
    const rs = c.rows ?? [];
    if (!rs.length) return "";
    const heads = Object.keys(rs[0]).filter((h) => !h.startsWith("_"));
    const numCol = (h: string) => rs.every((r) => typeof r[h] === "number");
    // 긴 글 칸(거래처·행사명·적요 등, 7자 넘는 글이 있는 칸. 날짜·번호 칸은 빼고): PC 오른쪽 칸에서는 말줄임표로 줄이고 전체 글은 마우스를 올리면 보인다(사용자 2026-12-04 「가로 스크롤 없이」).
    const longCol = (h: string) => !numCol(h) && rs.some((r) => String(r[h] ?? "").length > 6) && !rs.every((r) => /^([\d\s\-.:/~]*|없음(\(등록 [\d-]+\))?)$/.test(String(r[h] ?? "")));   // 「없음(등록 11-26)」도 날짜 칸(2026-12-08)
    // 긴 글 칸 중 가장 긴 글이 12자까지인 칸(구분·짧은 상태 등)은 제 너비만큼(c-mid), 더 긴 칸만 남는 너비를 나눈다(c-long).
    // 예전에는 모두 똑같이 나눠 짧은 「구분」이 넓고 「행사명」은 잘렸다(사용자 2026-12-08 사진).
    const midCol = (h: string) => rs.every((r) => String(r[h] ?? "").length <= 12);
    // 처리 단추(사용자 2026-12-02 「점검을 했으면 처리를 바로」): 고치기·보기·확인함·할 일로·지금 모으기·파일 올리기. 줄마다 그 자리에서.
    const act = rs.some(rowActs);
    const many = rs.filter((r) => r._seen).length >= 2;
    // 사용자 2026-12-07 시안: 고르기 칸은 맨 앞(좁게), 「보기」는 첫 칸 글(날짜·전표 등)을 누르는 링크, 처리 단추는 오른쪽 끝 글 단추.
    const pick = (r: (typeof rs)[number]) => `<td class="c-pick">${r._seen ? `<input type="checkbox" class="seen-pick" aria-label="선택" data-seen="${esc(String(r._seen))}" data-sig="${esc(String(r._sig ?? ""))}">` : ""}</td>`;
    const btn = (r: (typeof rs)[number]) => {
      const out: string[] = [];
      const [kind, ...k] = String(r._fix ?? r._undo ?? "").split("|");
      if (kind) out.push(r._undo ? `<button type="button" class="link-btn" data-undo="${esc(kind)}" data-key="${esc(k.join("|"))}">되돌리기</button>`
        : `<button type="button" class="link-btn pri" data-fix="${esc(kind)}" data-key="${esc(k.join("|"))}">${isFixKind(kind) ? FIX_NAMES[kind].act : "수정"}</button>`);
      if (r._upload) out.push(`<label class="link-btn pri">파일 업로드<input type="file" hidden multiple accept=".xlsx,.xls,.csv" data-upload="${esc(String(r._upload))}"></label>`);
      if (r._collect) out.push(`<button type="button" class="link-btn pri" data-collect="1">지금 모으기</button>`);
      if (r._seen) out.push(`<button type="button" class="link-btn" data-seen="${esc(String(r._seen))}" data-sig="${esc(String(r._sig ?? ""))}">확인함</button>`);
      if (r._reopen) out.push(`<button type="button" class="link-btn" data-seen="${esc(String(r._reopen))}" data-sig="${REOPENED}">다시 열기</button>`);
      if (r._todo) out.push(`<button type="button" class="link-btn" data-todo="${esc(String(r._todo))}" data-todo-key="${esc(String(r._seen ?? r._fix ?? ""))}">${TODO_LABEL}</button>`);
      return `<td class="c-act"><div class="acts">${out.join("")}</div></td>`;
    };
    const look = (r: (typeof rs)[number], text: string) => `<button type="button" class="link-btn" data-look="${esc(String(r._look))}" data-sig="${esc(String(r._sig ?? ""))}"${r._todo ? ` data-todo="${esc(String(r._todo))}"` : ""} title="누르면 원자료 보기">${esc(text)}</button>`;
    const cell = (r: (typeof rs)[number], h: string, i: number) => {
      if (numCol(h)) return `<td class="n">${amt(r[h] as number)}</td>`;
      const t = String(r[h] ?? "");
      if (i === 0 && r._look) return `<td class="c-look">${look(r, t || "보기")}</td>`;
      return longCol(h) ? `<td class="${midCol(h) ? "c-mid" : "c-long"}" title="${esc(t)}">${esc(t)}</td>` : `<td>${esc(t)}</td>`;
    };
    const acts = rs.some((r) => r._fix || r._undo || r._seen || r._collect || r._upload || r._todo || r._reopen);
    const fixable = c.title === AUTO_DONE ? 0 : rs.filter(rowActs).length;
    const bar = many ? `<div class="seen-bar"><label><input type="checkbox" class="seen-pick-all"> 모두 선택</label><button type="button" class="fix-btn" data-seen-many disabled>선택한 것 확인함</button></div>` : "";
    return `<details class="check-more"${c.title === "직접 정한 것" ? " open" : ""}><summary>건별로 보기 (${cnt(rs.length)}건${fixable ? ` · 바로 처리 ${cnt(fixable)}건` : ""})</summary>${bar}<div class="check-rows">${table([...(many ? [""] : []), ...heads.map((h) => (numCol(h) ? `${h}|n` : h)), ...(act && acts ? ["처리"] : [])], rs.map((r) => `<tr>${many ? pick(r) : ""}${heads.map((h, i) => cell(r, h, i)).join("")}${act && acts ? btn(r) : ""}</tr>`))}</div></details>`;
  };
  // 내용 칸: 짧은 설명(brief)이 있으면 두 줄(첫 줄 = 몇 개가 이어졌나 · 처리할 것, 둘째 줄 = 까닭), 없으면 원래 내용(사용자 2026-12-07 「긴 설명」).
  const noteHtml = (c: (typeof m.checks)[number], fixable: number) => {
    if (!c.brief) return esc(c.detail);
    const [h, ...rest] = c.brief.split("\n");
    const head = `${h}${c.status !== "ok" && fixable ? ` · 처리할 것 ${cnt(fixable)}건` : ""}`;
    return `<span class="cn-head">${esc(head)}</span>${rest.length ? `<br>${esc(rest.join(" "))}` : ""}`;
  };
  // 점검 한 줄: 상태·항목·내용·걸린 건. 「건별로 보기」는 바로 아래 줄(.ft-sub)에 그대로 둔다.
  const checkTr = (c: (typeof m.checks)[number]) => {
    const mine = c.title === "직접 정한 것", n = c.rows?.length ?? 0, fixable = mine || c.title === AUTO_DONE ? 0 : (c.rows ?? []).filter(rowActs).length;
    const k = [c.status, ...(c.status === "ok" ? [] : ["issue"]), ...(mine ? ["mine"] : []), ...(fixable ? ["fix"] : [])];
    const more = checkRows(c);
    return `<tr${ftAttrs({ k, q: `${st3[c.status]} ${c.label ?? ""} ${c.title} ${c.brief ?? ""} ${c.detail}`, s: { n, title: c.label ?? c.title, st: c.status === "fail" ? 0 : c.status === "unknown" ? 1 : mine ? 2 : 3 } })} class="check is-${c.status}" id="r-${esc(chkRef(c.title))}" data-check="${esc(c.title)}"><td class="check-state">${mine ? "직접 정함" : st3[c.status]}</td><td class="check-title">${esc(c.label ?? c.title)}</td><td class="check-note">${noteHtml(c, fixable)}</td><td class="n c-cnt">${n ? `${cnt(n)}건${fixable ? `<span class="sub">바로 처리 ${cnt(fixable)}</span>` : ""}` : "—"}<button type="button" class="link-btn chk-ev-btn no-print" data-chk-ev="${esc(c.title)}">근거</button></td></tr>${more ? `<tr class="ft-sub check-sub-row"><td colspan="4">${more}</td></tr>` : ""}`;
  };

  return `<article class="doc own"><header class="paper-head"><div class="paper-title"><p class="paper-co">${m.sample ? "(시안·가짜 숫자) " : ""}${esc(m.company)}</p><h1>자금·손익 계산</h1></div></header>
<dl class="paper-meta"><div><dt>기준일</dt><dd>${m.asOf}</dd></div><div><dt>금액 단위</dt><dd>원</dd></div><div><dt>계산</dt><dd>이 브라우저 안에서만</dd></div></dl>
<div class="seg own-seg no-print" role="group" aria-label="화면 부분">${seg}</div>
${opart("todo", todo || `<p class="meta own-none">지금 확인할 것이 없습니다.</p>`)}

${opart("cash", cash)}

${opart("in", `<section class="doc-sec" id="r-o-in"><h2 class="vh">입금 예정</h2>
<h3 class="vh">입금 예정</h3>
${(() => { const up = (m.fourWeeks.plan ?? []).filter((p) => p.kind === "들어옴").sort((a, b) => a.date.localeCompare(b.date));
  const rows = [...[...m.overdue].sort((a, b) => b.daysLate - a.daysLate).map((r) => `<tr id="r-ar-${esc(r.id)}" class="row-click"><td>${esc(r.client)}</td><td class="d" data-l="약속일">${md(r.dueDate)}</td><td class="n" data-l="금액">${amt(r.amount)}</td><td class="n${isLongLate(r) ? " bad" : ""}" data-l="경과일">${cnt(r.daysLate)}일</td><td class="n">${evBtn(m, `ar-${r.id}`)}</td></tr>${evRow(m, `ar-${r.id}`, 5)}`),
    ...up.map((p, i) => `<tr id="r-in-up${i}"><td>${esc(p.label)}<span class="sub">자금계획</span></td><td class="d" data-l="약속일">${md(p.date)}</td><td class="n" data-l="금액">${amt(p.amount)}</td><td class="n" data-l="경과일">아직</td><td></td></tr>`)];
  return table(["거래처", "약정일", "금액(원)|n", "경과일|n", ""], rows.length ? rows : [`<tr><td colspan="5" class="meta">입금 예정이 없습니다.</td></tr>`], `<tr id="r-ar"><th colspan="2">지난 것 ${cnt(m.overdue.length)}건 · 4주 안 ${cnt(up.length)}건</th><td class="n">${amt(sum(m.overdue) + up.reduce((a, p) => a + p.amount, 0))}</td><td colspan="2"></td></tr>${ageRow(m.overdue)}`); })()}
<p class="meta">약속일이 지난 외상매출금(분개장 · 자금계획 날짜)을 먼저, 그다음 4주 안 자금계획 입금을 적었습니다. 약속일이 ${LATE_DAYS}일 넘게 지난 것은 굵게(대표 보고 「${LATE_DAYS}일 넘게 연체」와 같은 기준).</p>
${m.collection?.length ? `<details class="more" id="r-o-coll"><summary>거래처별 입금까지 걸린 날 (올해 다 받은 매출 ${cnt(m.collection.reduce((a, c) => a + c.count, 0))}건)</summary>
<p class="meta">매출일부터 그 매출을 다 받은 날까지(금액으로 가중한 평균). 자금계획에 없는 미수는 이 거래처 평균(받은 기록 2건 이상)으로, 기록이 입력하면 회사 평균으로 예상 입금일을 잡습니다. ${AR_DAYS}일보다 늦는 곳은 굵게.</p>
${table(["거래처", "건수|n", "입금액|n", "평균|n", "가장 늦음|n"], m.collection.map((c) =>
  `<tr id="r-coll-${esc(c.id)}"><td>${esc(c.client)}</td><td class="n">${cnt(c.count)}</td><td class="n">${amt(c.amount)}</td><td class="n">${c.avgDays > AR_DAYS ? `<b>${cnt(c.avgDays)}일</b>` : `${cnt(c.avgDays)}일`}</td><td class="n">${cnt(c.maxDays)}일</td></tr>`))}
</details>` : ""}

${m.extra?.scorecard ? `<details class="more" id="r-o-score"><summary>거래처별 회수 성적표 (올해 매출·회수일·남은 외상매출금)</summary><p class="meta">올해 매출은 부가세를 제외한 장부 매출이고, 다 받은 금액과 남은 외상매출금은 부가세를 더한 청구 금액입니다(작년에 발행해 올해 받은 것 포함).</p>${m.extra.scorecard}</details>` : ""}

</section>`)}

${opart("client", clientPart(m))}

${opart("req", requestPart(m))}

${opart("pl", pl)}

${opart("proj", proj)}

${opart("check", `<section class="doc-sec" id="r-o-check"><h2 class="vh">정합성 점검</h2>
<p class="meta no-print">점검 줄을 고르면 오른쪽에서 바로 처리합니다. 장부는 바뀌지 않고, 「직접 정한 것」에서 되돌립니다.</p>
<div class="chk-md md-cols">${ftWrap("check", { chips: [{ k: "issue", label: "검토할 것", n: fails.length + unknowns.length }, { k: "fail", label: "불일치", n: fails.length }, { k: "unknown", label: "미확인", n: unknowns.length }, ...(mineChecks.length ? [{ k: "mine", label: "직접 정한 것", n: mineChecks.length }] : []), { k: "ok", label: "통과", n: oks.length }, { k: "all", label: "전체", n: m.checks.length }], def: fails.length + unknowns.length ? "issue" : "all", find: "점검 이름·내용", limit: 200, stack: true },
  table([ftSort("상태", "st", 1), ftSort("점검 항목", "title", 1), "내용|c-note", `${ftSort("걸린 건", "n")}|n`], [...fails, ...unknowns, ...mineChecks, ...oks].map(checkTr)))}<aside class="chk-detail no-print" aria-live="polite"></aside></div>
<dialog id="fix-dialog" class="fix-dialog"></dialog>
</section>`)}
</article>`;
}

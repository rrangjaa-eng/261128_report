// 하루 흐름(사용자 2026-11-30 「이 업무 보고로 일일 업무 흐름」 → 본인용 화면만, 대표 보고서에는 넣지 않음).
// 시각이 남는 기록만 시간순으로: 장부 전표 입력(분개장 입력 일시, 한 시간 단위로 묶음) · 할 일 등록·완료(누른 시각) ·
// 일지(적은 시각) · 사이트 기록(이체 파일·대표 보고 인쇄 등). 누르지 않은 일(통화·회의·확인만 한 것)은 잡히지 않는다.
import { evDismissed, forReport, type Entry, type LedgerEdit, type Worklog } from "./model";
import { onlyVoucherDraft } from "./drafts";
import { SRC_ORDER, type Ledger, type VoucherFact } from "./ledger";
import { docNo, esc } from "../report/format";
import { seoulClock } from "../calc/util";
import { grid, item } from "../report/docs";
import { dot, md, rootSeg } from "./aggregate";
import { doneBy, rootOfThread, threadIndex } from "./thread";
import { entryDetailSegs } from "./draft";
import { amt, cnt } from "../calc/money";

/** 전표 줄의 건별 목록(사용자 2026-12-01 「전표별 목록 펼쳐 보기」): 입력 시각·전표 열쇠·장부 사실(계정·거래처·금액, 원문 그대로). */
export interface FlowVoucher { time: string; key: string; fact?: VoucherFact }
export interface FlowItem { time: string; kind: "전표" | "할 일 등록" | "할 일 완료" | "일부 처리" | "일지" | "처리" | "전표 고침"; text: string; n?: number; list?: FlowVoucher[]; edits?: LedgerEdit; sub?: string[]; ev?: string; entry?: string }   // entry = 일지 id   // ev = 사이트 기록 id(「처리」 줄 지우기)   // sub = 일지에 적은 내용 칸(범위·조치·결과 등)
/** ISO 시각 → 서울 [YYYY-MM-DD, HH:MM](calc/util seoulClock 에서 자름). */
export function seoul(iso: string): [string, string] {
  const c = seoulClock(iso);
  return [c.slice(0, 10), c.slice(11, 16)];
}

export function dayFlow(wl0: Worklog, lg: Ledger | null, day: string) {
  const wl1 = forReport(wl0);
  // 전표 초안을 그대로 확인한 일지는 아래 전표 입력 줄과 같은 일이라 또 적지 않는다(장부를 못 읽었으면 일지로 보인다).
  const wl = lg && wl1.entries.some(onlyVoucherDraft) ? { ...wl1, entries: wl1.entries.filter((e) => !onlyVoucherDraft(e)) } : wl1;
  // 이어진 일지는 원래 건을 먼저 적는다. 이 일지로 끝낸 할 일은 따로 줄을 만들지 않고 이 일지 아래에(사용자 2026-12-01).
  let index: ReturnType<typeof threadIndex> | undefined;
  const segsOf = (e: Entry) => { const r = rootOfThread(wl, e, index ??= threadIndex(wl)); return [...(r ? [rootSeg(r)] : []), ...entryDetailSegs(e).map((g) => g.replace(/^다음 조치:/, "다음 할 일:")),
    ...doneBy(wl, e.id).filter((t) => t.title.trim() !== e.text.trim()).map((t) => `끝낸 할 일: ${t.title}${t.createdAt ? ` (${md(seoul(t.createdAt)[0])} 등록)` : ""}`)]; };
  const items: FlowItem[] = [];
  const at = (iso: string | undefined) => (iso ? seoul(iso) : null);
  // 장부 전표: 시(hour)별로 한 줄 — 첫·마지막 입력 시각, 건수, 출처별.
  if (lg) {
    const by = new Map<string, { t: string[]; src: Map<string, number>; list: FlowVoucher[] }>();
    for (const v of lg.vouchers) {
      if (v.inserted !== day || !v.time) continue;
      const h = v.time.slice(0, 2), x = by.get(h) ?? { t: [] as string[], src: new Map<string, number>(), list: [] as FlowVoucher[] };
      x.t.push(v.time); if (v.key) x.list.push({ time: v.time, key: v.key, ...(lg.facts?.get(v.key) ? { fact: lg.facts.get(v.key)! } : {}) }); x.src.set(v.src ?? "기타", (x.src.get(v.src ?? "기타") ?? 0) + 1); by.set(h, x);
    }
    for (const x of by.values()) {
      x.t.sort(); x.list.sort((a, b) => (a.time + a.key < b.time + b.key ? -1 : 1));
      const t0 = x.t[0]!, t1 = x.t.at(-1)!;
      items.push({ time: t0, kind: "전표", n: x.t.length, list: x.list, text: `장부 전표 ${cnt(x.t.length)}건 입력${t1 !== t0 ? `(${t0}~${t1})` : ""} · ${SRC_ORDER.filter((k) => x.src.get(k)).map((k) => `${k} ${x.src.get(k)}`).join(" · ")}` });
    }
  }
  // 고친·지운 전표(사용자 2026-12-09): 분개장엔 고친 시각이 없어 받은 시각으로 한 줄.
  for (const e of wl0.ledgerEdits ?? []) {
    const c = at(e.at);
    if (c && c[0] === day) items.push({ time: c[1], kind: "전표 고침", n: e.changed.length + e.removed.length, edits: e, text: `장부 전표 고침 ${cnt(e.changed.length)}건 · 지움 ${cnt(e.removed.length)}건(분개장 받을 때 앞 자료와 견줌)` });
  }
  const entryIds = new Set<string>();
  const live = new Set(wl.entries.filter((e) => !e.deleted).map((e) => e.id));
  for (const t of wl.todos) {
    if (t.deleted) continue;
    // 등록 줄은 직접 더한 할 일만(일지의 다음 할 일은 그 일지 줄에 이미 있음, 반복 업무는 저절로 올라옴).
    const c = at(t.createdAt);
    if (c && c[0] === day && !t.fromRoutine && !t.fromEntry) items.push({ time: c[1], kind: "할 일 등록", text: t.title });
    // 완료 줄은 끝낸 일지가 없을 때만(일지가 있으면 그 일지 줄에 「끝낸 할 일」로).
    const d = at(t.doneAt);
    if (d && d[0] === day && !(t.entryId && live.has(t.entryId))) items.push({ time: d[1], kind: "할 일 완료", text: t.title });
    for (const p of t.parts ?? []) entryIds.add(p.entryId);
  }
  for (const e of wl.entries) {
    if (e.deleted) continue;
    const c = at(e.createdAt);
    if (!c || c[0] !== day) continue;
    const part = entryIds.has(e.id), fin = doneBy(wl, e.id).length > 0;
    const sub = segsOf(e);
    items.push({ time: c[1], kind: part ? "일부 처리" : fin ? "할 일 완료" : "일지", text: e.text + (e.date !== day ? ` (${e.date} 일)` : ""), ...(sub.length ? { sub } : {}), entry: e.id });
  }
  // 「처리」 = 사이트에서 한 일 자동 기록. 「안 씀」은 빼고(따로 지우기 단추 없음, 사용자 2026-12-08).
  for (const ev of wl.events ?? []) { const c = at(ev.at); if (c && c[0] === day && !evDismissed(wl, ev.id)) items.push({ time: c[1], kind: "처리", text: ev.label, ev: ev.id }); }
  items.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  // 이날 일한 날로 적었지만 다른 날 적은 일지(시각 모름).
  const later = wl.entries.filter((e) => !e.deleted && e.date === day && at(e.createdAt)?.[0] !== day).map((e) => [e.text, ...segsOf(e)].join(" — "));
  const hours = new Map<string, number>();
  for (const x of items) hours.set(x.time.slice(0, 2), (hours.get(x.time.slice(0, 2)) ?? 0) + (x.n ?? 1));
  return { items, later, first: items[0]?.time ?? null, last: items.at(-1)?.time ?? null,
    vouchers: items.filter((x) => x.kind === "전표").reduce((a, x) => a + (x.n ?? 0), 0),
    edited: items.filter((x) => x.kind === "전표 고침").reduce((a, x) => a + (x.n ?? 0), 0),
    done: items.filter((x) => x.kind === "할 일 완료").length, hours: [...hours].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

// ───────── 인쇄 문서(사용자 2026-11-30 「인쇄해서 대표에게 전달할 수도」) ─────────
// 업무 보고와 같은 결재 양식: 결재란 · 제목 · 문서 정보 · 요지 · 1. 2. · 괘선 표 흑백.

/** 시간 줄 아래 펼쳐 보는 전표별 목록. 화면에서만(인쇄는 시간 요약만, 사용자 2026-12-01 선택). */
export function voucherList(xs: FlowVoucher[]): string {
  const day = (k: string) => `${+k.slice(4, 6)}. ${+k.slice(6, 8)}.`;
  const rows = xs.map((v) => `<tr><td class="d">${v.time}</td><td class="d">${day(v.key)} ${+v.key.slice(9)}번</td><td>${esc(v.fact?.account || "—")}</td><td>${esc(v.fact?.trade || "—")}</td><td class="n">${v.fact ? amt(v.fact.amount) : "—"}</td></tr>`);
  return `<details class="wl-vlist no-print"><summary>전표 ${cnt(xs.length)}건 보기</summary>${grid(["입력 시각", "전표(일자·번호)", "계정", "거래처", "금액|n"], rows)}<p class="note">계정 = 차변 중 가장 큰 줄(부가세대급금 제외), 금액 = 차변 합계. 분개장 원문 값 그대로.</p></details>`;
}
/** 고친·지운 전표 펼쳐 보기(화면에서만). */
function editList(e: LedgerEdit): string {
  const day = (k: string) => `${+k.slice(4, 6)}. ${+k.slice(6, 8)}. ${+k.slice(9)}번`;
  const rest = (t: string) => t.replace(/^전표 [^·]+· /, "");
  const rows = [...e.changed.map((x) => `<tr><td class="d">${day(x.key)}</td><td>고침</td><td>${esc(rest(x.was))}</td><td>${x.now === x.was ? "계정·거래처·금액 같음(다른 칸 바뀜)" : esc(rest(x.now))}</td></tr>`),
    ...e.removed.map((x) => `<tr><td class="d">${day(x.key)}</td><td>지움</td><td>${esc(rest(x.was))}</td><td>-</td></tr>`)];
  return `<details class="wl-vlist no-print"><summary>전표 ${cnt(rows.length)}건 보기</summary>${grid(["전표(일자·번호)", "구분", "전 값", "지금 값"], rows)}<p class="note">계정 = 차변 중 가장 큰 줄(부가세대급금 제외), 금액 = 차변 합계. 계정·차변·대변·거래처·프로젝트·적요 중 하나라도 다르면 고침.</p></details>`;
}
const WD = "일월화수목금토";
export function flowHtml(wl: Worklog, lg: Ledger | null, day: string, today: string): string {
  const f = dayFlow(wl, lg, day);
  const wd = WD[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const gist = grid(["구분", "내용", "건수|n"], [
    `<tr><td class="q">업무 시간대</td><td class="a">${f.first ? `첫 기록 ${f.first} · 마지막 기록 ${f.last}` : "시각이 남은 기록 없음"}</td><td class="n">${cnt(f.items.length)}건</td></tr>`,
    `<tr><td class="q">장부 전표 입력</td><td class="a">${f.vouchers ? "분개장 입력 일시 기준" : "없음"}</td><td class="n">${cnt(f.vouchers)}건</td></tr>`,
    `<tr><td class="q">장부 전표 고침·지움</td><td class="a">${f.edited ? "분개장 받을 때 앞 자료와 견줌" : "없음"}</td><td class="n">${cnt(f.edited)}건</td></tr>`,
    `<tr><td class="q">할 일 완료</td><td class="a">${f.items.filter((x) => x.kind === "할 일 완료").map((x) => esc(x.text)).slice(0, 3).join("<br>") || "없음"}</td><td class="n">${cnt(f.done)}건</td></tr>`,
    `<tr><td class="q">일지·처리 기록</td><td class="a">일지 ${cnt(f.items.filter((x) => x.kind === "일지" || x.kind === "일부 처리").length)}건 · 처리 ${cnt(f.items.filter((x) => x.kind === "처리").length)}건</td><td class="n">${cnt(f.items.filter((x) => x.kind === "일지" || x.kind === "일부 처리" || x.kind === "처리").length)}건</td></tr>`,
  ]);
  const body: string[] = [];
  let no = 0;
  if (f.hours.length) body.push(item(++no, "시간대별 처리", grid(["시간대", "처리 건수|n"], f.hours.map(([h, n]) => `<tr><td>${h}시</td><td class="n">${cnt(n)}건</td></tr>`))
    + `<p class="note">처리 건수 = 장부 전표 입력 건수 + 고친·지운 전표 건수 + 할 일·일지·처리 기록 건수.</p>`));
  if (f.items.length) body.push(item(++no, "업무 흐름", grid(["시각", "구분", "내용"], f.items.map((x) => `<tr><td class="d">${x.time}</td><td>${x.kind}</td><td>${esc(x.text)}${x.sub?.length ? x.sub.map((g) => { const i = g.indexOf(": "); return `<div class="sm">${i > 0 ? `<b>${esc(g.slice(0, i))}</b> ${esc(g.slice(i + 2))}` : esc(g)}</div>`; }).join("") : ""}${x.list?.length ? voucherList(x.list) : ""}${x.edits ? editList(x.edits) : ""}</td></tr>`))));
  if (f.later.length) body.push(item(++no, "이날 한 일(나중에 적어 시각 없음)", grid(["내용"], f.later.map((t) => `<tr><td>${esc(t)}</td></tr>`))));
  if (!body.length) body.push(item(++no, "기록 없음", `<p class="plain">이날 시각이 남은 기록이 없습니다.</p>`));
  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  return `<article class="doc kdoc wl-doc">
<header class="kdoc-head"><h1 class="kdoc-title">일일 업무 흐름</h1><div class="kdoc-top">${approve}</div></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo("업무", day, "D")}</td><th>작성일</th><td>${dot(today)}</td></tr>
<tr><th>수신</th><td>대표이사</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>대상 일자</th><td colspan="3">${dot(day)} (${wd})${day === today ? ` ${seoul(new Date().toISOString())[1]} 기준` : ""}</td></tr>
</table>
<section class="gist-sec"><h2>요지</h2>${gist}<p class="note">시각이 남는 기록만 계산합니다: 분개장 입력 일시, 고친·지운 전표는 분개장을 받은 시각, 할 일 등록·완료를 누른 시각, 일지를 적은 시각, 대량이체 처리·대표 보고 작성·근거 대조 시각. 통화·회의·확인만 한 일은 들어가지 않습니다.</p></section>
${body.join("\n")}
</article>`;
}

// 확장에서 모은 자료를 이 브라우저에서 받아 요약해 보인다. 계산은 브라우저에서 하고, 자료 사본은 본인 버킷에 둔다(cloud.ts).
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"; // 사이트 글꼴 하나(Pretendard)를 함께 실어 어느 PC에서나 같게 보이게
import { profile, type Capture } from "./profile";
import { watchFit, resetFit } from "./fit";
import { renderOverview, renderRun, renderIntegrity, renderSources, homeFigures, renderHomeFigures, type RunStatus } from "./view";
import { inputsFromCaptures } from "./calc/fromCaptures";
import { runIntegrity, type IntegrityReport } from "./calc/integrity";
import { makeStore, indexedDbBackend, mergeCaptures, type Captures } from "./localstore";
import { mountUpload } from "./upload/ui";
import { mountBackup } from "./backup/ui";
import { makeClosing } from "./closing/ui";
import { withExpected } from "./report/derive";
import { mountOwn } from "./report/ownPage";
import { mountReport } from "./report/reportPage";
import { mountTransfer } from "./transfer/ui";
import { saveToCloud, cloudLine } from "./cloud";
import { mountWorklog } from "./worklog/ui";
import { mountCosts } from "./costs/ui";
import { factsFrom } from "./worklog/facts";
import { ledgerFrom, nonOpFrom, setLedger } from "./worklog/ledger";
import { normalizeJournal } from "./calc/journal";
import { payReviewsFrom, recordPayApprovals, setPayReviews } from "./worklog/payreview";
import { addEvents, collectEvent, recordChecks, transferEvent } from "./worklog/events";
import type { SiteEvent } from "./worklog/model";
import { makeRecalc, type Change } from "./recalc";
import { makePayoutChecks } from "./payouts/checks";
import { readSettings, restoreSettings } from "./backup/settings";
import type { ClosingModel } from "./closing/build";
import type { Summary } from "./profile";

const backend = indexedDbBackend();
const store = makeStore(backend);
// 결산 답을 바꾸면 현황 「법인세 더 낼 돈」도 같이 바뀐다.
// 금요일 출금 체크: 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다(payouts/checks.ts).
const payChecks = makePayoutChecks(backend);
const closing = makeClosing(document.getElementById("closing")!, backend, (m) => ask(m), (m) => { closingModel = m; void recalc("closing"); void saveCloudAgain(); });
// 본인 확인표에서 값(직접 정한 것·최소 보유현금·팀 목표·금요일 출금 체크)이 바뀌면 그 값을 쓰는 모든 화면을 다시 계산한다(본인 확인표는 이미 다시 계산함).
// 법인세 납부 일정(아직 안 낸 것)은 결산 칸의 연말 어림에서 받아 자금 예상 출금에 넣는다. 결산이 본인 확인표보다 먼저 다시 계산된다(recalc 순서).
const own = mountOwn(document.getElementById("own")!, backend, () => todaySeoul(), (change: Change) => { void recalc(change, ["본인 확인표"]); void saveCloudAgain(); }, payChecks,
  () => (closingModel?.schedule ?? []).filter((x) => !x.paid));
// 업무일지(#log): 서버(본인 버킷)에 저장. 현황 맨 위에 기한 지난 할 일 한 줄.
const worklog = mountWorklog(document.getElementById("worklog")!, backend, { onChange: () => { document.getElementById("wl-alert")!.innerHTML = worklog.homeAlert(); } });
/** 사이트에서 한 일(이체 파일·보고 인쇄·고침·수집·점검)을 업무일지 후보로 남긴다. 누르기 전에는 어떤 숫자에도 들지 않는다. */
const logEvents = (evs: SiteEvent[]) => { if (evs.length) worklog.update((wl) => addEvents(wl, evs, new Date().toISOString())).catch(() => {}); };
const reportPage = mountReport(document.getElementById("report")!, backend, () => todaySeoul(), own, () => { saveCloudAgain(); }, document.getElementById("mgmt")!, (ev) => { logEvents([ev]); void saveCloudAgain(); });
const transfer = mountTransfer(document.getElementById("transfer")!, { backend, today: () => todaySeoul(), checks: payChecks, onChecks: () => { void recalc("payouts", ["지급"]); void saveCloudAgain(); },
  onLog: (l) => logEvents(l.map((x) => transferEvent({ madeAt: x.madeAt, payDate: x.payDate, file: x.file, items: x.items.map((i) => ({ sig: i.sig, amount: i.amount })) }))) });
// 비용표(#cost): 계정과목별 비용(분개장 그대로)과 첨부 양식 엑셀.
const costs = mountCosts(document.getElementById("cost")!, () => todaySeoul());
let extensionReady = false;

/** 확장 프로그램 ID(extension/manifest.json 의 key 로 고정됨). */
export const EXTENSION_ID = "dbmdngfeakficegopiglhdhhlkdmcajc";

declare const chrome: { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } | undefined;

const $ = (id: string) => document.getElementById(id)!;

// 메뉴: 주소의 #home·#own·#report·#mgmt·#cost·#log·#pay·#closing·#data 로 화면 하나만 보인다(뒤로 가기도 됨).
const TABS = ["home", "own", "report", "mgmt", "cost", "log", "pay", "closing", "data"] as const;
function showTab() {
  // #own/<항목> 처럼 / 뒤는 그 칸 안의 위치(본인 확인표의 근거 항목).
  const [want = "", sub] = location.hash.slice(1).split("/");
  const tab = (TABS as readonly string[]).includes(want) ? want : "home";
  for (const t of TABS) $(`page-${t}`).hidden = t !== tab;
  document.querySelectorAll<HTMLAnchorElement>(".tabs a").forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  // 폰에서 메뉴 줄이 옆으로 밀려 있으면 지금 칸이 보이게 한다.
  const cur = document.querySelector<HTMLElement>(".tabs a[aria-current]"), bar = cur?.parentElement;
  if (cur && bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = cur.offsetLeft - (bar.clientWidth - cur.offsetWidth) / 2;
  if (!sub) { window.scrollTo(0, 0); resetFit($(`page-${tab}`)); }
}
window.addEventListener("hashchange", showTab);
showTab();
// 화면 높이 고정: 요약·부분 고르기 아래만 스크롤(fit.ts)
watchFit(TABS.map((t) => $(`page-${t}`)));
// 현황: 받은 자료 / 점검 중 하나만
document.querySelector(".home-seg")?.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-hpart]");
  if (!b) return;
  for (const k of ["sources", "checks"]) $(k).hidden = k !== b.dataset.hpart;
  document.querySelectorAll<HTMLButtonElement>(".home-seg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
});

type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

function ask<T>(msg: unknown): Promise<Answer<T>> {
  return new Promise((resolve) => {
    const rt = typeof chrome !== "undefined" ? chrome.runtime : undefined;
    if (!rt?.sendMessage) return resolve({ ok: false, error: "없음" });
    rt.sendMessage(EXTENSION_ID, msg, (r) => {
      const e = rt.lastError as { message?: string } | undefined;
      resolve(e ? { ok: false, error: e.message || "알 수 없는 오류" } : { ok: true, value: r as T });
    });
  });
}

fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((me) => { if (me) $("who").textContent = me.email; }).catch(() => {});

// 확장이 모은 자료 + 엑셀로 올린 자료를 합쳐 보인다. 확장이 없거나 답이 없어도 올린 자료는 보인다.
let renderSeq = 0;   // 늦게 끝난 옛 그리기가 새 결과를 덮지 않게 한다
let lastExt: Captures | null = null;   // 마지막으로 확장에서 받은 자료(대표 보고를 고친 뒤 클라우드에 다시 올릴 때)

/** 본인이 정한 값(대표 보고 고친 값·직접 정한 것·설정·체크)이 바뀌면 같은 자료와 함께 본인 클라우드에 다시 올린다(확장 자료를 받은 적 있을 때만).
 *  잇달아 바꾸면 마지막 것만 2초 뒤 한 번 올린다. */
let cloudTimer: ReturnType<typeof setTimeout> | undefined;
function saveCloudAgain() { clearTimeout(cloudTimer); cloudTimer = setTimeout(() => { void saveCloudNow(); }, 2000); }
async function saveCloudNow() {
  if (!lastExt) return;
  const uploads = await store.loadUploads().catch(() => ({} as Captures));
  const now = new Date();
  const r = await saveToCloud({ extension: lastExt, uploads, now, reportEdits: reportPage.edits(), checkFixes: own.fixes(), settings: await readSettings(backend) });
  $("cloud").textContent = cloudLine(r, new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }).format(now));
}

async function showOverview(extensionOk = true) {
  const seq = ++renderSeq;
  const uploads = await store.loadUploads().catch(() => ({} as Captures));
  let fromExt: Captures = {};
  let ok = true;
  if (extensionOk) {
    const r = await ask<{ ok: boolean; captures: Record<string, Capture> }>({ type: "getAll" });
    if (r.ok && r.value?.ok) fromExt = r.value.captures;
    else {
      ok = false;
      $("status").textContent = `확장 프로그램에서 자료를 받지 못했습니다(${r.ok ? "응답 없음" : r.error}). 새로고침해 보세요.`;
    }
  }
  if (seq !== renderSeq) return ok;
  // 확장에서 자료를 받았을 때만 본인 클라우드에 올린다(같은 내용이면 서버가 다시 쓰지 않음).
  if (extensionOk && ok) {
    const now = new Date();
    lastExt = fromExt;
    await reportPage.loadEdits().catch(() => {});
    await own.loadFixes().catch(() => {});
    saveToCloud({ extension: fromExt, uploads, now, reportEdits: reportPage.edits(), checkFixes: own.fixes(), settings: await readSettings(backend) }).then((r) => {
      $("cloud").textContent = cloudLine(r, new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }).format(now));
    });
  }
  const all = mergeCaptures(fromExt, uploads);
  lastAll = all;
  summaries = profile(all);
  await own.loadFixes().catch(() => {});
  await payChecks.load().catch(() => {});
  await recalc("data");
  return ok;
}

let lastAll: Captures | null = null;
let summaries: Summary[] = [];
let closingModel: ClosingModel | null = null;
let lastIntegrity: ReturnType<typeof integrityOf> = null;

// 「다시 계산」 한 곳(recalc.ts). 무엇이 바뀌든 여기를 거쳐 같은 자료·같은 직접 정한 것으로 모든 화면을 다시 그린다.
const recalc = makeRecalc([
  { name: "자료", run: () => { $("sources").innerHTML = renderSources(summaries); $("overview").innerHTML = renderOverview(summaries); } },
  // 지급(대량이체): 자금계획 원문과 금요일 출금 체크를 쓴다.
  { name: "지급", run: ({ all }) => transfer.show(all) },
  { name: "업무일지", run: ({ all, fixes }) => {
    try {
      const inp = inputsFromCaptures(all, fixes), at = Object.values(all.wehago_journal?.parts ?? {}).map((p) => p.at).sort().pop() ?? null;
      const lg = inp.journalRows.length ? ledgerFrom([...inp.journalRows, ...(inp.prevJournalRows ?? [])], at) : null;
      // 영업외 수익(부서 코드별): 업무 실적 및 성과 보고에 경영관리 성과로(사용자 2026-12-01). 올해 분개장만(중복 뺀 줄).
      if (lg) lg.nonOp = nonOpFrom(normalizeJournal(inp.journalRows).lines);
      setLedger(lg);
      const pat = Object.values(all.intranet_payments?.parts ?? {}).map((p) => p.at).sort().pop() ?? null;
      const pr = inp.paymentRows?.length ? payReviewsFrom(inp.paymentRows, pat) : null;
      setPayReviews(pr);
      // 승인 확인일 남기기(사용자 2026-12-01): 수집한 날(서울)에 처음 수락완료로 본 번호.
      if (pr && pat) { const seen = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(pat)); worklog.update((wl) => recordPayApprovals(wl, pr, seen)).catch(() => {}); }
    } catch { setLedger(null); setPayReviews(null); }
    worklog.setData(factsFrom(all, fixes));
  } },
  { name: "점검", run: ({ all, fixes }) => {
    const report = integrityOf(all, fixes);
    lastIntegrity = report;
    $("checks").innerHTML = renderChecks(report);
    // 정합성 점검 결과를 날마다 남긴다(상태가 바뀐 날만). 사안의 발견일·해소일 후보가 된다.
    if (report && !("error" in report)) worklog.update((wl) => recordChecks(wl, todaySeoul().replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"), report.checks.map((c) => ({ id: c.id, title: c.title, status: c.status })))).catch(() => {});
  } },
  // 결산은 장부·시산표·초기이월만 쓴다(직접 정한 것·금요일 출금과 무관). 결산 답은 결산 칸이 스스로 다시 그린다.
  // 비용표는 분개장·시산표만 쓴다(직접 정한 것과 무관).
  { name: "비용표", run: ({ all, fixes }) => costs.show(all, fixes) },
  { name: "결산", run: async ({ all }) => { closingModel = await closing.show(all).catch(() => null); } },
  { name: "본인 확인표", run: async ({ all }) => {
    await own.show(all).catch(() => {});
    // 배당 판단 「함께 본 것」: 6개월 자금 전망에서 예상 입출금까지 넣은 가장 낮은 달말 잔액을 결산 칸에 넘긴다.
    const six = withExpected(own.state().data?.model.sixMonths ?? []);
    const low = six.length ? six.reduce((x, f) => (f.endExp < x.endExp ? f : x)) : null;
    await closing.setForecast(low ? { month: low.month, balance: low.endExp } : null).catch(() => {});
  } },
  { name: "대표 보고", run: async () => { await reportPage.show().catch(() => {}); } },
  { name: "현황 숫자", run: () => {
    const r = lastIntegrity;
    $("figures").innerHTML = renderHomeFigures(homeFigures(summaries, r && !("error" in r) ? r : null, closingModel ? (closingModel.yearEnd.steps.at(-1)?.amount ?? null) : null, closingModel?.lawNeeds ?? 0));
  } },
], () => ({ all: lastAll, fixes: own.fixes() }));

/** 오늘(서울) YYYYMMDD. */
function todaySeoul() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()).replace(/-/g, ""); }

// 정합성 점검: 위하고 분개장·시산표·초기이월 중 하나라도 있으면 브라우저 안에서 계산한다.
function integrityOf(all: Captures, fixes: ReturnType<typeof own.fixes>): IntegrityReport | { error: string } | null {
  const inp = inputsFromCaptures(all, fixes);
  if (!inp.journalRows.length && !inp.opening && !inp.trial) return null;
  try { return runIntegrity(inp, todaySeoul()); }
  catch (e) { return { error: String((e as Error).message ?? e) }; }
}
function renderChecks(r: ReturnType<typeof integrityOf>): string {
  if (!r) return "";
  if ("error" in r) return `<section class="block checks"><h2>정합성 점검</h2><p class="meta">계산하다 멈췄습니다: ${r.error.replace(/[<>&]/g, "")}</p></section>`;
  return renderIntegrity(r);
}

// 진행 상황을 1초마다 묻고, 끝나면 살펴보기를 다시 그린다.
async function watchRun() {
  const btn = $("collect") as HTMLButtonElement;
  let sawRunning = false;
  for (;;) {
    const r = await ask<RunStatus & { ok: boolean }>({ type: "status" });
    if (!r.ok || !r.value?.ok) { btn.disabled = false; return; }
    // 모으는 동안은 모든 단계, 끝나면 못 한 단계만 남긴다(나머지는 '모은 자료' 표에 있음).
    $("run").innerHTML = renderRun(r.value.running ? r.value : { ...r.value, steps: r.value.steps.filter((s) => s.state === "못 함") });
    btn.disabled = r.value.running;
    btn.textContent = r.value.running ? "모으는 중…" : "지금 모으기";
    if (!r.value.running) {
      // 이번에 실제로 모으고 끝난 때만 업무일지 후보로(이미 끝나 있던 것은 빼고).
      if (sawRunning) logEvents([collectEvent({ at: new Date().toISOString(), sources: r.value.steps.filter((x) => x.state === "끝").length })]);
      await showOverview(); return;
    }
    sawRunning = true;
    await new Promise((res) => setTimeout(res, 1000));
  }
}

async function collect() {
  const btn = $("collect") as HTMLButtonElement;
  btn.disabled = true;
  const r = await ask<{ ok: boolean; started: boolean }>({ type: "collect" });
  if (!r.ok || !r.value?.ok) {
    $("status").textContent = "확장 프로그램이 예전 것입니다. 새 확장 파일로 바꾼 뒤 새로고침하세요.";
    btn.disabled = false;
    return;
  }
  watchRun();
}

async function start() {
  // 엑셀 올리기·백업은 확장이 없어도 쓸 수 있어야 한다(비상용).
  mountUpload($("upload"), () => { showOverview(extensionReady); }, store);
  mountBackup($("backup"), { ask: (m) => ask(m), onRestored: () => { showOverview(extensionReady); }, store, edits: { get: () => reportPage.edits(), restore: (v) => reportPage.restoreEdits(v) }, fixes: { get: () => own.fixes(), restore: (v) => own.restoreFixes(v) },
    settings: { get: () => readSettings(backend), restore: async (v) => { await restoreSettings(backend, v); await payChecks.restore((await backend.get("payoutChecks").catch(() => null)) ?? {}); own.reloadSettings(); reportPage.reload(); } } });
  const ping = await ask<{ ok: boolean }>({ type: "ping" });
  if (!ping.ok || !ping.value?.ok) {
    $("status").textContent = "확장 프로그램이 없습니다. 「대표 보고 자료 모으기」를 설치하고 새로고침하세요. 급할 때는 「자료」의 엑셀 올리기.";
    await showOverview(false);
    return;
  }
  extensionReady = true;
  $("status").textContent = "위하고·인트라넷에 로그인해 둔 뒤 누르세요.";
  if (!(await showOverview())) return;
  $("collect").addEventListener("click", collect);
  watchRun();   // 이미 모으는 중이면 이어서 보여 준다
}

start();

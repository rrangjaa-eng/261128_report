// 「자료 수집」: 확장이 위하고·인트라넷 화면을 열고 [조회]·줄 고르기·쪽 넘기기만 한다.
// 저장·입력·승인 버튼은 누르지 않는다. 한 단계가 끝까지 받아졌을 때만 그 자료를 바꿔 넣는다(중간에 멈추면 예전 자료 유지).
import { keepPart, keptParts, intranetPartKey, pickYearSelect, hasYearSelect, intranetYears, pageShape, nextPagerIndex, planMonths, monthsByYear, smartaScreenUrl, intranetPageUrl, pageSig, pageGap, listNo, STEPS, pickSteps, WEHAGO_SCREENS, HR_SCREENS, hrYears, CLOSE_SCREENS, closeYears, seoulYearOf, CARD_SCREEN, cardDiagParts, cardRunPlan, cardListProblem, excelResult, excelCardKey, cardScreenUrl, yearScreenUrl, cardYearOf, splitCardCaptures, cardCapturesNote, screenInfo, baseDate, trialFingerprint, decidePrevJournal, storedPrevJournal, yearSave, prevYearOpen, pickSmartaTab, companyCheck, cnoOf, COMPANY_KEY, seoulYear, seoulYmd8, settleYears, responseYearProblem, journalEmptyProblem } from "./auto-lib.js";
import { pickDetails } from "./lib.js";
import { COLLECT_LOG, emptyOk, emptyProblem, noAnswer, savedRun, withLast } from "./runlog.js";
import { cnt } from "../../web/src/calc/money.ts";
import { sameYearList } from "../../web/src/calc/parts.ts";
import { CARD_BOOKED, CARD_EXCEL, CARD_NOT_BOOKED, cardStateOf } from "../../web/src/calc/recurring.ts";

// 사용자 결정(2026-12-02): 지난달 + 이번 달 + 오늘 기준 3개월 뒤 달까지(12/2 → 11월~3월). 예전(2026-11-30)은 이번 달부터 6개월.
// 자금계획 화면은 달 단위로만 고르므로 3개월 뒤 달은 그 달 끝까지 받는다.
const PLAN_MONTHS_AFTER = 3;
const MAX_PAGES = 300;
const SCREEN_MS = 60000;       // 새 화면: [조회] 뒤 첫 응답을 기다리는 시간
const DETAIL_MS = 30000;       // 지급 요청서 한 건을 기다리는 시간
const KNOWN_BAD = 3, KNOWN_BAD_MS = 8000;   // 이만큼 이어서 못 읽은 요청서는 한 번만 짧게 열어 본다(인트라넷에서 깨진 요청서)
const GIVE_UP = 3;             // 이만큼 이어서 답이 없으면 로그인이 풀린 것으로 보고 멈춘다(예전: 요청서 100건이면 1시간 40분을 기다림)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeCollector({ replaceSources: save, onDone = () => {} }) {
  let status = { running: false, stopping: false, steps: [], finishedAt: "" };
  // 수집 중단(0.11.5, 사용자 2026-12-08): 멈추면 기다리던 것은 바로 끝내고, 연 창·탭을 닫고, 받던 단계가 쓰려던 자료는 버린다.
  // 단계마다 쓸 자료를 모아 두었다가 그 단계가 끝날 때 한꺼번에 쓴다(pending). 그래서 멈추면 끝난 단계는 새 자료, 받던 단계·남은 단계는 예전 자료 그대로.
  let pending = null;
  const replaceSources = async (x) => { if (pending) pending.push(x); else await save(x); };
  const aborts = new Set();      // 멈출 때 바로 끝낼 기다림들
  const opened = new Set();      // 이번 수집이 연 탭(멈출 때 닫음)
  const dropTabs = new Set();    // 멈춘 수집이 쓰던 탭(닫힌 뒤 늦게 온 응답도 버림, 탭 번호는 다시 쓰이지 않음)
  const STOP = "수집 중단";
  const stopped = () => status.stopping;
  async function openTab(opts) {
    if (stopped()) throw new Error(STOP);
    const t = await chrome.tabs.create(opts);
    opened.add(t.id);
    if (stopped()) { chrome.tabs.remove(t.id).catch(() => {}); throw new Error(STOP); }
    return t;
  }
  const stepNotes = new Map();   // tabId -> (글) => void : 카드 화면이 보낸 한 일
  const listeners = new Map();   // tabId -> (msg) => void : 그 탭에서 온 captured 를 단계가 받는다

  const step = (label, id = "") => {
    const s = { id, label, state: "기다림", note: "" };
    status.steps.push(s);
    return s;
  };

  // 화면이 보낸 응답 번호(묶음 6, 2026-12-17): 탭마다 받은 가장 큰 seq. 화면 답(reply)의 sent 만큼 받을 때까지 기다린다(예전: 300ms 잠깐 기다림).
  const heardSeq = new Map();
  // 화면이 다시 읽히면 번호가 1부터 다시 시작하므로 화면 표(page)마다 센다.
  function heard(tabId, seq, page = "") {
    const k = `${tabId}|${page}`;
    if (Number.isFinite(seq) && seq > (heardSeq.get(k) || 0)) heardSeq.set(k, seq);
  }
  /** 화면이 답하기 전에 보낸 응답(sent 번까지)이 배경에 다 올 때까지. 번호가 없는 답(예전 화면 스크립트)은 기다리지 않는다.
   *  상한(5초)이 지나도 다 안 오면 던진다 — 빠진 응답으로 만든 자료를 저장하지 않게(검토 2026-12-17, 예전: 조용히 넘어감). */
  async function drained(tabId, r, ms = 5000) {
    const want = Number(r?.sent), k = `${tabId}|${r?.page || ""}`;
    if (!(want > 0)) return;
    for (const t0 = Date.now(); (heardSeq.get(k) || 0) < want && Date.now() - t0 < ms && !stopped(); ) await sleep(50);
    const got = heardSeq.get(k) || 0;
    if (got < want && !stopped()) throw new Error(`화면이 보낸 응답 ${cnt(want)}개 중 ${cnt(got)}개만 왔습니다(${ms / 1000}초 기다림)`);
  }

  /** 탭에서 온 captured 를 단계가 가로챘으면 true(저장소에 바로 쓰지 않음). */
  function intercept(tabId, msg) {
    heard(tabId, msg?.seq, msg?.page);
    // 멈춘 수집의 탭에서 늦게 온 응답은 받지도 쓰지도 않는다(직접 연 화면으로 저장되지 않게).
    if (dropTabs.has(tabId)) return true;
    const f = listeners.get(tabId);
    if (!f) return false;
    msg.at = new Date().toISOString();   // 받은 시각(시산표·분개장을 같은 때 받았는지 맞춰 볼 때 씀)
    f(msg);
    return true;
  }

  function waitCaptured(tabId, test, ms) {
    return new Promise((resolve) => {
      if (stopped()) return resolve(null);
      const got = [];
      const end = (v) => { clearTimeout(t); listeners.delete(tabId); aborts.delete(abort); resolve(v); };
      const abort = () => end(null);
      const t = setTimeout(abort, ms);
      aborts.add(abort);
      listeners.set(tabId, (m) => {
        got.push(m);
        if (test(m, got)) end(got);
      });
    });
  }

  function loaded(tabId, ms) {
    return new Promise((resolve) => {
      if (stopped()) return resolve();
      const t = setTimeout(done, ms);
      aborts.add(done);
      function done() { clearTimeout(t); aborts.delete(done); chrome.tabs.onUpdated.removeListener(on); resolve(); }
      function on(id, info) { if (id === tabId && info.status === "complete") done(); }
      chrome.tabs.onUpdated.addListener(on);
    });
  }

  /** 새로 연 탭의 화면 스크립트가 준비될 때까지(최대 ms) 다시 물어본다. */
  async function tell(tabId, msg, ms = 30000) {
    const t0 = Date.now();
    for (;;) {
      if (stopped()) throw new Error(STOP);
      try { return await chrome.tabs.sendMessage(tabId, msg); }
      catch (e) {
        if (stopped()) throw new Error(STOP);
        if (!/Receiving end does not exist|Could not establish connection/.test(String(e.message || e)) || Date.now() - t0 > ms) throw e;
        await sleep(500);
      }
    }
  }

  async function smartaTab() {
    const tabs = await chrome.tabs.query({ url: "https://smarta.wehago.com/*" });
    const [act] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return pickSmartaTab(tabs, act?.id);
  }

  // 위하고 화면은 확장이 따로 연 작은 창(앞으로 나오지 않음)에서 연다. 사용자가 보던 창·탭은 그대로 두고 다른 일을 해도 된다.
  // 그 창의 탭에는 화면 스크립트가 '보이는 중'으로 알고 그리게 하는 장치를 켠다(isCollectTab). [조회]·응답은 창이 가려져도 된다.
  // 다만 2026-12-09 진단: 창이 숨으면 조건 목록(고르는 칸)은 열리지 않았다 → 신용카드는 목록 대신 조회 조건을 바꾼다(0.11.12).
  // 자금계획(달 고르기·표 줄 누르기)·초기이월(표 줄 누르기)·사업·기타소득(달력·코드도움)도 화면을 누르므로 같은 약점이 있을 수 있다(미확인).
  let workWin = null, blank = null;   // blank: 창을 열 때 함께 생긴 빈 탭
  /** 작업 창 닫기: 확장이 연 탭만 닫는다. 남는 탭이 없으면 창은 크롬이 닫고, 본인이 그 창에 연 탭이 있으면 창이 남는다. */
  function closeWork() {
    if (blank !== null) chrome.tabs.remove(blank).catch(() => {});
    for (const id of opened) chrome.tabs.remove(id).catch(() => {});
    workWin = blank = null;
  }
  const collectTabs = new Set();
  async function workTab(url) {
    if (workWin) { try { await chrome.windows.get(workWin); } catch { workWin = null; } }
    // 창은 빈 탭 하나로 열어 두고(화면 탭을 닫아도 창이 남게), 화면은 그 창의 새 탭(창 안에서 앞쪽)으로 연다.
    if (stopped()) throw new Error(STOP);
    if (!workWin) { const w = await chrome.windows.create({ url: "about:blank", focused: false, state: "normal", width: 1200, height: 860 }); workWin = w.id; blank = w.tabs?.[0]?.id ?? null; }
    const tab = await openTab({ windowId: workWin, url: "about:blank", active: true });
    collectTabs.add(tab.id);   // 화면 스크립트가 묻기 전에 표시해 둔다
    await chrome.tabs.update(tab.id, { url });
    return tab;
  }
  function closeTab(id) {
    collectTabs.delete(id);
    chrome.tabs.remove(id).catch(() => {});
  }

  /**
   * 위하고 화면 하나를 작업 탭에 열고 run(탭 번호)에게 맡긴 뒤 탭을 닫는다(화면을 여는 길은 이 함수 하나).
   * 화면이 본문을 띄우지 못했다고 알리면(답의 noScreen: [조회]·조건 칸이 끝내 없고 자료도 안 옴, 2026-12-28 거래처별초기이월) 새 탭으로 한 번만 다시 연다.
   * 그 밖의 실패(눌렀는데 자료가 안 옴 등)는 다시 열지 않는다.
   */
  async function onScreen(url, run) {
    for (let n = 1; ; n++) {
      const tab = await workTab(url);
      let r;
      try {
        listeners.set(tab.id, () => {});   // 화면이 열리며 스스로 보낸 응답은 버린다(받는 곳이 없으면 배경이 저장소에 바로 써, 실패한 단계도 자료 일부만 바뀐다)
        await loaded(tab.id, 30000);
        r = await run(tab.id);
      } finally {
        listeners.delete(tab.id);
        closeTab(tab.id);
      }
      if (!r?.noScreen || stopped()) return r;
      if (n === 2) return { ...r, error: `${r.error} · 화면을 다시 열어도 같음` };
    }
  }

  // 분개장: 화면을 열고 [조회]만 누른다. 화면은 끝날짜를 오늘로 잡으므로 조회 요청의 기간을 그해 1/1~12/31로 바꾼다(사용자 결정).
  // 작년 것은 화면 주소의 기수·연도를 작년으로 맞춰 연다(자금계획과 같은 방식).
  async function fetchJournal(src, year, prev) {
    const url = prev ? smartaScreenUrl(src.url, "SABK0113", year) : yearScreenUrl(src.url, "SABK0113", year);   // 올해 것도 그해로(0.11.12: 열린 탭이 작년이어도)
    if (!url) throw new Error("열린 위하고 회계 화면 주소에서 기수·연도를 읽지 못했습니다");
    let got = null;
    const r = await onScreen(url, async (tabId) => {
      // 확장이 [조회]를 누른 뒤 온 응답만 받는다(화면이 열릴 때 스스로 부른 조회는 버림).
      const wait = waitCaptured(tabId, (m) => m.source === "wehago_journal" && m.auto === true, 240000);   // [조회] 찾기 1분 + 응답 3분
      const a = await tell(tabId, { type: "clickQuery", range: { start: `${year}0101`, end: `${year}1231` } }).catch(() => null);
      if (a?.ok) got = await wait;
      return a;
    });
    if (!r?.ok) throw new Error(`${r?.error || "화면과 연결하지 못했습니다"}(위하고 로그인이 풀렸을 수 있음)`);
    if (!got) throw new Error("4분 안에 분개장 응답이 오지 않았습니다");
    const m = got.at(-1);
    if (!m.key.includes(`start_date=${year}0101`) || !m.key.includes(`end_date=${year}1231`)) {
      throw new Error(`기간을 ${year}년 1월 1일~12월 31일로 맞추지 못했습니다(받은 기간: ${m.key})`);
    }
    return m;
  }

  async function journal(s, src) {
    const m = await fetchJournal(src, seoulYear(), false);
    // 응답의 total 은 줄 수라고 믿을 수 없다(카드 화면은 카드 수였음). 0.7.4~0.9.0 은 이 값이 줄 수와 다르면
    // 저장을 막아 분개장을 계속 못 받았다. 막지 않고 값만 남긴다(빠짐은 사이트가 같은 때 시산표와 원 단위로 맞춰 봄).
    const info = { 받은시각: m.at, 받은줄수: m.rows.length, ...(typeof m.total === "number" ? { 응답total: m.total } : {}) };
    // 해가 바뀌면 자리에 있던 작년 분개장을 작년 자리로 옮긴다(1월에 작년 것을 잃지 않게, yearSave).
    const all = (await chrome.storage.local.get("captures")).captures || {};
    const empty = journalEmptyProblem(all, m.key, m.rows.length);
    if (empty) throw new Error(empty);
    await replaceSources(yearSave(all, "wehago_journal", { [m.key]: { rows: m.rows, info } }).save);
    s.note = `${cnt(m.rows.length)}줄`;
    return m.at;
  }

  // 작년 시산표(작년 기수로 연 SACL0104, [조회]만): 지문과 기준일. 못 읽으면 null(그러면 작년 분개장을 다시 받는다).
  async function prevTrial(src, year) {
    const url = smartaScreenUrl(src.url, WEHAGO_SCREENS.trial_balance.code, year);
    if (!url) return null;
    const got = [];
    await onScreen(url, async (tabId) => {
      listeners.set(tabId, (m) => { if (m.source === "wehago_trial_balance" && m.auto === true) got.push(m); });
      const r = await tell(tabId, { type: "queryScreen", source: "wehago_trial_balance", ms: SCREEN_MS }).catch(() => null);
      await drained(tabId, r);
      return r;
    });
    const m = got.at(-1);
    if (!m) return null;
    return { fp: trialFingerprint(m.rows), asOf: baseDate(m.key, new Date()).date, key: m.key, rows: m.rows, at: m.at };
  }

  // 작년 분개장: 보관한 것이 있고 작년 시산표 금액이 그대로면(30일 안) 다시 받지 않는다(사용자 2026-11-30).
  // 올해 분개장(wehago_journal)과 다른 이름으로 둔다(계산에서 두 번 세지 않게).
  async function journalPrev(s, src, asked) {
    const year = seoulYear() - 1;
    const tb = await prevTrial(src, year).catch(() => null);
    // 작년 말 시산표 줄도 남긴다(계산 쪽이 올해 초기이월과 맞춰 봄). 기준일이 작년 12/31일 때만.
    const all = (await chrome.storage.local.get("captures")).captures || {};
    if (tb?.fp && tb.asOf === `${year}-12-31`) {
      await replaceSources(yearSave(all, "wehago_trial_balance_prev", { [tb.key]: { rows: tb.rows, info: { 받은시각: tb.at, 받은줄수: tb.rows.length, 기준일: tb.asOf, 지문: tb.fp } } }).save);
    }
    const stored = storedPrevJournal(all, year);   // 작년 자리에 여러 해가 있을 수 있어 그해 것을 고른다
    const d = decidePrevJournal({ stored, tb, prevYear: year, now: new Date(), asked });
    if (d.reuse) { s.note = `바뀐 것 없음 · 보관한 ${cnt(stored.rows.length)}줄 그대로 씀`; return; }
    const m = await fetchJournal(src, year, true);
    const info = { 받은시각: m.at, 받은줄수: m.rows.length, 지문: tb?.fp ?? "", 지문기준일: tb?.asOf ?? "", 받은까닭: d.why };
    await replaceSources(yearSave(all, "wehago_journal_prev", { [m.key]: { rows: m.rows, info } }).save);
    s.note = `${cnt(m.rows.length)}줄 · ${d.why}`;
  }

  // 0.4.0 화면(시산표·차입금현황·거래처별초기이월): 화면을 열고 [조회]만 누른다('불러오시겠습니까' 읽기 확인만 함께).
  // 그 화면 자료 응답(응답 주소로 알아봄)이 하나라도 와야 바꿔 넣는다. 조각마다 받은 시각·줄 수·화면 전체 건수(있으면)를 붙인다.
  async function screen(s, src, id, ctx) {
    const def = WEHAGO_SCREENS[id];
    const url = yearScreenUrl(src.url, def.code, seoulYear());   // 0.11.12: 열린 탭이 작년 기수여도 올해 화면으로
    if (!url) throw new Error("열린 위하고 회계 화면 주소를 읽지 못했습니다");
    const got = [];
    const r = await onScreen(url, async (tabId) => {
      // 확장이 [조회]를 누른 뒤 온 그 화면 응답만 받는다.
      listeners.set(tabId, (m) => { if (m.source === def.source && m.auto === true) got.push(m); });
      const a = await tell(tabId, { type: "queryScreen", source: def.source, ms: SCREEN_MS }).catch((e) => ({ ok: false, error: String(e.message || e) }));
      await drained(tabId, a);   // 화면이 답하기 전에 보낸 마지막 응답까지
      return a;
    });
    if (r?.error && (!got.length || r.noScreen)) throw new Error(r.error);   // 화면이 안 떴으면 딸린 자료만 왔어도 저장하지 않는다
    if (!got.length) throw new Error(`${Math.round(SCREEN_MS / 1000)}초 안에 자료 응답이 오지 않았습니다(조건·오류 응답만 왔을 수 있음)`);
    // 초기이월은 계정 목록(bsflist_01)이 와야 받는다(묶음 6): 다른 목록만 왔으면 화면이 알린 까닭으로 단계를 실패로 두고 예전 자료를 그대로 둔다.
    if (r?.noList) throw new Error(r.error);
    const last = new Map();
    for (const m of got) last.set(m.key, m);   // 같은 열쇠는 마지막 것
    // 받은 응답이 올해 것인지(연 화면의 기수·요청의 연도 칸): 1월에 위하고가 작년 기수로 답하면 작년 값을 올해 자리에 두지 않는다.
    for (const key of last.keys()) { const bad = responseYearProblem(key, seoulYear(), url); if (bad) throw new Error(bad); }
    const parts = {};
    let rows = 0, total = null, counted = 0;   // counted: 전체 건수를 알려 준 조각의 줄 수
    for (const [key, m] of last) {
      const info = screenInfo({ id, key, rows: m.rows.length, total: m.total ?? null, at: m.at, journalAt: ctx.journalAt, now: new Date() });
      parts[key] = { rows: m.rows, info };
      rows += m.rows.length;
      if (typeof m.total === "number") { total = (total ?? 0) + m.total; counted += m.rows.length; }
    }
    if (total !== null && counted < total) throw new Error(`화면 전체 ${cnt(total)}건 중 ${cnt(counted)}줄만 받았습니다. 이번 것은 저장하지 않았습니다`);
    // 초기이월은 계정 금액만 받는다: 거래처별 값은 사이트가 작년 장부로 만든다(web/src/calc/openingtrade.ts, 2026-12-28 사용자 카드).
    // 시산표·초기이월은 해(기수)가 바뀌면 자리에 있던 작년 것을 작년 자리로 옮긴다(yearSave).
    const kept = (await chrome.storage.local.get("captures")).captures || {};
    const { save, changed } = yearSave(kept, def.source, parts);
    // 해가 바뀌어 옛것을 작년 자리로 옮긴 것이 아닌데 0줄이면 바꾸지 않는다.
    const empty = changed ? "" : emptyProblem(def.label, kept[def.source]?.parts, rows, ctx.emptyOk?.(id));
    if (empty) throw new Error(empty);
    await replaceSources(save);
    const bits = [`${cnt(rows)}줄`];
    if (total !== null) bits.push(counted >= total ? `화면 전체 ${cnt(total)}건` : `화면 전체 ${cnt(total)}건 중 ${cnt(counted)}줄만 받음`);
    if (id === "trial_balance") {
      const i = Object.values(parts).at(-1).info;
      bits.push(`기준일 ${i.기준일}`);
      if (!ctx.journalAt) bits.push("분개장을 못 받아 같은 때 비교는 안 됨");
    }
    if (r.dialog) bits.push(`'${r.dialog}' 확인`);
    s.note = bits.join(" · ");
  }

  // 인사·결산은 한 해마다 새 탭에서 해당 자료의 자동 조회 응답만 모은다.
  async function queryYearScreen(url, query) {
    const got = [];
    let short = "";
    const r = await onScreen(url, async (tabId) => {
      listeners.set(tabId, (m) => { if (m.source === query.source && m.auto === true) got.push(m); });
      const a = await tell(tabId, query).catch((e) => ({ ok: false, error: String(e.message || e) }));
      short = await drained(tabId, a).then(() => "", (e) => String(e.message || e));
      return a;
    });
    return { got, r, short };
  }

  async function saveYears(s, source, results, old, keepOld) {
    const done = settleYears(results, old, keepOld);
    if (done.error) throw new Error(done.error);
    if (done.failed) s.partial = (s.partial || 0) + done.failed;
    await replaceSources({ [source]: done.parts });
    return done.bits.join(" · ");
  }

  // 인사 화면(0.9.6): 달별 합계만 받는다(이름·번호는 화면 스크립트가 넘기기 전에 버림). 해마다 화면을 따로 열고 조각 열쇠는 year=그해.
  // 화면 제목의 해가 받으려는 해와 다르면 저장하지 않는다(인사 화면이 다른 해로 열린 것).
  async function hr(s, src, id) {
    const def = HR_SCREENS[id];
    const now = new Date();
    const results = [];
    const old = ((await chrome.storage.local.get("captures")).captures || {})[def.source]?.parts || {};
    for (const year of hrYears(now, id)) {
      const url = year === seoulYear(now) ? yearScreenUrl(src.url, def.code, year, "humanresource") : smartaScreenUrl(src.url, def.code, year, "humanresource");
      if (!url) throw new Error("열린 위하고 회계 화면 주소를 읽지 못했습니다");
      const { got, r, short } = await queryYearScreen(url, { type: "queryHr", source: def.source, ms: SCREEN_MS, fill: def.fill || "", tab: def.tab || "", open: !!def.open });
      // 해마다 따로 실패한다(settleYears): 한 해를 못 받아도 받은 해는 저장하고, 못 받은 해는 예전 조각을 그대로 두며 단계는 「일부 못 함」.
      // 0.9.11·제안서 2차 5-2 5번은 작년만, 연도 넘어갈 때 점검 「마」(2026-12-17)는 올해도(1월에 새해 화면이 아직 안 열려도 작년 급여 합계는 받게).
      const fail = (error) => results.push({ year, error });
      if (short) { fail(short); continue; }
      if (!got.length) { fail(r?.error || "자료 응답이 오지 않았습니다"); continue; }
      if (r?.year && r.year !== String(year)) { fail(`화면이 ${r.year}년으로 열려 ${year}년 자료를 받지 못했습니다`); continue; }
      // 마지막 조회(조건을 고른 뒤 누른 것). 소득자를 고르는 화면은 소득자가 실린 마지막 응답(뒤늦게 온 다른 응답 하나로 그해를 버리지 않게).
      const m = (def.earnerKey && got.filter((x) => x.earners > 0).at(-1)) || got.at(-1);
      if (m.rows.some((x) => x.진단)) { fail(`화면 칸 이름이 달라 읽지 못했습니다(칸: ${String(m.rows[0].칸).slice(0, 300)})`); continue; }
      if (def.open && !m.rows.length) { fail("사원 목록이 비어 있어 받지 않았습니다(예전 자료 그대로)"); continue; }
      // 묶음 6-2: 소득자를 고르는 화면은 요청에 소득자가 실렸는지로 확인한다(머리줄 체크를 누른 것만 믿지 않음). 0명이면 그해는 받지 않는다.
      if (def.earnerKey && !(m.earners > 0)) { fail("소득자를 고르지 못한 채 조회되어(요청에 소득자 0명) 받지 않았습니다"); continue; }
      // 요청모양(묶음 6): 값 이름과 목록 개수만(값·이름은 남기지 않음).
      results.push({ year, part: { rows: m.rows, info: { 받은시각: m.at, 받은줄수: m.rows.length, 기준연도: String(year), 화면연도: r?.year || "", ...(def.earnerKey ? { 고른소득자수: m.earners } : {}), ...(m.shape ? { 요청모양: m.shape } : {}) } } });
    }
    const note = await saveYears(s, def.source, results, old, () => true);
    s.note = `${note} · ${id === "staff" ? "사원 코드별 판정만(이름·주민번호·생년월일" : "달별 합계만(이름·번호"} 저장 안 함)`;
  }

  // 결산 화면(0.10.0): 재무상태표·이익잉여금처분계산서. 해마다 기수를 바꾼 주소로 열고 [조회]만 누른다. 조각 열쇠 year=그해.
  // 한 해만 못 받으면 그해의 예전 자료를 남길 수 있는지 확인하고, 받은 해는 저장한다.
  // 올해 것도 기수·연도를 그해로 맞춘 주소로 연다(연초에 위하고 탭이 작년 기수로 열려 있어도 해가 섞이지 않게).
  async function closing(s, src, id) {
    const def = CLOSE_SCREENS[id];
    const now = new Date();
    const results = [];
    const old = ((await chrome.storage.local.get("captures")).captures || {})[def.source]?.parts || {};
    const cur = seoulYear(now);
    // 못 받은 해의 예전 조각: 올해 것은 그대로(같은 해 앞선 것), 작년 것은 그 해가 끝난 뒤 받았고(처분 전 자료가 아님) 해 확인을 통과한 것만.
    const keepOld = (year, prev) => year === cur || (seoulYearOf(prev.info?.받은시각 || prev.at) > String(year) && !responseYearProblem(prev.info?.요청, year, smartaScreenUrl(src.url, def.code, year)));
    for (const year of closeYears(now)) {
      const url = smartaScreenUrl(src.url, def.code, year) || (year === cur ? smartaScreenUrl(src.url, def.code) : null);
      const fail = (error) => results.push({ year, error });
      if (!url) { fail("열린 위하고 회계 화면 주소를 읽지 못했습니다"); continue; }
      const { got, r, short } = await queryYearScreen(url, { type: "queryScreen", source: def.source, ms: SCREEN_MS });
      if (short) { fail(short); continue; }
      const m = got.at(-1);
      if (!m) { fail(r?.error || `${Math.round(SCREEN_MS / 1000)}초 안에 자료 응답이 오지 않았습니다`); continue; }
      if (m.rows.some((x) => x.진단)) { fail(`화면 칸 이름이 달라 읽지 못했습니다(칸: ${String(m.rows[0].칸).slice(0, 300)})`); continue; }
      // 해 확인: 요청의 기수가 연 화면과 같은지. 처분계산서의 da_tdatey 는 처분확정일이 아니라 나란히 온 전기 칸의 연도라 쓰지 않는다(2026-12-28 실제: 2026년 화면에 "2025").
      const wrong = responseYearProblem(m.key, year, url);
      if (wrong) { fail(wrong); continue; }
      results.push({ year, part: { rows: m.rows, info: { 받은시각: m.at, 받은줄수: m.rows.length, 기준연도: String(year), 요청: m.key.slice(0, 300) } } });
    }
    // 해마다 따로 실패(연도 넘어갈 때 점검 「마」): 1월에 새 기수 화면이 아직 없어도 작년 확정 계산서는 저장한다. 모든 해를 못 받으면 단계 실패.
    s.note = await saveYears(s, def.source, results, old, keepOld);
  }

  // 신용카드(0.8.0): 화면을 열고 구분 2.매입·자료 2.카드사를 고른 뒤 [조회]. 기간은 화면 기본(올해 1/1~12/31).
  // 줄마다 전표상태가 있어야 받는다(장부에 이미 든 것과 아직 안 든 것을 나누는 칸, 사용자 2026-11-30).
  // 해마다 따로 받고 따로 실패한다. 받은 해만 바꾸고 다른 해 조각은 그대로 둔다(yearSave). 1~3월에는 작년 목록도 다시 받는다(prevYearOpen).
  async function card(s, src) {
    const now = new Date(), year = seoulYear(now), years = prevYearOpen(now) ? [year, year - 1] : [year];
    const bits = [], bad = [], trail = [];
    let parts = {};
    for (const y of years) {
      const dg = {};
      try { const r = await cardRun(src, dg, y); parts = { ...parts, ...r.parts }; bits.push(years.length > 1 ? `${y}년 ${r.note}` : r.note); }
      catch (e) {
        if (stopped()) throw e;
        const why = String(e?.message || e);
        bad.push(years.length > 1 ? `${y}년 못 받음(${why})` : why);
        trail.push(...(dg.trail || []));
      }
    }
    const old = (await chrome.storage.local.get("captures")).captures || {};
    let save = Object.keys(parts).length ? yearSave(old, CARD_SCREEN.source, parts).save : null;
    // 못 받은 해가 있으면 까닭과 화면에서 한 일을 「진단」 조각으로 남긴다(0.11.9): 버킷에서 바로 읽어 원인을 가리게.
    if (bad.length) save = { [CARD_SCREEN.source]: cardDiagParts(save?.[CARD_SCREEN.source] ?? old[CARD_SCREEN.source]?.parts, { version: chrome.runtime.getManifest().version, error: bad.join(" · "), trail }) };
    if (bad.length === years.length) {
      try { await replaceSources(save); } catch { /* 진단을 못 남겨도 오류는 그대로 알린다 */ }
      throw new Error(bad.join(" · "));
    }
    await replaceSources(save);
    if (bad.length) s.partial = (s.partial || 0) + bad.length;
    s.note = [...bits, ...bad].join(" · ");
  }
  async function cardRun(src, dg, year) {
    // 받을 해의 기수·연도로 맞춘 주소로 연다(0.11.4): 열린 위하고 탭이 다른 기수여도 그해 목록을 받게.
    const url = cardScreenUrl(src.url, year);
    if (!url) throw new Error("열린 위하고 회계 화면 주소를 읽지 못했습니다");
    const caps = [];
    const r = await onScreen(url, async (tabId) => {
      caps.length = 0;   // 다시 연 화면의 것만(엑셀 자리 from 은 그 화면에서 보낸 차례로 센다)
      listeners.set(tabId, (m) => { if (m.source === CARD_SCREEN.source && m.auto === true) caps.push(m); });
      const live = [];
      stepNotes.set(tabId, (t) => { if (live.length < 200) live.push(t); });
      try {
        const a = await tell(tabId, { type: "queryCard", ms: SCREEN_MS }).catch((e) => ({ ok: false, error: String(e.message || e) }));
        // 화면이 돌려준 기록이 없으면(연결이 끊김) 그때그때 받은 기록을 쓴다. 응답이 모자라 아래에서 실패해도 진단 기록에 남게 먼저 적는다.
        dg.trail = [...(dg.trail || []), ...(a?.trail?.length ? a.trail : live), `받은 응답: ${cardCapturesNote(caps)}`];
        await drained(tabId, a);
        return a;
      } finally { stepNotes.delete(tabId); }
    });
    if (!caps.length) throw new Error(r?.error || "카드 목록이 오지 않았습니다");
    // 그해 기간의 카드사 목록(조건 값 15)은 언제 왔든 쓴다. 엑셀 후보는 엑셀 항목을 고른 뒤(relay 가 알려 준 자리 from) 온 것만.
    const ex = r?.excel;
    const sp = splitCardCaptures(caps, ex ? ex.from || caps.length : caps.length, year);
    const m = sp.company;
    if (!m && !caps.some((c) => cardYearOf(c.key) === year)) throw new Error(`${year}년 카드 목록이 아닙니다(받은 것: ${sp.other.map((y) => y ?? "기간 모름").join("·")}). 위하고 회계 연도를 ${year}년으로 바꾼 뒤 다시 받아 주세요`);
    if (!m) throw new Error(`카드사 목록이 오지 않았습니다(받은 응답: ${cardCapturesNote(caps)}). 받지 않고 이전 자료를 그대로 둡니다`);
    // 이 화면 응답의 total 은 줄 수가 아니다(2026-11-30 실제: 3,132줄에 total 12 = 카드 수). 전체건수로 남기지 않는다.
    const plan = cardRunPlan(r);
    if (plan.error) throw new Error(plan.error);
    const how = plan.how;
    // 받았을 때도 화면에서 한 일을 남긴다(묶음 6, 2026-12-17): 전표상태를 어떤 방법으로 바꿨는지가 성공 때는 남지 않아 겹겹 대안을 줄이지 못했다. 조건 이름·줄 수뿐.
    const done = (dg.trail || []).join(" / ").slice(0, 8000);
    const parts = { [m.key]: { rows: m.rows, info: { 받은시각: m.at, 받은줄수: m.rows.length, 자료: "카드사", 받은방법: how, ...(m.cond ? { 요청조건: m.cond } : {}), ...(m.shape ? { 요청모양: m.shape } : {}), ...(done ? { 한일: done } : {}) } } };
    // 엑셀로 올린 카드 자료(0.11.2): 항목이 있고 목록이 왔으면 다른 열쇠 조각으로 함께 둔다. 항목이 없거나 0줄이면 카드사 목록만.
    // 항목은 있는데 못 받았으면(고르기 실패·응답 없음·엑셀 목록이 아님) 단계를 실패로 둔다 — 통째로 바꾸면 전에 받은 엑셀 조각이 사라진다.
    const xr = ex?.found ? excelResult(sp.excel) : ex?.error ? { error: ex.error } : { capture: null };
    if (xr.error) throw new Error(`엑셀로 올린 카드 자료를 받지 못했습니다: ${xr.error}`);
    const x = xr.capture;
    if (x) parts[excelCardKey(x.key)] = { rows: x.rows, info: { 받은시각: x.at, 받은줄수: x.rows.length, 자료: CARD_EXCEL, 받은방법: how, ...(x.cond ? { 요청조건: x.cond } : {}), ...(x.shape ? { 요청모양: x.shape } : {}) } };
    // 전표상태 「전체」로 받은 목록인지 한 곳(cardListProblem)에서 본다: 칸 글자, 못 읽었으면 받은 줄의 상태.
    const stored = Object.entries(((await chrome.storage.local.get("captures")).captures || {})[CARD_SCREEN.source]?.parts || {});
    const hadRows = stored.some(([k, p]) => cardYearOf(k) === year && (p.rows || []).length > 0);
    const listProblem = cardListProblem(r?.status, m.rows, hadRows, r?.statusOptions);
    if (listProblem) throw new Error(listProblem);
    const booked = m.rows.filter((y) => CARD_BOOKED.has(cardStateOf(y))).length;
    const all = [...m.rows, ...(x ? x.rows : [])];
    const notBooked = all.filter((y) => CARD_NOT_BOOKED.has(cardStateOf(y))).length;
    const excelNote = x ? `엑셀 ${cnt(x.rows.length)}줄` : ex?.found ? "엑셀 자료 0줄" : "자료 칸에 엑셀 항목 없음";
    return { parts, note: `카드사 ${cnt(m.rows.length)}줄 · ${excelNote} · 장부 미반영(확정가능·미추천) ${cnt(notBooked)}줄${booked ? "" : " · 전표확정 줄이 없음 — 위하고 전표상태가 「전체」인지 확인해 주세요"}${r?.status == null ? " · 전표상태 칸을 읽지 못함" : ""}` };
  }

  // 자금계획: 작업 창에서 연다. 기수가 해마다 달라 해마다 화면을 따로 연다.
  // 달마다 계획월 고르기 → [조회] → 자금항목 줄마다 상세. 모든 달을 받았을 때만 바꿔 넣는다.
  async function plan(s, src, zeroOk) {
    const months = planMonths(new Date(), PLAN_MONTHS_AFTER + 1);
    const buf = [];
    try {
      for (const [year, yms] of monthsByYear(months)) {
        const url = smartaScreenUrl(src.url, "SAFM0102", year);
        if (!url) throw new Error("열린 위하고 회계 화면 주소에서 기수·연도를 찾지 못했습니다");
        let at = "";   // 받던 달(실패 문구에 씀)
        const r = await onScreen(url, async (tabId) => {
          listeners.set(tabId, (m) => buf.push(m));
          for (const ym of yms) {
            at = `${ym.slice(0, 4)}년 ${+ym.slice(4)}월`;
            s.note = `${at} 받는 중`;
            const a = await tell(tabId, { type: "collectMonth", ym }).catch((e) => ({ ok: false, error: String(e.message || e) }));
            if (!a?.ok) return a;
            await drained(tabId, a);
          }
          return { ok: true };
        });
        if (!r?.ok) throw new Error(`${at}: ${r?.error || "화면과 연결하지 못함"}`);
      }
      const by = { wehago_plan: {}, wehago_plan_detail: {} };
      for (const m of buf) if (by[m.source]) by[m.source][m.key] = m.rows;
      const n = Object.values(by.wehago_plan_detail).reduce((a, r) => a + r.length, 0);
      const old = (await chrome.storage.local.get("captures")).captures || {};
      const empty = emptyProblem("자금계획", old.wehago_plan_detail?.parts, n, zeroOk);
      if (empty) throw new Error(empty);
      await replaceSources(by);
      s.note = `${cnt(months.length)}개월 · 상세 ${cnt(n)}줄`;
    } finally { /* 탭은 위에서 닫음 */ }
  }

  // 인트라넷 목록(프로젝트·지급요청) 읽기는 이 함수 하나다(0.11.19, 2026-12-17 사용자 「땜빵 말고 근원부터」: 올해·내년·작년 목록이 같은 길).
  // kind: project | payment, year: 읽을 해(서울 날짜 기준), store: 저장 자리(올해 = intranet_projects·intranet_payments, 그 밖 = …_next·…_prev).
  // ① 1쪽을 주소로 연다. ② 연도 칸이 그 해가 아니면 그 해를 고른다(인트라넷은 연도를 주소가 아니라 화면 칸으로 바꾸고, 고른 해를 로그인에 기억한다,
  //    2026-12-01·12-17 사용자 확인). ③ 고르지 않았으면 쪽 주소로, 골랐으면 쪽마다 그 해 검색 양식을 쪽 링크 주소로 보내 끝까지 읽는다
  //    (인트라넷은 주소의 gyear 를 무시하므로 링크만 누르면 2쪽부터 올해 목록이 나온다, 2026-12-23 수집 기록 3번 모두, 0.11.34).
  // ④ 쪽마다 번호가 1씩 이어지는지(pageGap), 끝에서 마지막 번호가 1인지 본다. 어긋나면 이번 것은 버리고 예전 자료를 둔다(빠진 목록을 저장하지 않음).
  // ⑤ 끝나면(실패해도) 연도 칸을 처음 해로 돌려 둔다: 본인이 보던 화면·다음 수집이 바뀌지 않게.
  // 올해가 아닌 자리만: 받은 것이 올해 목록과 같으면 그 해 목록이 아니므로 비우고, 실패하면 까닭을 「진단」 조각으로 남긴다(올해 자리는 실패해도 건드리지 않음).
  // slot: 이 자리의 해(올해·내년·작년 = 시작할 때 정한 해, 받을 해가 없어도). 「없음」 조각 열쇠에 붙인다(0.11.28).
  async function intranetList(s, kind, year, store, slot, zeroOk) {
    const source = kind === "project" ? "intranet_projects" : "intranet_payments";
    const own = store === source;   // 올해 자리
    // 받을 것이 없을 때도 줄 없는 조각 하나를 남긴다: 사이트 「받을 때」가 받은 것으로 알아보게(진단 조각과 달리 받은 것).
    const none = (why) => replaceSources({ [store]: { [intranetPartKey("없음", slot)]: { rows: [], info: { 없음: why } } } });
    if (year === null) { untouched.add(s); await none("새 인트라넷 첫 해 전"); s.note = "받을 해 없음(새 인트라넷 첫 해 전)"; return; }
    const tab = await openTab({ url: "about:blank", active: false });
    // 한 일을 차례로 적어 둔다(화면 짜임만. 자료 값은 아님, 0.9.3). 올해가 아닌 자리에서 실패하면 「진단」으로 남겨 까닭을 찾는다.
    const trail = [];
    let cleared = false;   // 그 해 목록을 비웠음(쓰기는 단계 끝에 한꺼번에 하므로 아래 진단이 저장소 대신 이것을 본다, 0.11.5)
    const mark = (step, m, extra) => trail.push({ step, ...(m ? pageShape(m, year) : {}), ...(extra || {}) });
    const load = async (url, label) => {
      const wait = waitCaptured(tab.id, (m) => m.source === source, 30000);
      await chrome.tabs.update(tab.id, { url });
      const m = (await wait)?.at(-1) ?? null;
      mark(label, m);
      return m;
    };
    const pick = async (m, y) => {
      const sel = pickYearSelect(m.selects, y);
      if (!sel) throw new Error(`${y}년을 고르는 칸을 못 찾았습니다(화면의 고르는 칸: ${(m.selects || []).map((x) => x.name || "이름 없음").join(", ") || "없음"})`);
      const wait = waitCaptured(tab.id, (x) => x.source === source, 20000);
      const r = await tell(tab.id, { type: "pickYear", index: sel.index, value: sel.value });
      mark(`${y}년 고르기`, null, { 칸: sel.index, 값: sel.value, 답: r || null });
      if (!r?.ok) throw new Error(`${y}년을 고르지 못했습니다(${r?.why || "응답 없음"})`);
      const got = (await wait)?.at(-1) ?? null;
      mark(`${y}년 고른 뒤`, got);
      if (!got) throw new Error(`${y}년을 골랐는데 목록이 다시 열리지 않았습니다`);
      const now = pickYearSelect(got.selects, y)?.now;
      if (now !== String(y)) throw new Error(`${y}년을 골랐는데 화면은 ${now || "알 수 없는 연도"}입니다`);
      return got;
    };
    const flat = (ps) => Object.values(ps || {}).flatMap((p) => (Array.isArray(p) ? p : p.rows || []));
    let before = "";
    try {
      const m0 = await load(intranetPageUrl(kind, 1, 0), "목록 열기");
      if (!m0) throw new Error("목록을 읽지 못했습니다(인트라넷 로그인이 필요할 수 있음)");
      // 첫 쪽에 목록 표가 없으면(로그인 화면·오류 화면·화면 모양 바뀜) 빈 목록이 아니라 읽기 실패다. 예전 목록을 지우지 않는다(코덱스 검토 확장 H06).
      if (!m0.rows?.length && m0.listed === false) throw new Error("목록 표를 찾지 못했습니다(화면 모양이 바뀌었거나 로그인이 풀렸을 수 있음). 예전 목록은 그대로 둡니다");
      const sel = pickYearSelect(m0.selects, year);
      before = sel?.now || "";
      if (!sel && hasYearSelect(m0.selects)) {
        // 연도 칸은 있는데 그 해 보기가 없다: 그 해 목록이 없는 것(올해가 아닌 자리). 올해 보기가 없는 것은 화면이 바뀐 것이다.
        if (own) throw new Error(`연도 칸에 ${year}년 보기가 없습니다(화면 모양이 바뀌었을 수 있음). 예전 목록은 그대로 둡니다`);
        await none(`${year}년 보기가 없음`);
        s.note = `${year}년 보기가 없음(그 해 목록 없음)`;
        return;
      }
      const picked = !!sel && sel.now !== String(year);
      let m = picked ? await pick(m0, year) : m0;
      const parts = {}, seen = new Set();
      let rows = 0, last = null, ended = false;
      for (let n = 1; n <= MAX_PAGES; n++) {
        const sig = pageSig(m.rows);
        if (!sig || !m.rows.some((r) => listNo(r) !== null)) { ended = true; break; }   // 그 해에 줄이 없거나(합계 줄만) 끝 쪽
        if (seen.has(sig)) {
          // 쪽 주소로 넘길 때 끝을 지나면 마지막 쪽이 다시 올 수 있다. 2쪽이 1쪽과 같거나 링크로 넘겼는데 같으면 쪽 넘기기가 안 된 것.
          if (picked || n === 2) throw new Error(`${cnt(n)}쪽이 앞 쪽과 같습니다(쪽 넘기기가 안 됨)`);
          ended = true;
          break;
        }
        const gap = pageGap(last, m.rows);
        if (gap) throw new Error(`${cnt(n)}쪽: ${gap}. 이번 목록은 저장하지 않았습니다`);
        seen.add(sig);
        // 쪽 이름: 주소로 읽었으면 화면이 준 이름(page=N), 링크로 읽었으면 주소가 바뀌지 않으므로 지어 붙인다. 어느 자리든 그 해 gyear 를 붙인다(사이트가 받은 시각이 아니라 열쇠로 해를 앎, 0.11.28).
        const base = picked ? `page=${kind === "project" ? (n === 1 ? 1 : rows) : n}` : m.key;
        parts[intranetPartKey(base, year)] = m.rows;
        rows += m.rows.length;
        const ln = listNo(m.rows.at(-1));
        if (ln !== null) last = ln;
        s.note = `${own ? "" : `${year}년 `}${cnt(n)}쪽 · ${cnt(rows)}줄`;
        if (last === 1) { ended = true; break; }   // 번호 1까지 왔으면 끝
        if (picked) {
          const i = nextPagerIndex(m.pager, kind === "project" ? rows : n + 1, n + 1);
          if (i < 0) { ended = true; break; }
          const wait = waitCaptured(tab.id, (x) => x.source === source, 30000);
          const r = await tell(tab.id, { type: "goPage", index: i, year: pickYearSelect(m.selects, year) });
          const got = r?.ok ? (await wait)?.at(-1) ?? null : null;
          mark(`${cnt(n + 1)}쪽`, got, { 누른링크: m.pager?.[i] || null, 답: r || null });
          if (!got) throw new Error(`${cnt(n + 1)}쪽을 읽지 못했습니다${r?.why ? `(${r.why})` : ""}`);
          if (pickYearSelect(got.selects, year)?.now !== String(year)) throw new Error(`${cnt(n + 1)}쪽으로 넘기자 ${year}년 조회가 풀렸습니다. 이번 목록은 저장하지 않았습니다`);
          m = got;
        } else {
          const got = await load(intranetPageUrl(kind, n + 1, rows), `${cnt(n + 1)}쪽`);
          if (!got) throw new Error(`${cnt(n + 1)}쪽을 읽지 못했습니다`);
          if (sel && pickYearSelect(got.selects, year)?.now !== String(year)) throw new Error(`${cnt(n + 1)}쪽이 ${year}년 목록이 아닙니다. 이번 목록은 저장하지 않았습니다`);
          m = got;
        }
      }
      if (!ended) throw new Error(`${cnt(MAX_PAGES)}쪽을 넘겨도 끝이 나오지 않았습니다`);
      if (last !== null && last !== 1) throw new Error(`마지막 번호가 ${last}입니다(1까지 와야 함). 이번 목록은 저장하지 않았습니다`);
      if (!rows) {
        const all = (await chrome.storage.local.get("captures")).captures || {};
        const same = Object.fromEntries(Object.entries(all[store]?.parts || {}).filter(([k]) => k === intranetPartKey(k, year)));
        const empty = emptyProblem(`${year}년 목록`, same, 0, zeroOk);
        if (empty) throw new Error(empty);
      }
      if (!own) {
        // 내용으로 확인한다: 올해 목록과 같으면 그 해 목록이 아니다. 저장하지 않고, 예전에 잘못 저장된 것도 비운다.
        const all = (await chrome.storage.local.get("captures")).captures || {};
        if (sameYearList(flat(parts), flat(all[source]?.parts), kind)) {
          await replaceSources({ [store]: {} });
          cleared = true;
          throw new Error(`${year}년 목록을 받지 못했습니다(올해 목록과 같음). ${year}년 목록은 비워 두었습니다`);
        }
      }
      await replaceSources({ [store]: parts });
      if (!own) s.note = `${year}년 ${cnt(rows)}줄`;
    } catch (e) {
      // 올해가 아닌 자리: 못 받은 까닭을 「진단」 조각으로 남긴다. 앞서 제대로 받아 둔 그 해 목록이 있으면 그대로 둔다.
      if (!own) {
        try {
          const all = (await chrome.storage.local.get("captures")).captures || {};
          const old = all[store]?.parts || {};
          const keep = cleared || sameYearList(flat(old), flat(all[source]?.parts), kind) ? {} : keptParts(old);
          await replaceSources({ [store]: { ...keep, 진단: { rows: [], info: { 버전: chrome.runtime.getManifest().version, 연도: year, 오류: String(e?.message || e), 한일: JSON.stringify(trail).slice(0, 60000) } } } });
        } catch { /* 진단을 못 남겨도 오류는 그대로 알린다 */ }
      }
      throw e;
    } finally {
      // 연도 칸을 원래대로: 목록을 다시 열어 지금 연도가 처음과 다르면 처음 연도로 조회해 둔다.
      try {
        const m = before && before !== String(year) ? await load(intranetPageUrl(kind, 1, 0), "목록 다시 열기") : null;
        const now = m ? pickYearSelect(m.selects, before)?.now : "";
        if (m && now && now !== before) await pick(m, before);
      } catch { /* 돌려놓기 실패는 다음 수집이 연도 칸을 보고 다시 고른다 */ }
      chrome.tabs.remove(tab.id).catch(() => {});
    }
  }

  // 인트라넷 지급 요청서 보기(cmd=check): 방금 받은 지급 요청 목록에서 지급요청일이 90일 전부터인 것만 하나씩 열어 읽는다.
  // 못 읽은 건은 새 탭으로 한 번 더 열어 본다(알림창 등으로 탭이 멈췄을 수 있음). 그래도 못 읽으면 그 건만 「못 읽음」으로 남기고
  // 나머지는 저장한다(0.7.3, 2026-11-30: 한 건 때문에 상세 전체를 못 바꾸던 문제). 사이트 점검이 못 읽은 건을 알린다.
  // 모두 못 읽으면(로그인 끊김 등) 예전 것을 둔다.
  async function paymentDetails(s) {
    const all = (await chrome.storage.local.get("captures")).captures || {};
    // 올해 ± 1년 목록의 요청 모두(0.11.19). 상세 열쇠는 pro_num·quo_num 이라 해가 달라도 겹치지 않는다.
    const rows = ["intranet_payments", "intranet_payments_next", "intranet_payments_prev"].flatMap((k) => Object.values(all[k]?.parts || {}).flatMap((p) => p.rows || []));
    const today = seoulYmd8();
    const queries = pickDetails(rows, today), listed = pickDetails(rows, today, Infinity);
    if (!rows.length) throw new Error("지급 요청 목록이 없어 상세를 읽을 수 없습니다");
    let tab = await openTab({ url: "about:blank", active: false });
    const parts = {};
    const failed = [], known = [];   // 이번에 새로 못 읽은 것 · 전부터 안 열리는 것
    const oldDetails = all.intranet_payment_details?.parts || {};
    let kept = 0, got1 = 0, inRow = 0, cut = 0, cutKept = 0, stop = false;   // inRow: 이어서 못 읽은 건수, cut: 멈춰서 열지 않은 건수(cutKept: 그중 예전 상세가 있는 것)
    const open = async (q, ms) => {
      const wait = waitCaptured(tab.id, (m) => m.source === "intranet_payment_details" && m.key === q, ms);
      await chrome.tabs.update(tab.id, { url: `https://intranet.plant8.co.kr/preview/paymentwrite?${q}` });
      return wait;
    };
    // 멈췄을 수 있는 탭은 닫고 새로 연다. 닫기 전에 탭이 간 주소(인트라넷 안 경로만)를 남긴다(원인 찾기용).
    const fresh = async () => {
      let where = "";
      try { const u = new URL((await chrome.tabs.get(tab.id)).url || ""); where = u.host === "intranet.plant8.co.kr" ? u.pathname + u.search : u.host; } catch { /* 모름 */ }
      chrome.tabs.remove(tab.id).catch(() => {});
      tab = await openTab({ url: "about:blank", active: false });
      return where;
    };
    try {
      const read = (q, got) => { parts[q] = got.at(-1).rows; got1++; inRow = 0; };
      const miss = async (q, prev, times, bad) => {
        // 못 읽은 건: 예전에 읽은 상세가 있으면 지우지 않고 그대로 둔다(못읽음 = 이어서 못 읽은 횟수, 제안서 2차 5-2 5번).
        const where = await fresh();
        if (bad) known.push(q); else { failed.push(q); inRow++; }
        parts[q] = { ...(prev ? keepPart(prev) : { rows: [] }), info: { ...(prev?.info || {}), 못읽음: times + 1, 열린주소: where } };
        if (prev?.rows?.length) kept++;
      };
      const seen = (q) => { const prev = oldDetails[q], times = Number(prev?.info?.못읽음) || 0; return [prev, times, times >= KNOWN_BAD]; };
      for (const [i, q] of queries.entries()) {
        if (q in parts) continue;   // 아래에서 먼저 열어 본 것
        const [prev, times, bad] = seen(q);
        // 이어서 못 읽으면 로그인이 풀렸는지, 그 몇 건만 깨졌는지 아직 안 연 맨 뒤 한 건으로 가린다. 열리면 이어서 받는다.
        if (inRow >= GIVE_UP && !stop) {
          const far = queries.slice(i).findLast((x) => !(x in parts) && !seen(x)[2]);
          const got = far && await open(far, DETAIL_MS);
          if (got) read(far, got); else { stop = true; if (far) await miss(far, ...seen(far)); }
          if (q in parts) continue;
        }
        if (stop) {
          cut++;
          if (prev?.rows?.length) cutKept++;
          parts[q] = prev ? keepPart(prev) : { rows: [], info: { 못읽음: 1 } };
          continue;
        }
        let got = await open(q, bad ? KNOWN_BAD_MS : DETAIL_MS);
        if (!got && !bad) { await fresh(); got = await open(q, DETAIL_MS); }
        if (got) read(q, got); else await miss(q, prev, times, bad);
        s.note = `${cnt(i + 1)} / ${cnt(queries.length)}건${failed.length ? ` · 못 읽음 ${cnt(failed.length)}` : ""}`;
      }
      const why = stop ? `이어서 ${cnt(GIVE_UP)}건을 읽지 못해 멈췄습니다. 인트라넷에 로그인한 뒤 다시 받아 주세요` : "";
      if (failed.length && !got1) throw new Error(why || `상세 ${cnt(queries.length)}건을 하나도 읽지 못했습니다(인트라넷 로그인이 필요할 수 있음)`);
      // 지급일이 90일 지나 다시 열지 않는 요청도 이미 읽은 상세는 남긴다(예전: 90일이 지나면 지워져 지난 지급의 품목·세부가 사라짐).
      for (const q of listed) if (!(q in parts) && oldDetails[q]?.rows?.length) parts[q] = keepPart(oldDetails[q]);
      await replaceSources({ intranet_payment_details: parts });
      if (failed.length || cut) s.partial = failed.length + cut;
      s.note = [`${cnt(got1)}건(지급요청일 90일 전부터)`, why, cut ? `열지 않은 ${cnt(cut)}건${cutKept === cut ? "은 예전 그대로" : cutKept ? `(${cnt(cutKept)}건은 예전 그대로, ${cnt(cut - cutKept)}건은 아직 상세 없음)` : "은 아직 상세 없음"}` : "",
        failed.length ? `못 읽은 ${cnt(failed.length)}건${kept ? `(${cnt(kept)}건은 예전 상세 그대로)` : ""}: ${failed.slice(0, 10).join(", ")}${failed.length > 10 ? ` 외 ${cnt(failed.length - 10)}건` : ""}` : "",
        known.length ? `전부터 안 열리는 ${cnt(known.length)}건은 이번에도 안 열림` : ""].filter(Boolean).join(" · ");
    } finally {
      chrome.tabs.remove(tab.id).catch(() => {});
    }
  }

  // 수집 기록(runlog.js). 기록을 못 읽거나 못 남겨도 수집은 계속한다(까닭은 logError 로 화면에 알린다).
  const untouched = new WeakSet();   // 사이트를 열지 않고 끝난 단계(받을 해가 없음): 사이트가 답하는지 알 수 없어 이어 실패한 수를 바꾸지 않는다
  let logError = "";
  async function readLog() {
    try { return savedRun((await chrome.storage.local.get(COLLECT_LOG))[COLLECT_LOG], new Date().toISOString()).log; }
    catch (e) { logError = String(e?.message || e); return { run: null, last: {} }; }
  }
  async function writeLog(log) {
    try { await chrome.storage.local.set({ [COLLECT_LOG]: log }); logError = ""; } catch (e) { logError = String(e?.message || e); }
  }
  /** 사이트·확장 창에 답할 수집 상태: 모으는 중이면 지금 것, 아니면 저장해 둔 마지막 수집. last = 단계마다 마지막으로 받아 본 결과. */
  async function report() {
    const raw = (await chrome.storage.local.get(COLLECT_LOG).catch(() => ({})))[COLLECT_LOG];
    if (status.running || status.steps.length) return { ...status, last: raw?.last || {}, ...(logError ? { logError } : {}) };
    const { cut, log } = savedRun(raw, new Date().toISOString());
    if (cut) await writeLog(log);
    return { running: false, stopping: false, steps: log.run?.steps || [], finishedAt: log.run?.finishedAt || "", byAuto: !!log.run?.byAuto, last: log.last };
  }

  let last = {};   // 단계마다 마지막 결과. 자료를 지우면(forget) 모으는 중에도 비운다
  async function run(only, asked, byAuto) {
    status = { running: true, stopping: false, steps: [], finishedAt: "", byAuto };
    const startedAt = new Date().toISOString();
    last = (await readLog()).last;
    const keepLog = () => writeLog({ run: { startedAt, byAuto, finishedAt: status.finishedAt, steps: status.steps.map((s) => ({ ...s })) }, last });
    const zeroOk = (id) => emptyOk(last, id, asked);
    const ctx = { journalAt: "", emptyOk: zeroOk };   // 분개장을 받은 시각(시산표 조각에 함께 남김)
    const yrs = intranetYears();     // 올해·내년·작년은 한 번만 정한다(12/31 자정을 넘기는 수집도 같은 해로)
    const work = {
      journal: async (s, src) => { ctx.journalAt = (await journal(s, src)) || ""; },
      trial_balance: (s, src) => screen(s, src, "trial_balance", ctx),
      close_bs: (s, src) => closing(s, src, "bs"),
      close_surplus: (s, src) => closing(s, src, "surplus"),
      loans: (s, src) => screen(s, src, "loans", ctx),
      fixed_assets: (s, src) => screen(s, src, "fixed_assets", ctx),
      opening: (s, src) => screen(s, src, "opening", ctx),
      card: (s, src) => card(s, src),
      journal_prev: (s, src) => journalPrev(s, src, asked),
      plan: (s, src) => plan(s, src, zeroOk("plan")),
      payroll: (s, src) => hr(s, src, "payroll"),
      staff: (s, src) => hr(s, src, "staff"),
      biz_income: (s, src) => hr(s, src, "biz_income"),
      other_income: (s, src) => hr(s, src, "other_income"),
      wht_filings: (s, src) => hr(s, src, "wht_filings"),
      intranet_projects: (s) => intranetList(s, "project", yrs.now, "intranet_projects", yrs.now, zeroOk("intranet_projects")),
      intranet_projects_next: (s) => intranetList(s, "project", yrs.next, "intranet_projects_next", yrs.next, zeroOk("intranet_projects_next")),
      intranet_projects_prev: (s) => intranetList(s, "project", yrs.prev, "intranet_projects_prev", yrs.now - 1, zeroOk("intranet_projects_prev")),
      intranet_payments: (s) => intranetList(s, "payment", yrs.now, "intranet_payments", yrs.now, zeroOk("intranet_payments")),
      intranet_payments_next: (s) => intranetList(s, "payment", yrs.next, "intranet_payments_next", yrs.next, zeroOk("intranet_payments_next")),
      intranet_payments_prev: (s) => intranetList(s, "payment", yrs.prev, "intranet_payments_prev", yrs.now - 1, zeroOk("intranet_payments_prev")),
      intranet_payment_details: (s) => paymentDetails(s),
    };
    // 단계 순서는 auto-lib STEPS(시험함): 분개장 바로 뒤에 시산표.
    const jobs = pickSteps(only).map((d) => [step(d.label, d.id), work[d.id], d.wehago]);
    // 모으는 동안 크롬이 확장 배경을 재우지 않도록 20초마다 깨운다.
    const beat = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    try {
    let src = null, why = "위하고에 로그인한 뒤 회계 화면을 한 번 열어 두세요";
    try { src = await smartaTab(); } catch (e) { why = String(e.message || e); }
    if (src) {
      // 위하고 회사 확인(0.11.3): 처음 모으는 회사를 기억하고, 다른 회사가 열려 있으면 위하고 단계는 받지 않는다(예전 자료 그대로).
      const c = companyCheck((await chrome.storage.local.get(COMPANY_KEY))[COMPANY_KEY] || "", cnoOf(src.url));
      if (!c.ok) { why = c.error; src = null; }
      else if (c.remember) await chrome.storage.local.set({ [COMPANY_KEY]: c.remember });
    }
    const silent = { true: 0, false: 0 };   // 사이트(위하고·인트라넷)마다 답 없이 이어 실패한 단계 수
    const done = async (s) => { last = withLast(last, s, new Date().toISOString()); await keepLog(); };
    for (const [s, job, needsWehago] of jobs) {
      if (stopped()) { s.state = "멈춤"; s.note = "멈춰서 안 받음 · 예전 자료 그대로"; continue; }
      if (needsWehago && !src) { s.state = "못 함"; s.note = why; await done(s); continue; }
      if (silent[needsWehago] >= GIVE_UP) {
        const site = needsWehago ? "위하고가" : "인트라넷이";
        s.state = "못 함"; s.note = `${site} ${GIVE_UP === 3 ? "세" : GIVE_UP} 번 이어서 답하지 않아 열지 않았습니다. 로그인한 뒤 다시 받아 주세요 · 예전 자료는 그대로 둠`;
        await done(s); continue;
      }
      s.state = "받는 중";
      await keepLog();
      pending = [];
      let err = null;
      try { await job(s, src); } catch (e) { err = e; }
      const writes = pending;
      pending = null;
      if (stopped()) { s.state = "멈춤"; s.note = "받던 중 멈춤 · 예전 자료 그대로"; continue; }
      try { for (const w of writes) await save(w); } catch (e) { err ??= e; }
      if (err) { s.state = "못 함"; s.note = String(err.message || err) + " · 예전 자료는 그대로 둠"; }
      else s.state = s.partial ? "일부 못 함" : "끝";   // 일부만 못 받음: 받은 것은 새 자료, 못 받은 것은 예전 자료 그대로(제안서 2차 5-2 5번)
      if (!untouched.has(s)) silent[needsWehago] = err && noAnswer(err.message || err) ? silent[needsWehago] + 1 : 0;
      await done(s);
    }
    } finally {
      clearInterval(beat);
      closeWork();
      collectTabs.clear();
      opened.clear();
      pending = null;
      status.running = false;
      status.finishedAt = new Date().toISOString();
      await keepLog();
      onDone(status.steps, byAuto);
    }
  }

  return {
    intercept,
    heard,
    /** 카드 화면이 한 일을 적는 즉시 받는다(0.11.13): 작업 화면이 떠나 응답이 끊겨도 진단에 남는다. */
    cardStep: (tabId, t) => { const f = stepNotes.get(tabId); if (f) f(String(t).slice(0, 1600)); },
    paymentDetails,   // 시험용(단계 하나만 돌려 봄)
    hr,               // 시험용
    closing,          // 시험용
    screen, journal, plan, card,   // 시험용
    isCollectTab: (id) => collectTabs.has(id),
    status: () => status,
    report,
    /** 자료를 지웠을 때: 메모리에 남은 지난 수집 결과도 지운다(모으는 중이면 멈춘 뒤 저장되므로 그대로). */
    forget: () => { last = {}; if (!status.running) status = { running: false, stopping: false, steps: [], finishedAt: "" }; },
    /** 수집 중단(0.11.5): 모으는 중이 아니면 false. 받던 단계가 실제로 끝나야 running 이 false 가 된다(다음 수집과 겹치지 않게). */
    stop() {
      if (!status.running) return false;
      if (status.stopping) return true;
      status.stopping = true;
      for (const id of [...opened, ...collectTabs, ...listeners.keys()]) dropTabs.add(id);
      for (const f of [...aborts]) f();
      closeWork();
      return true;
    },
    /** only: 받을 단계 이름 목록(0.11.0 항목별 받기). 없으면 전부. 고른 것이 하나도 없으면 시작하지 않는다.
     *  byAuto: 매시간 자동 수집이 시작했나(autorun.js).
     *  asked: 자료 줄의 「받기」를 직접 눌렀나(0.11.47부터 사이트가 알려 준다. 옛 사이트는 한 단계만 고른 것으로 본다). */
    start(only, asked = only?.length === 1, byAuto = false) {
      if (status.running) return false;
      if (only != null && !pickSteps(only).length) return false;
      run(only, asked, byAuto).catch((e) => { status.running = false; status.steps.push({ label: "오류", state: "못 함", note: String(e.message || e) }); });
      return true;
    },
  };
}

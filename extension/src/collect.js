// 「지금 모으기」: 확장이 위하고·인트라넷 화면을 열고 [조회]·줄 고르기·쪽 넘기기만 한다.
// 저장·입력·승인 버튼은 누르지 않는다. 한 단계가 끝까지 받아졌을 때만 그 자료를 바꿔 넣는다(중간에 멈추면 예전 자료 유지).
import { planMonths, monthsByYear, smartaScreenUrl, intranetPageUrl, pageSig } from "./auto-lib.js";

const PLAN_AHEAD = 6;          // 사용자 결정(2026-11-30): 지난달 + 이번 달부터 6개월
const MAX_PAGES = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeCollector({ replaceSources }) {
  let status = { running: false, steps: [], finishedAt: "" };
  const listeners = new Map();   // tabId -> (msg) => void : 그 탭에서 온 captured 를 단계가 받는다

  const step = (label) => {
    const s = { label, state: "기다림", note: "" };
    status.steps.push(s);
    return s;
  };

  /** 탭에서 온 captured 를 단계가 가로챘으면 true(저장소에 바로 쓰지 않음). */
  function intercept(tabId, msg) {
    const f = listeners.get(tabId);
    if (!f) return false;
    f(msg);
    return true;
  }

  function waitCaptured(tabId, test, ms) {
    return new Promise((resolve) => {
      const got = [];
      const t = setTimeout(() => { listeners.delete(tabId); resolve(null); }, ms);
      listeners.set(tabId, (m) => {
        got.push(m);
        if (test(m, got)) { clearTimeout(t); listeners.delete(tabId); resolve(got); }
      });
    });
  }

  function loaded(tabId, ms) {
    return new Promise((resolve) => {
      const t = setTimeout(done, ms);
      function done() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(); }
      function on(id, info) { if (id === tabId && info.status === "complete") done(); }
      chrome.tabs.onUpdated.addListener(on);
    });
  }

  /** 새로 연 탭의 화면 스크립트가 준비될 때까지(최대 ms) 다시 물어본다. */
  async function tell(tabId, msg, ms = 30000) {
    const t0 = Date.now();
    for (;;) {
      try { return await chrome.tabs.sendMessage(tabId, msg); }
      catch (e) {
        if (!/Receiving end does not exist|Could not establish connection/.test(String(e.message || e)) || Date.now() - t0 > ms) throw e;
        await sleep(500);
      }
    }
  }

  async function smartaTab() {
    const tabs = await chrome.tabs.query({ url: "https://smarta.wehago.com/*" });
    return tabs.find((t) => { try { return smartaScreenUrl(t.url || "", "SABK0113"); } catch { return false; } }) || null;
  }

  // 분개장: 화면을 열고 [조회]만 누른다. 화면은 끝날짜를 오늘로 잡으므로 조회 요청의 기간을 올해 1/1~12/31로 바꾼다(사용자 결정).
  async function journal(s, src) {
    const year = new Date().getFullYear();
    // 뒤쪽 탭은 크롬이 화면을 그리지 않을 수 있어 잠깐 앞에 띄우고, 끝나면 보던 탭으로 돌아간다.
    const [prev] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = await chrome.tabs.create({ url: smartaScreenUrl(src.url, "SABK0113"), active: true, windowId: prev?.windowId });
    try {
      await loaded(tab.id, 30000);
      // 확장이 [조회]를 누른 뒤 온 응답만 받는다(화면이 열릴 때 스스로 부른 조회는 버림).
      const wait = waitCaptured(tab.id, (m) => m.source === "wehago_journal" && m.auto === true, 180000);
      const r = await tell(tab.id, { type: "clickQuery", range: { start: `${year}0101`, end: `${year}1231` } }).catch(() => null);
      if (!r?.ok) { listeners.delete(tab.id); throw new Error("[조회] 버튼을 찾지 못했습니다(위하고 로그인이 풀렸을 수 있음)"); }
      const got = await wait;
      if (!got) throw new Error("3분 안에 분개장 응답이 오지 않았습니다");
      const m = got.at(-1);
      if (!m.key.includes(`start_date=${year}0101`) || !m.key.includes(`end_date=${year}1231`)) {
        throw new Error(`기간을 ${year}년 1월 1일~12월 31일로 맞추지 못했습니다(받은 기간: ${m.key})`);
      }
      await replaceSources({ wehago_journal: { [m.key]: m.rows } });
      s.note = `${m.rows.length.toLocaleString("ko-KR")}줄`;
    } finally {
      chrome.tabs.remove(tab.id).catch(() => {});
      if (prev?.id) chrome.tabs.update(prev.id, { active: true }).catch(() => {});
    }
  }

  // 자금계획: 위하고 표가 보이는 탭에서만 그려져 잠깐 앞에 띄운다. 기수가 해마다 달라 해마다 화면을 따로 연다.
  // 달마다 계획월 고르기 → [조회] → 자금항목 줄마다 상세. 모든 달을 받았을 때만 바꿔 넣는다.
  async function plan(s, src) {
    const months = planMonths(new Date(), PLAN_AHEAD);
    const [prev] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const buf = [];
    try {
      for (const [year, yms] of monthsByYear(months)) {
        const url = smartaScreenUrl(src.url, "SAFM0102", year);
        if (!url) throw new Error("열린 위하고 회계 화면 주소에서 기수·연도를 찾지 못했습니다");
        const tab = await chrome.tabs.create({ url, active: true, windowId: prev?.windowId });
        listeners.set(tab.id, (m) => buf.push(m));
        try {
          await loaded(tab.id, 30000);
          for (const ym of yms) {
            s.note = `${ym.slice(0, 4)}년 ${+ym.slice(4)}월 받는 중`;
            const r = await tell(tab.id, { type: "collectMonth", ym }).catch((e) => ({ ok: false, error: String(e.message || e) }));
            if (!r?.ok) throw new Error(`${ym.slice(0, 4)}년 ${+ym.slice(4)}월: ${r?.error || "화면과 연결하지 못함"}`);
            await sleep(300);
          }
        } finally {
          listeners.delete(tab.id);
          chrome.tabs.remove(tab.id).catch(() => {});
        }
      }
      const by = { wehago_plan: {}, wehago_plan_detail: {} };
      for (const m of buf) if (by[m.source]) by[m.source][m.key] = m.rows;
      await replaceSources(by);
      const n = Object.values(by.wehago_plan_detail).reduce((a, r) => a + r.length, 0);
      s.note = `${months.length}개월 · 상세 ${n.toLocaleString("ko-KR")}줄`;
    } finally {
      if (prev?.id) chrome.tabs.update(prev.id, { active: true }).catch(() => {});
    }
  }

  // 인트라넷 목록: 1쪽부터 차례로 열어 표만 읽는다. 빈 쪽이나 앞 쪽과 같은 쪽이 나오면 끝.
  async function intranet(s, kind, source) {
    const tab = await chrome.tabs.create({ url: "about:blank", active: false });
    const parts = {};
    const seen = new Set();
    let rows = 0, ended = false;
    try {
      for (let n = 1; n <= MAX_PAGES && !ended; n++) {
        const wait = waitCaptured(tab.id, (m) => m.source === source, 30000);
        await chrome.tabs.update(tab.id, { url: intranetPageUrl(kind, n) });
        const got = await wait;
        if (!got) {
          if (n === 1) throw new Error("목록을 읽지 못했습니다(인트라넷 로그인이 필요할 수 있음)");
          throw new Error(`${n}쪽을 읽지 못했습니다`);
        }
        const m = got.at(-1);
        const sig = pageSig(m.rows);
        if (!sig || seen.has(sig)) {
          // 2쪽이 1쪽과 같으면 쪽 넘기기가 안 먹은 것: 1쪽만 남기면 자료가 줄어드니 멈춘다.
          if (sig && n === 2) throw new Error("2쪽이 1쪽과 같습니다(쪽 넘기기가 안 됨)");
          ended = true;
          break;
        }
        seen.add(sig);
        parts[m.key] = m.rows;
        rows += m.rows.length;
        s.note = `${n}쪽 · ${rows.toLocaleString("ko-KR")}줄`;
      }
      if (!ended) throw new Error(`${MAX_PAGES}쪽을 넘겨도 끝이 나오지 않았습니다`);
      await replaceSources({ [source]: parts });
    } finally {
      chrome.tabs.remove(tab.id).catch(() => {});
    }
  }

  async function run() {
    status = { running: true, steps: [], finishedAt: "" };
    const jobs = [
      [step("위하고 분개장"), (s, src) => journal(s, src), true],
      [step("위하고 자금계획"), (s, src) => plan(s, src), true],
      [step("인트라넷 프로젝트 목록"), (s) => intranet(s, "project", "intranet_projects"), false],
      [step("인트라넷 지급 요청"), (s) => intranet(s, "payment", "intranet_payments"), false],
    ];
    // 모으는 동안 크롬이 확장 배경을 재우지 않도록 20초마다 깨운다.
    const beat = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    try {
    const src = await smartaTab().catch(() => null);
    for (const [s, job, needsWehago] of jobs) {
      if (needsWehago && !src) { s.state = "못 함"; s.note = "위하고에 로그인한 뒤 회계 화면을 한 번 열어 두세요"; continue; }
      s.state = "받는 중";
      try { await job(s, src); s.state = "끝"; }
      catch (e) { s.state = "못 함"; s.note = String(e.message || e) + " · 예전 자료는 그대로 둠"; }
    }
    } finally {
      clearInterval(beat);
      status.running = false;
      status.finishedAt = new Date().toISOString();
    }
  }

  return {
    intercept,
    status: () => status,
    start() {
      if (status.running) return false;
      run().catch((e) => { status.running = false; status.steps.push({ label: "오류", state: "못 함", note: String(e.message || e) }); });
      return true;
    },
  };
}

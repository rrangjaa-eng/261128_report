// 위하고 화면 안에서, 화면이 받은 [조회] 응답만 엿본다. 요청을 새로 보내지 않는다.
// 단 하나의 예외: 「지금 모으기」가 분개장 [조회]를 누를 때만, 그 조회 요청의 기간(start_date·end_date)을
// 올해 1/1~12/31로 바꾼다(사용자 결정 2026-11-30, 화면이 끝날짜를 오늘로 잡기 때문). 읽기 전용 조회이며 3분 뒤 저절로 풀린다.
import { wehagoSourceOf, bodyText, setRange, setCardTrade } from "./lib.js";
import { installKeepVisible } from "./keep-visible.js";

(() => {
  if (window.__report261128Watch) return;
  window.__report261128Watch = true;
  let range = null;   // { start, end, until }
  // 「지금 모으기」 작업 탭이면(확장 쪽 스크립트가 알려 줌) 가려진 창에서도 화면을 그리게 한다.
  document.addEventListener("r261128-keepvisible", () => installKeepVisible(window, document), { once: true });
  document.addEventListener("r261128-range", (e) => {
    let m;
    try { m = JSON.parse(e.detail); } catch { return; }
    if (!m || !/^\d{8}$/.test(m.start) || !/^\d{8}$/.test(m.end)) return;
    range = { start: m.start, end: m.end, until: Date.now() + 180000 };
  });
  // 신용카드(0.11.12, 사용자 2026-12-09 카드 결정): 「지금 모으기」가 [조회]를 누를 때만 카드 조회 주소의 자료 조건 숫자(카드사 15·엑셀 206)를 바꾼다.
  // 작업 창이 숨으면 위하고가 조건 목록을 열지 않아(2026-12-09 진단) 목록을 고르는 대신 쓴다. 읽기 전용 조회이며 2분 뒤 저절로 풀린다.
  let trade = null;   // { code, until }
  document.addEventListener("r261128-cardtrade", (e) => {
    let m;
    try { m = JSON.parse(e.detail); } catch { return; }
    trade = m && /^\d{1,4}$/.test(String(m.code)) ? { code: String(m.code), until: Date.now() + 120000 } : null;
  });
  const fixCard = (u) => (trade && Date.now() < trade.until && wehagoSourceOf(u) === "wehago_card" ? setCardTrade(u, trade.code) : u);
  const isJournal = (u) => wehagoSourceOf(u) === "wehago_journal";
  const fix = (t) => (range && Date.now() < range.until ? setRange(t, range.start, range.end) : t);
  const fixBody = (b) => (typeof b === "string" ? fix(b) : b instanceof URLSearchParams ? new URLSearchParams(fix(b.toString())) : b);

  const pass = (url, body, text) => {
    if (wehagoSourceOf(url)) window.postMessage({ __r261128: 1, url: String(url), body, text }, location.origin);
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) {
    if (isJournal(u)) { u = fix(String(u)); arguments[1] = u; }
    else if (u != null && fixCard(String(u)) !== String(u)) { u = fixCard(String(u)); arguments[1] = u; }
    this.__r261128Url = u;
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (isJournal(this.__r261128Url)) { body = fixBody(body); arguments[0] = body; }
    if (wehagoSourceOf(this.__r261128Url)) {
      const b = bodyText(body);
      this.addEventListener("load", () => {
        if (this.status === 200 && (this.responseType === "" || this.responseType === "text")) pass(this.__r261128Url, b, this.responseText);
      });
    }
    return send.apply(this, arguments);
  };
  const f = window.fetch;
  window.fetch = function (input, init) {
    let url = "", reqBody = Promise.resolve("");
    try {
      url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (isJournal(url) && typeof input !== "object") { input = fix(url); url = input; arguments[0] = input; }
      if (typeof input !== "object" && fixCard(url) !== url) { input = fixCard(url); url = input; arguments[0] = input; }
      if (isJournal(url) && init && init.body != null) { init = { ...init, body: fixBody(init.body) }; arguments[1] = init; }
      if (wehagoSourceOf(url)) {
        reqBody = init && init.body != null ? Promise.resolve(bodyText(init.body))
          : input instanceof Request ? input.clone().text().catch(() => "") : reqBody;
      }
    } catch { /* 무시 */ }
    const p = f.apply(this, arguments);
    if (wehagoSourceOf(url)) {
      // 화면에는 응답을 바로 넘기고, 사본은 따로 읽는다(화면을 늦추지 않음).
      p.then((res) => { if (res.ok) Promise.all([reqBody, res.clone().text()]).then(([b, t]) => pass(url, b, t)).catch(() => {}); }).catch(() => {});
    }
    return p;
  };
})();

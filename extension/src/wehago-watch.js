// 위하고 화면 안에서, 화면이 받은 [조회] 응답만 엿본다. 이 스크립트는 요청을 새로 보내거나 바꾸지 않는다.
import { wehagoSourceOf, bodyText } from "./lib.js";

(() => {
  if (window.__report261128Watch) return;
  window.__report261128Watch = true;
  const pass = (url, body, text) => {
    if (wehagoSourceOf(url)) window.postMessage({ __r261128: 1, url: String(url), body, text }, location.origin);
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__r261128Url = u; return open.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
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

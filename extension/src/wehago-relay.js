// 엿본 응답을 개인정보를 뺀 줄 목록으로 바꿔 확장 배경에 넘긴다.
// 자료 종류는 메시지가 말하는 값이 아니라 응답 주소로 다시 정한다(다른 스크립트가 인트라넷 자료인 척 못 하게).
import { wehagoSourceOf, wehagoRows, wehagoKey } from "./lib.js";

window.addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== window || !m || m.__r261128 !== 1 || typeof m.url !== "string" || typeof m.text !== "string") return;
  const source = wehagoSourceOf(m.url);
  if (!source) return;
  const rows = wehagoRows(m.text);
  if (!rows) return;
  chrome.runtime.sendMessage({ type: "captured", source, key: wehagoKey(m.url, typeof m.body === "string" ? m.body : ""), rows });
});

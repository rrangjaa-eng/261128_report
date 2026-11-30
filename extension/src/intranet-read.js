// 인트라넷 목록 쪽을 본인이 열었을 때, 그 쪽에 보이는 표만 읽는다. 링크를 누르거나 요청을 보내지 않는다.
import { intranetSourceOf, intranetKey, tableRows } from "./lib.js";

(() => {
  const source = intranetSourceOf(location.pathname);
  if (!source) return;
  const text = (el) => (el.innerText || el.textContent || "");
  // 칸이 가장 많은 표를 목록으로 본다.
  const tables = [...document.querySelectorAll("table")];
  const table = tables.sort((a, b) => (b.rows[0]?.cells.length || 0) - (a.rows[0]?.cells.length || 0))[0];
  if (!table || table.rows.length < 2) return;
  const header = [...table.rows[0].cells].map(text);
  const body = [...table.rows].slice(1).map((tr) => [...tr.cells].map(text));
  const rows = tableRows(header, body);
  chrome.runtime.sendMessage({ type: "captured", source, key: intranetKey(location.pathname, location.search), rows });
})();

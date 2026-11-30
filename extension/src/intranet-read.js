// 인트라넷 목록 쪽이 열리면(본인이 열었거나 「지금 모으기」가 열었거나) 그 쪽에 보이는 표만 읽는다. 누르거나 보내지 않는다.
import { intranetSourceOf, intranetKey, tableRows } from "./lib.js";

(() => {
  const source = intranetSourceOf(location.pathname);
  if (!source) return;
  const text = (el) => (el.innerText || el.textContent || "");
  // 칸이 가장 많은 표를 목록으로 본다.
  const tables = [...document.querySelectorAll("table")];
  const table = tables.sort((a, b) => (b.rows[0]?.cells.length || 0) - (a.rows[0]?.cells.length || 0))[0];
  // 표가 없어도 빈 줄로 알린다(지금 모으기가 "끝쪽"을 알아보게). 빈 줄은 저장하지 않는다.
  const rows = table && table.rows.length >= 2
    ? tableRows([...table.rows[0].cells].map(text), [...table.rows].slice(1).map((tr) => [...tr.cells].map(text)))
    : [];
  chrome.runtime.sendMessage({ type: "captured", source, key: intranetKey(location.pathname, location.search), rows });
})();

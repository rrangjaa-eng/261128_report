// 인트라넷 목록 쪽이 열리면(본인이 열었거나 「지금 모으기」가 열었거나) 그 쪽에 보이는 표만 읽는다. 누르거나 보내지 않는다.
import { intranetSourceOf, intranetKey, tableRows, rowIds } from "./lib.js";

(() => {
  const source = intranetSourceOf(location.pathname);
  if (!source) return;
  const text = (el) => (el.innerText || el.textContent || "");
  // 칸이 가장 많은 표를 목록으로 본다.
  const tables = [...document.querySelectorAll("table")];
  const table = tables.sort((a, b) => (b.rows[0]?.cells.length || 0) - (a.rows[0]?.cells.length || 0))[0];
  // 표가 없어도 빈 줄로 알린다(지금 모으기가 "끝쪽"을 알아보게). 빈 줄은 저장하지 않는다.
  // 줄마다 링크(href)·onclick 글자도 읽어 고유번호(pro_num·quo_num)를 붙인다. 표 글자에 안 보이는 키라 버리면 안 된다.
  const kind = source === "intranet_projects" ? "project" : "payment";
  const refsOf = (tr) => [...tr.querySelectorAll("a[href], [onclick]")].flatMap((el) => [el.getAttribute("href"), el.getAttribute("onclick")]).filter(Boolean);
  const body = table && table.rows.length >= 2 ? [...table.rows].slice(1) : [];
  const rows = body.length
    ? tableRows([...table.rows[0].cells].map(text), body.map((tr) => [...tr.cells].map(text)), body.map((tr) => rowIds(kind, refsOf(tr))))
    : [];
  chrome.runtime.sendMessage({ type: "captured", source, key: intranetKey(location.pathname, location.search), rows });
})();

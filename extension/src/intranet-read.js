// 인트라넷 목록·지급 요청서 보기 쪽이 열리면(본인이 열었거나 「지금 모으기」가 열었거나) 보이는 값만 읽는다. 누르거나 보내지 않는다.
import { listNo } from "./auto-lib.js";
import { intranetSourceOf, intranetKey, tableRows, rowIds, previewQuery, previewRow } from "./lib.js";

(() => {
  const source = intranetSourceOf(location.pathname);
  if (!source) return;
  const text = (el) => (el.innerText || el.textContent || "");

  if (source === "intranet_payment_details") {
    // 지급 요청서 보기(cmd=check)만. 입력칸 값·표 칸 글자·품목 표를 읽는다. 계좌는 은행과 끝 4자리만 남긴다.
    const query = previewQuery(location.pathname + location.search);
    if (!query) return;
    const inputs = {};
    for (const el of document.querySelectorAll("input[name], textarea[name]")) if (!(el.name in inputs)) inputs[el.name] = el.value ?? "";
    const cells = [...document.querySelectorAll("td")].map((td) => text(td).replace(/\s+/g, " ").trim());
    // 품목 표: 첫 줄 첫 칸이 '품목'인 가장 안쪽 표.
    const it = [...document.querySelectorAll("table")].filter((t) => t.rows.length && /^품목$/.test(text(t.rows[0].cells[0] || {}).trim()) && !t.querySelector("table"))[0];
    const items = it ? tableRows([...it.rows[0].cells].map(text), [...it.rows].slice(1).map((tr) => [...tr.cells].map(text))) : [];
    chrome.runtime.sendMessage({ type: "captured", source, key: query, rows: [previewRow({ query, inputs, cells, items })] });
    return;
  }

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
  // 맨 위 합계 줄(번호 칸에 금액, pro_num 없음)은 줄이 아니다. 번호 칸이 있는 목록에서 번호가 정수가 아닌 줄은 버린다.
  const listRows = rows.some((r) => listNo(r) !== null) ? rows.filter((r) => listNo(r) !== null) : rows;
  chrome.runtime.sendMessage({ type: "captured", source, key: intranetKey(location.pathname, location.search), rows: listRows });
})();

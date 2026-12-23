// 인트라넷 목록·지급 요청서 보기 쪽이 열리면(본인이 열었거나 「지금 모으기」가 열었거나) 보이는 값만 읽는다.
// 누르는 것은 「지금 모으기」가 내년 목록을 받을 때의 연도 조회·쪽 넘기기뿐이다(0.9.2). 자료를 바꾸는 것은 누르지 않는다.
import { dropTotalRows } from "../../web/src/calc/listgaps.ts";
import { intranetSourceOf, intranetKey, tableRows, rowIds, previewQuery, previewRow, listTableIndex } from "./lib.js";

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

  // 표가 없어도 빈 줄로 알린다(지금 모으기가 "끝쪽"을 알아보게). 빈 줄은 저장하지 않는다.
  // 줄마다 링크(href)·onclick 글자도 읽어 고유번호(pro_num·quo_num)를 붙인다. 표 글자에 안 보이는 키라 버리면 안 된다.
  const kind = source === "intranet_projects" ? "project" : "payment";
  const refsOf = (tr) => [...tr.querySelectorAll("a[href], [onclick]")].flatMap((el) => [el.getAttribute("href"), el.getAttribute("onclick")]).filter(Boolean);
  // 목록 표 = 줄마다 고유번호(pro_num)가 붙는 줄이 가장 많은 표(묶음 6: 예전에는 칸이 가장 많은 표 — 넓은 표가 하나 더 생기면 다른 표를 읽었다).
  const tables = [...document.querySelectorAll("table")];
  const table = tables[listTableIndex(tables.map((t) => ({ cols: t.rows[0]?.cells.length || 0, idRows: [...t.rows].slice(1).filter((tr) => rowIds(kind, refsOf(tr)).pro_num).length })))];
  const body = table && table.rows.length >= 2 ? [...table.rows].slice(1) : [];
  const rows = body.length
    ? tableRows([...table.rows[0].cells].map(text), body.map((tr) => [...tr.cells].map(text)), body.map((tr) => rowIds(kind, refsOf(tr))))
    : [];
  // 맨 위 합계 줄(번호 칸에 금액, pro_num 없음)은 줄이 아니다. 번호 칸이 있는 목록에서 번호가 정수가 아닌 줄은 버린다.
  const listRows = dropTotalRows(rows);
  // 0.9.2: 연도 고르는 칸과 쪽 넘기는 링크도 알린다(값만. 지금 모으기가 내년 목록을 받을 때 쓴다).
  const selects = () => [...document.querySelectorAll("select")];
  // 쪽 링크: 주소에 page 가 있거나 글자가 숫자뿐인 링크. 목록 줄 안의 링크(번호 칸 등)는 쪽 링크가 아니다.
  const pagers = () => [...document.querySelectorAll("a")].filter((a) => !body.some((tr) => tr.contains(a)) && (/page=\d+/.test(a.getAttribute("href") || "") || /^\d{1,3}$/.test(text(a).trim())));
  // 0.9.3: 화면 짜임(양식·단추의 이름과 글자만. 값·자료는 아님)도 알린다. 내년 목록을 못 받을 때 까닭을 찾는 데 쓴다.
  const shape = () => ({
    forms: [...document.forms].slice(0, 8).map((f) => ({ method: (f.getAttribute("method") || "get").toLowerCase(), action: (f.getAttribute("action") || "").split("?")[0].slice(0, 60),
      fields: [...f.elements].slice(0, 30).map((el) => `${el.tagName.toLowerCase()}${el.type ? ":" + el.type : ""}${el.name ? "=" + el.name : ""}`) })),
    buttons: [...document.querySelectorAll("button, input[type=button], input[type=submit], input[type=image], a[onclick], img[onclick]")].filter((el) => !body.some((tr) => tr.contains(el))).slice(0, 40)
      .map((el) => `${el.tagName.toLowerCase()}:${(el.value || el.getAttribute("alt") || text(el)).replace(/\s+/g, " ").trim().slice(0, 12)}`),
  });
  const send = (again) => {
    const t = [...document.querySelectorAll("table")].sort((x, y) => (y.rows[0]?.cells.length || 0) - (x.rows[0]?.cells.length || 0))[0];
    const b2 = again && t && t.rows.length >= 2 ? [...t.rows].slice(1) : body;
    let out = listRows;
    if (again) {   // 화면이 새로 열리지 않고 표만 바뀐 경우: 지금 표를 다시 읽는다
      const r2 = b2.length ? tableRows([...t.rows[0].cells].map(text), b2.map((tr) => [...tr.cells].map(text)), b2.map((tr) => rowIds(kind, refsOf(tr)))) : [];
      out = dropTotalRows(r2);
    }
    // listed: 목록 표(머리글 칸 3개 이상)를 찾았나. 못 찾은 빈 쪽은 「빈 목록」이 아니라 읽기 실패다(코덱스 검토 확장 H06).
    const lt = again ? t : table;
    const listed = !!lt && (lt.rows[0]?.cells.length || 0) >= 3;
    chrome.runtime.sendMessage({ type: "captured", source, key: intranetKey(location.pathname, location.search), rows: out, again: !!again, listed,
      selects: selects().map((s) => ({ name: s.name || "", value: s.value, form: !!s.form, onchange: !!s.getAttribute("onchange"), options: [...s.options].slice(0, 40).map((o) => ({ value: o.value, text: text(o).trim().slice(0, 12) })) })),
      pager: pagers().map((a) => ({ href: a.getAttribute("href") || "", text: text(a).trim() })), shape: shape() });
  };
  send(false);
  // 조회·검색 단추: 그 칸이 든 양식(없으면 화면)에서 찾는다.
  const searchButton = (s) => [...(s.form || document).querySelectorAll("button, input[type=button], input[type=submit], input[type=image], a, img[onclick]")]
    .find((el) => /^(조회|검색|찾기|search)$/i.test((el.value || el.getAttribute("alt") || text(el)).replace(/\s+/g, "").trim()));
  const runSearch = (s, go) => { if (go) go.click(); else if (s.form) HTMLFormElement.prototype.submit.call(s.form); };
  // 지금 모으기가 시킬 때만: 연도 칸을 바꿔 조회(사람이 고르는 것과 같은 동작), 그 해로 다음 쪽 조회. 그 밖에는 누르지 않는다.
  chrome.runtime.onMessage.addListener((msg, _from, reply) => {
    if (msg?.type === "pickYear") {
      const s = selects()[msg.index];
      if (!s || ![...s.options].some((o) => o.value === msg.value)) { reply({ ok: false, why: "연도 칸이 화면에 없음" }); return; }
      s.value = msg.value;
      s.dispatchEvent(new Event("change", { bubbles: true }));
      // 바꾸기만 해도 조회되는 화면이면 곧 넘어간다. 아니면 조회·검색 단추를 누르고, 단추가 없으면 그 칸이 든 양식을 보낸다.
      const go = searchButton(s);
      setTimeout(() => { try { runSearch(s, go); } catch { /* 이미 넘어감 */ } }, 1200);
      // 화면이 새로 열리지 않고 표만 바뀌는 방식이면 여기까지 살아 있다: 지금 표를 다시 읽어 알린다.
      setTimeout(() => send(true), 6000);
      reply({ ok: true, form: !!s.form, button: go ? (go.value || text(go)).trim().slice(0, 12) : "" });
    } else if (msg?.type === "goPage") {
      // 쪽 링크를 그냥 누르면 인트라넷이 주소의 gyear 를 무시하고 기본 해(올해)를 보인다(2026-12-23 수집 기록, 0.11.34).
      // 연도는 검색 양식(post)으로만 듣고 쪽은 주소에서 읽으므로, 같은 양식을 그 쪽 링크 주소로 보낸다.
      const a = pagers()[msg.index], s = selects()[msg.year?.index];
      if (!a) { reply({ ok: false, why: "쪽 링크가 화면에 없음" }); return; }
      if (!s?.form || ![...s.options].some((o) => o.value === msg.year.value)) { reply({ ok: false, why: "연도 칸이 든 검색 양식이 화면에 없음" }); return; }
      s.value = msg.year.value;
      s.form.setAttribute("action", a.getAttribute("href"));
      reply({ ok: true });
      runSearch(s, searchButton(s));
      setTimeout(() => send(true), 6000);
    }
  });
})();

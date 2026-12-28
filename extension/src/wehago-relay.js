// 엿본 응답을 개인정보를 뺀 줄 목록으로 바꿔 확장 배경에 넘긴다.
// 자료 종류는 메시지가 말하는 값이 아니라 응답 주소로 다시 정한다(다른 스크립트가 인트라넷 자료인 척 못 하게).
// 「지금 모으기」 때는 배경의 부탁으로 [조회]·달 고르기·자금항목 줄 고르기·'불러오시겠습니까' 읽기 확인만 한다(저장·입력은 하지 않음).
import { wehagoSourceOf, wehagoRows, wehagoTotal, captureKey, condNote, reqShape, reqCounts, reqListCount, AUTO_ONLY_SOURCES, HR_SOURCES } from "./lib.js";
import { monthLabel, isQueryLabel, CARD_SCREEN, hasCompanyList, onlyEmptyCompanyList, cardCapturesNote, pickFailNote, cardStatusProblem, isStatusAllItem, isStatusOption, statusPickFailNote, HR_SCREENS, WEHAGO_SCREENS, CLOSE_SCREENS, openingAccounts, openingAccountOf, requestCno } from "./auto-lib.js";
import { cnt } from "../../web/src/calc/money.ts";
import { planMonthOf } from "../../server/planrow.mjs";

// 「지금 모으기」 동안만 받은 것을 잠깐 들고 있는다(평소에는 쌓지 않음).
let recent = [];
let auto = false;   // 확장이 [조회]를 누른 뒤에 온 응답인지
let cardSent = 0;   // 이번 카드 조회에서 배경으로 보낸 카드 목록 응답 수(엑셀 항목을 고르기 전·후를 나누는 데 씀)
// 거래처별초기이월(0.9.7): "detail" 동안 온 sabm0109 응답은 계정별 거래처 값(wehago_opening_trade)으로 보고 어느 계정 것인지 붙인다.
let openingPhase = "";
let openingAccts = [];
// 보낸 응답 번호(묶음 6, 2026-12-17): 응답마다 붙이고 답(reply)에 「몇 번까지 보냈나」(sent)를 싣는다. 배경은 그만큼 받을 때까지 기다린다(시간 짐작 대신).
let seq = 0;
const page = Math.random().toString(36).slice(2, 10);   // 이 화면 표(다시 읽히면 번호가 1부터라 배경이 화면마다 센다)

// 화면이 열리는 순간 스스로 보낸 응답은 「지금 모으기」의 부탁보다 먼저 올 수 있다(사원등록, 2026-12-28 거래처별초기이월: [조회]가 없고 목록은 이미 지나가 버려졌다).
// 화면 하나씩 받는 자료만 이 화면에 들고 있다가(조각마다 마지막 것), 누를 [조회]가 없을 때 넘긴다. 분개장·자금계획·카드와 조건·탭을 골라야 하는 인사 화면은 눌러서 받은 것만 쓰므로 들고 있지 않는다.
const HOLD = [...Object.values(WEHAGO_SCREENS), ...Object.values(CLOSE_SCREENS), ...Object.values(HR_SCREENS)].filter((d) => !d.fill && !d.tab).map((d) => d.source);
const EARLY_WAIT = 10000;   // 먼저 온 것이 있어도 이만큼은 [조회]를 찾는다(있으면 눌러서 새로 받는다)
const early = new Map();
// 이것이 와야 그 화면 자료를 받은 것으로 본다: 초기이월은 계정 목록(bsflist_01)이 꼭 있어야 하고, 딸린 목록만으로는 [조회] 찾기를 멈추지 않는다.
const isMain = (c, source) => c.source === source && (source !== "wehago_opening" || c.key.split("&")[0] === "bsflist_01");
const hasEarly = (source) => [...early.values()].some((c) => isMain(c, source));
const dropEarly = (source) => { for (const [k, c] of early) if (c.source === source) early.delete(k); };
/** 먼저 온 그 자료를 넘긴다(auto 를 켜고 recent 를 비운 다음에 부른다). 그 뒤 새로 온 조각은 새것을 둔다. */
function takeEarly(source, ok = () => true) {
  for (const c of early.values()) if (c.source === source && ok(c) && !recent.some((n) => n.source === source && n.key === c.key)) handOver({ ...c, auto: true }, {});
  dropEarly(source);
}
// 진단용: 이 화면에서 온 응답의 주소 끝과 오류 번호(값은 남기지 않음)
let heard = [];
function hear(m) {
  const at = String(m.url).split(/[?#]/)[0].replace(/\/+$/, "").split("/smarta/").pop().split("/").slice(0, 2).join("/");
  const t = at + (m.status ? `(오류 ${+m.status})` : "");
  if (!heard.includes(t) && heard.length < 12) heard.push(t);
}
window.addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== window || !m || m.__r261128 !== 1 || typeof m.url !== "string" || typeof m.text !== "string") return;
  let source = wehagoSourceOf(m.url);
  if (!source) return;
  hear(m);
  // 계정별 거래처 값은 계정 줄을 누르기 전에도 온다(화면이 첫 줄을 스스로 골라 둠). 골라진 줄은 다시 눌러도 오지 않으므로 들고 있는다(0.11.44).
  const wait = source === "wehago_opening_trade" && openingPhase !== "detail";
  const hold = wait || (HOLD.includes(source) && !auto);
  const only = AUTO_ONLY_SOURCES.includes(source) && !auto;
  if (only && !hold) return;   // 인사·결산(0.10.0)·신용카드(0.11.2) 화면은 「지금 모으기」가 누른 조회만 받는다
  // 계정별 거래처 값 후보는 계정을 차례로 누르는 동안만 넘긴다. 그때 온 목록 모양 응답도 계정별 값으로 본다.
  if (source === "wehago_opening" && openingPhase === "detail") source = "wehago_opening_trade";
  const rows = wehagoRows(m.text, source);
  if (!rows) return;
  const c = { type: "captured", source, key: captureKey(source, m.url, typeof m.body === "string" ? m.body : ""), rows, total: wehagoTotal(m.text), auto, cno: requestCno(m.url, m.body, location.href) };   // cno: 이 응답의 위하고 회사 번호(배경이 다른 회사 자료를 버림, 저장하지 않음)
  // 계정 목록이 새로 오면 그 전에 온 거래처 값은 옛 목록 것이다([조회]·「불러오기」 확인·늦게 도착한 답 모두 여기서 버린다).
  if (openingPhase !== "detail" && isMain(c, "wehago_opening")) dropEarly("wehago_opening_trade");
  if (hold) early.set(`${source}|${c.key}`, c);
  if (only || wait) return;
  handOver(c, m);
});
function handOver(c, m) {
  const { source, rows } = c;
  if (source === "wehago_opening_trade") c.acct = openingAccountOf(c.key, rows, openingAccts);
  if (auto) recent.push(c);
  // 사업·기타소득 등 인사 화면(묶음 6): 요청의 값 이름과 목록 개수만 남긴다(소득자를 몇 명 골라 조회했는지 보려고, 값은 남기지 않음).
  if (auto && HR_SOURCES.includes(source)) {
    const b = typeof m.body === "string" ? m.body : "";
    c.shape = [reqShape(m.url, b), reqCounts(m.url, b)].filter(Boolean).join(" | ").slice(0, 800);
    const ek = Object.values(HR_SCREENS).find((d) => d.source === source)?.earnerKey;
    if (ek) c.earners = reqListCount(m.url, b, ek);   // 묶음 6-2: 고른 소득자 수(0이면 받는 쪽이 그해를 받지 않음)
  }
  if (source === "wehago_card") {   // cond: 조회 조건(진단용), shape: 요청 경로와 값 이름(0.11.12 진단용 — 「구분」 값이 요청 어디에 있는지 확인)
    cardSent += 1;
    c.cond = condNote(m.url, typeof m.body === "string" ? m.body : "");
    c.shape = reqShape(m.url, typeof m.body === "string" ? m.body : "");
  }
  c.seq = ++seq;
  c.page = page;
  chrome.runtime.sendMessage(c);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 「지금 모으기」가 연 작업 탭이면, 창이 가려지거나 내려가 있어도 위하고가 표를 그리도록 화면 스크립트에 알린다.
chrome.runtime.sendMessage({ type: "isCollectTab" }).then((r) => {
  if (r?.yes) document.dispatchEvent(new CustomEvent("r261128-keepvisible"));
}).catch(() => {});
// 기다리는 시간은 실제 시간으로 센다(0.11.12): 창이 숨으면 크롬이 타이머를 1초 넘게 늦춰, 횟수로 세면 30초가 몇 분이 됐다(2026-12-09 진단).
async function waitFor(fn, ms, step = 150) {
  for (const t0 = Date.now(); ; ) { const v = fn(); if (v) return v; if (Date.now() - t0 >= ms) return null; await sleep(step); }
}
const visible = (el) => el.getBoundingClientRect().width > 0;
const textInputs = (box) => [...box.querySelectorAll("input")].filter((x) => ["text", "search", ""].includes((x.getAttribute("type") || "").toLowerCase()) && visible(x));
/** 받은 응답 수(count)가 quiet ms 동안 그대로일 때까지 더 받는다(최대 max ms). 응답이 끝났다는 신호가 없어 「조용해짐」을 끝으로 본다(묶음 6: 세 곳이 따로 세던 것을 하나로). */
async function settle(count, quiet, max) {
  for (let n = count(), q = 0, t0 = Date.now(); q < quiet && Date.now() - t0 < max; ) {
    await sleep(100);
    if (count() !== n) { n = count(); q = 0; } else q += 100;
  }
}

// 화면 본문이 뜨지 않음([조회]·조건 칸이 끝내 없고 자료도 안 옴): 배경이 이 표시(noScreen)를 보고 화면을 한 번 다시 연다.
const noScreenError = (msg) => Object.assign(new Error(msg), { noScreen: true });
const failed = (e) => ({ ok: false, clicked: false, noScreen: !!e?.noScreen, error: String(e?.message || e) });

function queryButton() {
  const el = [...document.querySelectorAll("button, a, span, div")]
    .find((x) => x.children.length === 0 && visible(x) && isQueryLabel(x.innerText || x.textContent));
  return el ? el.closest("button") || el : null;
}

// 진단용: 화면에 보이는 단추 글자 몇 개(자료 값은 담지 않음)
function buttonLabels() {
  const t = [...document.querySelectorAll("button")].filter(visible).map((b) => (b.innerText || "").trim().replace(/\s+/g, " ")).filter((x) => x && x.length <= 12);
  return [...new Set(t)].slice(0, 30).join(", ") || "없음";   // 위쪽 메뉴 단추만 12개라 본문 단추까지 보이게 30개(2026-12-28)
}

/**
 * 누르기 이벤트를 차례로 보내는 한 곳(중복 계산 묶음 12-다). 위하고 칸마다 실제로 되던 차례가 달라 그대로 둔다:
 * 표 그림(canvas)은 자리(at)를 실은 포인터+마우스, 전표상태 목록은 포인터+마우스(view), 조회 조건 칸은 마우스만(pointer:false).
 */
function press(el, { pointer = true, at = null, view = false } = {}) {
  if (!el) return;
  for (const t of pointer ? ["pointerdown", "mousedown", "pointerup", "mouseup", "click"] : ["mousedown", "mouseup", "click"]) {
    const E = t.startsWith("pointer") ? PointerEvent : MouseEvent;
    const init = { bubbles: true, cancelable: true, button: 0 };
    if (at) Object.assign(init, { clientX: at.x, clientY: at.y, buttons: t.endsWith("down") ? 1 : 0, pointerId: 1, isPrimary: true });
    if (view) init.view = window;
    el.dispatchEvent(new E(t, init));
  }
}
const clickAt = (el, x, y) => press(el, { at: { x, y } });

const param = (key, name) => new URLSearchParams(key).get(name) || "";
const inMonth = (c, ym) => planMonthOf(c.key) === ym;   // 조각 열쇠의 계획월(server/planrow.mjs 한 곳)

// 한 달: 계획월 고르기 → [조회] → 자금항목 목록 → 항목 줄마다 눌러 상세 받기
async function collectMonth(ym) {
  recent = [];
  const label = monthLabel(ym);
  // 화면이 다 그려질 때까지(달 칸 + 자금항목 표) 기다린다. 예전 확장과 같은 조건.
  await waitFor(() => document.querySelector(".WSC_LUXMonthPicker, .WSC_LUXDatePicker") && document.querySelectorAll("canvas")[1], 30000);
  const picker = document.querySelector(".WSC_LUXMonthPicker");
  if (!picker) {
    if (document.querySelector(".WSC_LUXDatePicker")) throw new Error("자금계획 화면이 '계획월' 보기로 열리지 않았습니다(날짜 보기로 열림)");
    throw noScreenError("자금계획 화면이 30초 안에 열리지 않았습니다(위하고 로그인이 풀렸을 수 있음)");
  }
  const find = () => [...document.querySelectorAll("li a, li")].find((e) => e.textContent.trim() === label);
  let item = find();
  if (!item) { (picker.querySelector("button.WSC_LUXButton") || picker.querySelector("button"))?.click(); item = await waitFor(find, 3000); }
  if (!item) throw new Error(`달 목록에 ${label}이 없습니다`);
  item.click();
  await sleep(300);
  const q = await waitFor(queryButton, 60000);
  if (!q) throw noScreenError("[조회] 버튼을 찾지 못했습니다");
  const mark = recent.length;
  q.click();
  const listed = await waitFor(() => recent.slice(mark).some((c) => c.source === "wehago_plan" && inMonth(c, ym)), 15000);
  if (!listed) throw new Error("자금항목 목록이 오지 않았습니다");
  const plans = () => recent.slice(mark).filter((c) => c.source === "wehago_plan" && inMonth(c, ym));
  await settle(() => plans().length, 500, 5000);   // 달을 고를 때 온 목록까지 다 받은 뒤 마지막 것을 쓴다
  const cats = plans().at(-1).rows;
  if (!cats.length) return;
  const canvas = document.querySelectorAll("canvas")[1];
  if (!canvas) throw new Error("자금항목 표를 찾지 못했습니다");
  const r = canvas.getBoundingClientRect();
  if (42 + 28 * cats.length > r.height) throw new Error(`자금항목이 ${cnt(cats.length)}개라 표에 다 보이지 않습니다`);
  for (let i = 0; i < cats.length; i++) {
    const before = recent.length;
    clickAt(canvas, r.x + Math.min(200, r.width - 20), r.y + 42 + 28 * i);   // 머리글 28px 아래 줄(28px)의 가운데 — 실제 위하고에서 쓰던 값
    const ok = await waitFor(() => recent.slice(before).some((c) => c.source === "wehago_plan_detail" && inMonth(c, ym) && param(c.key, "cd_fitem") === String(cats[i].cd_fitem)), 15000);
    if (!ok) throw new Error(`${cats[i].nm_fitem || i + 1 + "번째"} 상세가 오지 않았습니다` + (document.hidden ? "(받는 동안 다른 탭으로 옮기면 안 됩니다)" : ""));
  }
}

// 위하고 안내 창 중 '불러오시겠습니까'(읽기용)만 [확인]을 누른다. 저장·삭제·변경·마감을 묻는 창은 건드리지 않는다
// (실제 위하고에서 쓰던 예전 확장 clickLoadDialog 와 같은 규칙).
function clickLoadDialog() {
  const oks = [...document.querySelectorAll("button, a, span, div")].filter((el) => visible(el) && el.children.length === 0 && (el.innerText || el.textContent || "").trim() === "확인");
  next: for (const b of oks) {
    let box = b;
    for (let i = 0; i < 8 && box; i++) {
      box = box.parentElement;
      const t = box ? (box.innerText || box.textContent || "") : "";
      if (t.length > 400) break;
      if (/저장하시겠|삭제|변경하시겠|마감|승인하시겠/.test(t)) continue next;   // 이 창은 건드리지 않고 다른 [확인]을 본다
      if (/불러오시겠/.test(t)) { (b.closest("button") || b).click(); return "불러오기"; }
    }
  }
  return "";
}

// 0.4.0 화면 하나: [조회]를 누르고, 그 화면 자료 응답(source)이 올 때까지 기다린 뒤 딸린 응답까지 2초 조용할 때까지 더 받는다.
// 기다리는 동안 '불러오시겠습니까' 창만 [확인]한다. 받은 것은 위의 captured 로 배경에 이미 갔다.
// press=false: [조회]를 누르지 않고 오는 자료만 기다린다(탭을 눌러 목록을 여는 화면).
async function queryScreen(source, ms, press = true) {
  recent = [];
  auto = true;   // [조회]가 없는 화면(열거나 '불러오시겠습니까'만 확인하면 오는 화면)도 받게 먼저 켠다
  let dialog = clickLoadDialog() || "";
  const mine = () => recent.filter((c) => c.source === source).length;
  const main = () => recent.some((c) => isMain(c, source));
  const came = () => `온 응답: ${heard.join(", ") || "없음"}`;
  // 기다리는 시간 내내 [조회]를 찾는다(2026-12-28: 예전엔 15초만 찾아, 그 뒤에 뜬 화면은 [조회]가 있어도 누르지 않고 자료만 기다리다 실패했다).
  // [조회]가 보이면 누르고, 그 전에 화면이 스스로 자료를 보내면(열기·'불러오시겠습니까' 확인만으로 오는 화면) 누르지 않는다.
  const t0 = Date.now();
  const found = press ? await waitFor(() => {
    dialog = clickLoadDialog() || dialog;
    const b = queryButton();
    if (!b && !main() && hasEarly(source) && Date.now() - t0 >= EARLY_WAIT) takeEarly(source);
    return b || (main() ? "data" : null);
  }, ms) : null;
  if (press && !found) return failed(noScreenError(`[조회] 버튼을 찾지 못했고 자료도 오지 않았습니다(보이는 단추: ${buttonLabels()} · ${came()})`));
  const b = found && found !== "data" ? found : null;
  if (b) b.click();
  for (const t0 = Date.now(); Date.now() - t0 < ms && !main(); ) { dialog = clickLoadDialog() || dialog; await sleep(300); }
  if (mine()) await settle(() => { dialog = clickLoadDialog() || dialog; return mine(); }, 2000, ms);
  if (!mine() && !press) return { ok: false, clicked: false, dialog, error: `목록이 오지 않았습니다(${came()})` };
  if (!mine()) return { ok: false, clicked: !!b, dialog, error: `[조회]를 눌렀지만 자료가 오지 않았습니다(${came()})` };
  return { ok: mine() > 0, clicked: !!b, count: mine(), dialog };
}

// 신용카드 화면: 조회 조건 칸(구분·자료)을 목록에서 고른다. 고르기만 하고 저장하지 않는다.
const condBox = (name) => [...document.querySelectorAll(".bx_slice")].find((b) => b.querySelector(".inquiry_tit")?.textContent.trim() === name);
const condText = (name) => condBox(name)?.querySelector(".fakeinput")?.textContent.trim() ?? null;
// 전표상태 칸에 보이는 글자. 여러 개를 고르는 칸이라 다른 칸과 모양이 다를 수 있어(2026-12-08 실제: 「확정가능 외 2 건」인데 못 읽고 지나감)
// 정해진 자리에 없으면 칸 안 글자에서 제목을 뺀 것을 본다. 칸을 못 찾으면 null.
const statusBox = () => [...document.querySelectorAll(".bx_slice")].find((b) => (b.querySelector(".inquiry_tit")?.textContent ?? "").replace(/\s+/g, "") === "전표상태");
function statusText() {
  const box = statusBox();
  if (!box) return null;
  const own = box.querySelector(".fakeinput")?.textContent.trim();
  if (own) return own;
  // 글자 칸만 본다(체크박스·숨은 칸의 값 "on"·코드값을 상태로 읽지 않게)
  const input = textInputs(box).map((x) => (x.value || "").trim()).find(Boolean);
  if (input) return input;
  // 보이는 끝 요소 글자만(닫힌 목록 항목 li·제목은 뺀다)
  const leaf = [...box.querySelectorAll("*")].filter((e) => e.children.length === 0 && visible(e) && !e.closest("li") && !e.closest(".inquiry_tit")).map((e) => (e.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  return leaf.length ? leaf.join(" ") : null;
}
// 전표상태를 「전체」로 맞춘다(0.11.8, 사용자 2026-12-08: 손으로 바꾸게 하지 말 것). 고르기만 하고 저장하지 않는다.
// 여러 개를 고르는 칸이라 실제 모양을 모른다 → 글자로 찾는다: 칸을 눌러 새로 보인 목록에서 「전체」 항목을 누른다.
// 「전체」 항목이 없으면 안 골린 낱 항목(체크 칸이 있는 것)을 하나씩 누른다.
// 누르는 것은 칸을 연 뒤 새로 보인 목록 항목과 그 목록 안의 [확인]/[적용]뿐이다(표·다른 창·다른 단추는 누르지 않는다).
// 돌려주는 것: { status, options(목록의 낱 항목 수), shown(목록에 보인 글자), pressed(목록에서 무엇이든 눌렀나), error }.
async function pickStatusAll() {
  const pressList = (el) => press(el, { view: true });
  // 요소 바로 아래 글자만(자식 요소의 글자는 빼고): <label><input>전체</label> 처럼 글자가 요소와 섞여 있어도 항목으로 본다
  const text = (e) => [...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join(" ").replace(/\s+/g, " ").trim();
  const leaves = () => [...document.querySelectorAll("li, label, a, span, div, p")].filter((e) => text(e) && visible(e) && !e.closest(".inquiry_tit, table, canvas, [role=grid], [role=row]"));
  const isItem = (e) => isStatusAllItem(text(e)) || isStatusOption(text(e));
  // 선택 여부: 체크 칸(input)·aria-checked 로 알 수 있으면 true/false, 모르면 null
  const checked = (e) => {
    const row = e.closest("li") || e.closest("label") || e.parentElement;   // 2026-12-09 실제: li > div.LS_form > span.WSC_LUXCheckBox > span > input + label(글자)
    const c = row?.querySelector("input[type=checkbox]");
    if (c) return c.checked;
    const a = e.closest("[aria-checked]") || row?.querySelector("[aria-checked]");
    return a ? a.getAttribute("aria-checked") === "true" : null;
  };
  let options = 0, shown = [], pressed = false, touched = false, error = "", way = 0;
  await waitFor(() => statusText(), 5000, 200);   // 칸이 늦게 그려질 수 있다. 끝내 못 읽으면 받는 쪽이 받은 줄로 가린다(auto-lib cardListProblem)
  const notes = [], note = (t) => { notes.push(String(t).slice(0, 1500)); cardMark(String(t).slice(0, 1500)); };   // 0.11.13: 바로 적는다
  // 칸 모양(진단용): 칸 안 요소의 태그·클래스·짧은 글자(조건 이름일 뿐 자료 값이 아니다)
  const cls = (e) => (e.getAttribute("class") || "").trim().split(/\s+/).slice(0, 2).join(".");
  const skeleton = (box) => [...box.querySelectorAll("*")].slice(0, 30).map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${e.children.length ? "" : ":" + text(e).slice(0, 12)}`).join(" ");
  for (let n = 0; n < 4; n++) {
    if (!cardStatusProblem(statusText(), options, pressed || touched)) { error = ""; break; }
    const box = statusBox();
    if (!box) { error = "전표상태 칸을 찾지 못했습니다"; break; }
    // 여는 곳 후보(2026-12-09 실제: 이 칸에는 .fakebutton·.fakeinput 이 없다 — 다른 조건 칸과 모양이 다름). 칸 안의 것만, 차례로 눌러 목록이 열리는 것을 쓴다.
    // 순서: 다른 칸과 같은 단추 → 지금 값 글자가 든 곳 → 글자 칸 → 칸 안 단추(값을 지우는 단추일 수 있어 맨 뒤).
    const now = statusText();
    const cands = [...new Set([
      box.querySelector(".fakebutton"), box.querySelector(".fakeinput"),
      ...[...box.querySelectorAll("*")].filter((e) => visible(e) && !e.closest(".inquiry_tit") && now && text(e) === now),
      ...textInputs(box),
      ...[...box.querySelectorAll("button, [role=button], [role=combobox]")].filter((e) => visible(e) && !/저장|삭제|조회|초기화/.test(e.textContent || "")),
    ].filter(Boolean))].slice(0, 6);
    if (!cands.length) { error = "전표상태 칸을 여는 곳을 찾지 못했습니다"; note(`칸 모양: ${skeleton(box)}`); break; }
    const before = new Set(leaves());
    // [확인]/[적용] 글자의 보이는 요소(가장 안쪽 것만). 목록을 열기 전에 이미 보이던 것은 뺀다.
    const doneText = (e) => /^(확인|적용)$/.test(String(e.value || e.textContent || "").replace(/\s+/g, ""));
    const doneEls = () => [...document.querySelectorAll("button, a, [role=button], input[type=button], input[type=submit], span, div, p, em, li, label")].filter((e) => doneText(e) && visible(e) && ![...e.children].some(doneText) && !e.closest("table, canvas, [role=grid], [role=row]"));
    const doneBefore = new Set(doneEls());
    const list = () => leaves().filter((e) => !before.has(e) && isItem(e));   // 칸을 연 뒤 새로 보인 항목만(칸의 표시 글자·표의 글자는 아니다)
    // 목록이 다 그려질 때까지: 항목 수가 두 번 잇달아 같을 때
    let opener = null, ready = false;
    for (const c of cands) {
      pressList(c); touched = true;   // 칸을 건드린 뒤에는 「전체」가 확인돼야만 조회한다(값을 지우는 단추였을 수 있다)
      if (c.tagName === "INPUT") c.focus();
      let last = -1;
      ready = !!(await waitFor(() => { const k = list().length; const ok = k > 0 && k === last; last = k; return ok; }, 2000, 200));
      const fresh = leaves().filter((e) => !before.has(e));
      note(`${c.tagName.toLowerCase()}.${cls(c)} 누름 → ${ready ? "목록 열림" : fresh.length ? "다른 것이 보임" : "안 열림"}`);
      if (ready) { opener = c; break; }
      // 알아보지 못한 것이 새로 보였으면 다음 후보를 누르지 않는다(같은 칸의 겹친 요소를 또 누르면 도로 닫힌다). 적어 두고 멈춘다.
      if (fresh.length) break;
    }
    // 새로 보인 것: 전표상태 항목 이름일 때만 글자를 적고, 그 밖은 태그·클래스·글자 수만(화면의 자료 값·이름이 남지 않게)
    if (!ready) note(`칸 모양: ${skeleton(box)} / 새로 보인 것: ${leaves().filter((e) => !before.has(e)).slice(0, 25).map((e) => `${e.tagName.toLowerCase()}.${cls(e)}:${isItem(e) ? text(e) : text(e).length + "자"}`).join(",")}`);
    const items = list();
    if (!ready || !items.length) { error = "전표상태 목록이 열리지 않았습니다"; continue; }
    shown = items.map(text);
    const opts = items.filter((e) => isStatusOption(text(e)));
    options = new Set(opts.map(text)).size;
    // 목록 상자 = 항목들을 모두 담는 가장 가까운 조상
    let wrap = items[0].parentElement;
    while (wrap && !items.every((e) => wrap.contains(e))) wrap = wrap.parentElement;
    // 목록 창 = 목록 상자에서 몇 단 위(전표상태 칸·문서 전체는 아닌 곳까지): 고른 표시가 바뀌었는지 볼 범위
    let pop = wrap;
    for (let i = 0; i < 3 && pop?.parentElement && pop.parentElement !== document.body && !pop.parentElement.contains(box); i++) pop = pop.parentElement;
    if (!n && pop) note(`목록 모양: ${[...pop.querySelectorAll("*")].filter((e) => !e.closest("svg")).slice(0, 80).map((e) => `${e.tagName.toLowerCase()}.${cls(e)}${isItem(e) || doneText(e) ? ":" + text(e) : ""}${e.checked ? "+" : ""}`).join(" ")}`);
    // 항목 누르기(2026-12-09 실제: 글자에 누름을 보낸 것만으로는 반영되지 않았다). 한 차례에 한 가지 방법만 쓴다 —
    // 한꺼번에 여러 방법으로 누르면 두 번 뒤집혀 도로 풀릴 수 있다. 닫은 뒤 칸 글자가 「전체」가 아니면 다음 차례에 다음 방법.
    // 체크 칸·줄은 그 줄에 항목이 이것 하나일 때만(줄을 못 가리면 다른 항목의 체크 칸을 누를 수 있다).
    const toggle = async (e) => {
      const r0 = e.closest("li") || e.closest("label") || e.parentElement;
      const row = r0 && items.filter((x) => r0.contains(x)).length === 1 ? r0 : null;
      const cb = () => row?.querySelector("input[type=checkbox]");
      if (cb()) {
        // 체크 칸이 있으면(실제 화면) 골린 것이 읽히므로, 골릴 때까지 방법을 바꿔 가며 누른다(골린 뒤에는 더 누르지 않는다).
        const want = !cb().checked;
        const ways = [["체크 칸", () => cb().click()], ["체크 칸 누름", () => pressList(cb())], ["체크 그림", () => pressList(cb().nextElementSibling)], ["체크 안쪽", () => pressList(cb().parentElement)], ["체크 상자", () => pressList(cb().closest("[class*=CheckBox]"))], ["줄", () => pressList(row)]];
        for (const [name, fn] of ways) {
          fn();
          const ok = !!(await waitFor(() => cb()?.checked === want, 1000, 100));
          note(`「${text(e)}」 ${name} 누름 → ${ok ? "바뀜" : "그대로"}`);
          if (ok) return;
        }
        return;
      }
      const ways = [["글자", () => pressList(e)], ...(row && row !== e ? [["줄", () => pressList(row)]] : []), ["글자 click", () => e.click()]];
      const [name, fn] = ways[way % ways.length];
      way++;
      fn();
      note(`「${text(e)}」 ${name} 누름`);
    };
    const close = async () => {
      // [확인]/[적용](사용자 2026-12-09: 전체를 체크하고 확인을 눌러야 반영된다). 목록을 연 뒤 새로 보인 것 중에서, 목록 상자 → 전표상태 칸 → 목록 창 둘레 → 문서 순으로 찾는다.
      // 문서에서 찾을 때는 저장·삭제·변경·마감·불러오기·등록을 묻는 창의 단추는 누르지 않는다.
      // 목록 창·전표상태 칸 안의 것은 전부터 그려져 있었어도 쓴다. 그 밖은 목록을 연 뒤 새로 보인 것만, 다른 것을 묻는 창이 아닐 때만.
      const inside = (e) => !!(wrap?.contains(e) || pop?.contains(e) || box.contains(e));
      const risky = (e) => { let a = e.parentElement; for (let i = 0; i < 6 && a && a !== document.body; i++, a = a.parentElement) { const t = a.textContent || ""; if ((t.match(/확정가능|전표확정|확정제외|중복전표|미추천/g) || []).length >= 3) return false; if (/저장|삭제|변경|마감|불러오|등록|하시겠/.test(t)) return true; } return false; };   // 전표상태 항목이 든 창은 그 목록 창이다
      const all = doneEls();
      const found = all.filter((e) => inside(e) || !doneBefore.has(e));
      const done = found.find(inside) || found.find((e) => !risky(e));
      note(`닫기: 확인 단추 후보 ${found.map((e) => `${e.tagName.toLowerCase()}.${cls(e)}${inside(e) ? "(목록·칸 안)" : risky(e) ? "(다른 창)" : ""}`).join(",") || "없음"} → ${done ? "누름" : "여는 곳 다시 누름"}`);
      // 못 찾았으면 목록 창 둘레에서 새로 보인 짧은 글자 요소를 적어 둔다(단추 이름이 다를 때 알아보게: 조건 화면의 단추·항목 이름뿐)
      if (!done) note(`목록 둘레의 짧은 글자: ${[...(pop?.parentElement || pop || box).querySelectorAll("button, a, [role=button], input[type=button], span, div, p")].filter((e) => visible(e) && !e.children.length && !isItem(e) && /^.{1,6}$/.test(String(e.value || e.textContent || "").trim()) && !e.closest("table, canvas, [role=grid], [role=row], .inquiry_tit")).slice(0, 15).map((e) => `${e.tagName.toLowerCase()}.${cls(e)}:${String(e.value || e.textContent).trim()}`).join(",") || "없음"}`);
      if (done) { pressList(done); if (await waitFor(() => !list().length, 1500)) return true; done.click(); }
      if (await waitFor(() => !list().length, 1500)) return true;
      pressList(opener);
      return !!(await waitFor(() => !list().length, 1500));
    };
    // 항목 수를 알고 보니 이미 모두 골라져 있으면(「확정가능 외 5 건」 꼴) 누르지 않고 닫는다
    if (cardStatusProblem(statusText(), options, true)) {
      const all = items.find((e) => isStatusAllItem(text(e)));
      if (all) {
        const c = checked(all);
        // 칸 글자가 전체가 아니므로(이 차례에 왔다는 것) 「전체」는 안 골려 있다 → 누른다. 골려 있다고 읽히면 누르지 않는다.
        if (c !== true) { await toggle(all); pressed = true; }
      } else {
        for (const e of opts) {
          if (checked(e) !== false) continue;
          await toggle(e); pressed = true;
        }
      }
      await sleep(400);
    }
    if (!(await close())) { error = "전표상태 목록을 닫지 못했습니다"; break; }
    error = "";
    await waitFor(() => !cardStatusProblem(statusText(), options, true), 2000, 200);   // 칸 글자가 늦게 바뀔 수 있다(바뀌기 전에 다시 누르면 도로 풀린다)
    note(`닫은 뒤 전표상태 ${statusText()}`);
  }
  return { status: statusText(), options, shown, pressed: pressed || touched, error, notes };
}
// optional: 목록에 그 항목이 없으면 오류 대신 목록을 닫고 false.
// 목록이 열리지 않거나, 항목이 없거나, 고른 값이 남지 않으면 세 번까지 다시 한다(2026-12-08 실제: 화면이 다 열리기 전에 누르면 못 고름).
async function pickCond(name, re, optional = false) {
  const pressCond = (btn) => press(btn, { pointer: false });
  const items = () => [...document.querySelectorAll("li.LSnghSelectResult_listitem a")].filter(visible);
  let shown = [], why = "";
  for (let n = 0; n < 3; n++) {
    if (re.test(condText(name) ?? "")) return true;
    const btn = condBox(name)?.querySelector(".LS_ngh_select2 .fakebutton");
    if (!btn) throw new Error(`'${name}' 칸을 찾지 못했습니다`);
    if (!items().length) pressCond(btn);   // 이미 열려 있으면(늦게 열린 목록) 다시 누르지 않는다 — 누르면 닫힌다
    const item = await waitFor(() => items().find((a) => re.test(a.textContent.trim())), 3000);
    if (item) {
      item.click();
      if (await waitFor(() => re.test(condText(name) ?? ""), 3000)) return true;
      why = `'${name}'을 바꾸지 못했습니다(지금: ${condText(name)})`;
      continue;
    }
    shown = items().map((x) => x.textContent.trim());
    why = pickFailNote(name, condText(name), shown);
    if (!shown.length) {
      // 0.11.13 진단: 작업 창이 숨었을 때 목록이 안 열리는 까닭을 가린다 — 항목이 문서에 아예 없는지, 있는데 크기가 0인지.
      const all = [...document.querySelectorAll("li.LSnghSelectResult_listitem a")];
      const boxes = [...document.querySelectorAll("[class*=SelectResult]:not(li), [class*=smartselect_result], ul.result_list")];
      const st = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()}.${String(e.className || "").trim().split(/\s+/).slice(0, 2).join(".")}(${Math.round(r.width)}x${Math.round(r.height)} ${c.display}/${c.visibility}/${c.opacity})`; };
      cardMark(`'${name}' 목록 안 보임 ${cnt(n + 1)}회: 문서의 항목 ${cnt(all.length)}개(크기 있는 것 ${cnt(all.filter(visible).length)}) · 목록 상자 ${boxes.length ? boxes.slice(0, 4).map(st).join(",") : "없음"} · 단추 ${st(btn)} · 화면 그리기 ${document.visibilityState}`);
      // 항목이 문서에는 있는데 그려지지 않았으면(크기 0) 그 항목을 바로 누른다(누르기는 그리기와 상관없다)
      const hid = all.find((a) => re.test(a.textContent.trim()));
      if (hid) {
        hid.click();
        const ok = !!(await waitFor(() => re.test(condText(name) ?? ""), 3000));
        cardMark(`'${name}' 그려지지 않은 항목 「${hid.textContent.trim()}」 누름 → ${ok ? "바뀜" : "그대로"}`);
        if (ok) return true;
      }
    }
    if (shown.length) {   // 목록은 열렸는데 그 항목이 없다
      pressCond(btn);   // 열린 목록을 닫는다
      if (optional) return false;
    }
    await sleep(800);
  }
  throw new Error(why);
}
// 엑셀로 올린 카드 자료(0.11.2): 카드사 목록을 받은 뒤 자료 칸에서 「엑셀」 항목(「엑셀(국세청)」 등은 아님)을 골라 한 번 더 조회한다.
// 항목이 없으면 건너뛴다(found false). 고르지 못했거나 응답이 없으면 error 를 붙인다 → 받는 쪽이 단계를 실패로 둔다.
async function queryCardExcel(ms) {
  const from = cardSent;
  try {
    if (!(await pickCond("자료", CARD_SCREEN.excel, true))) return { found: false, from };
    const name = condText("자료") ?? "";
    const e = await queryScreen(CARD_SCREEN.source, ms);
    return { found: true, name, from, count: e.count || 0, ...(e.ok ? {} : { error: e.error || "엑셀 자료 응답이 오지 않았습니다" }) };
  } catch (e) {
    return { found: false, from, error: String(e.message || e) };
  }
}
// 화면에서 한 일(0.11.9): 못 받았을 때 까닭을 가리려고 단계마다 지난 시간·탭이 숨었는지·한 일을 적어 돌려준다(조건 이름·줄 수뿐).
// 이 스크립트는 화면 스크립트와 다른 세계라 document.hidden 이 진짜 값이다(보임 장치는 화면 쪽 값만 바꾼다).
let cardMark = () => {};   // pickCond 가 목록을 못 열 때 화면 상태를 적는 곳(카드 단계 동안만)
async function queryCard(ms) {
  const t0 = Date.now(), trail = [];
  // 0.11.13: 적는 즉시 확장 쪽에도 보낸다 — 작업 화면이 떠나 연결이 끊겨도 어디까지 했는지 남는다(0.11.12 실패 때 기록이 사라짐).
  const mark = (t) => {
    const line = `${Math.round((Date.now() - t0) / 1000)}s ${document.hidden ? "숨음" : "보임"}${document.hasFocus() ? "" : "·초점 없음"} ${String(t).slice(0, 1500)}`;
    trail.push(line);
    try { chrome.runtime.sendMessage({ type: "cardStep", t: line }).catch(() => {}); } catch { /* 확장이 다시 읽힌 뒤면 무시 */ }
  };
  cardMark = mark;
  try {
    const r = await queryCardRun(ms, mark);
    r.trail = trail;
    return r;
  } catch (e) {
    mark(`실패: ${e?.message || e}`);
    return { ...failed(e), trail };
  }
}
async function queryCardRun(ms, mark) {
  cardSent = 0;
  if (!(await waitFor(() => condBox("구분") && condBox("자료"), 30000))) throw noScreenError("신용카드 화면이 30초 안에 열리지 않았습니다(위하고 로그인이 풀렸을 수 있음)");
  mark(`화면 열림(구분 ${condText("구분")} · 자료 ${condText("자료")} · 전표상태 ${statusText()})`);
  return queryCardByPicking(ms, mark);
}
async function queryCardByPicking(ms, mark) {
  // 조건을 고르고 [조회]. 카드사 목록이 아닌 것만 오면 조건을 다시 고르고 한 번 더 조회한다(세 번까지).
  // 2026-12-08 실제: 카드사를 골랐는데 조건 값 6 목록만 옴 — 화면이 열리면서 조건이 기본값으로 돌아간 것으로 보임(추정).
  const cards = () => recent.filter((c) => c.source === CARD_SCREEN.source);
  const pick = async () => { await pickCond("구분", CARD_SCREEN.pick.구분); await sleep(300); await pickCond("자료", CARD_SCREEN.pick.자료); };
  let r, got = false, status = null, statusOptions = 0;
  for (let n = 0; n < 3; n++) {
    // 다시 할 때는 다른 항목을 골랐다가 카드사를 다시 고른다: 글자는 「2. 카드사」인데 조회는 다른 자료로 나가는 상태일 수 있다(고르기만 하고 조회하지 않는다).
    if (n) await pickCond("자료", CARD_SCREEN.other, true).catch(() => false);
    await pick();
    await sleep(600);
    await pick();   // 고른 값이 그 사이 바뀌었으면 다시 고른다(그대로면 아무것도 누르지 않는다)
    mark(`${cnt(n + 1)}회 조건 고름(구분 ${condText("구분")} · 자료 ${condText("자료")})`);
    // 전표상태가 걸러져 있으면 확장이 「전체」로 바꾼다. 못 바꾸면 받지 않는다(걸러진 목록이면 확정된 사용이 빠진다).
    const st = await pickStatusAll();
    status = st.status; statusOptions = st.options;
    mark(`전표상태 ${status} · 항목 ${st.options} · 보인 것 ${st.shown.join(",")} · ${st.pressed ? "누름" : "안 누름"}${st.error ? " · " + st.error : ""}`);
    if (st.error || cardStatusProblem(status, st.options, st.pressed)) throw new Error(statusPickFailNote(status, st.shown) + (st.error ? ` — ${st.error}` : ""));
    r = await queryScreen(CARD_SCREEN.source, ms);
    mark(`조회 ${r.ok ? "응답 옴" : "응답 없음"}(단추 ${r.clicked ? "누름" : "안 누름"} · 창 ${r.dialog || "없음"} · ${r.error || ""}) 받은 것: ${cardCapturesNote(cards().map((c) => ({ key: c.key, rows: c.rows || [] })))}`);
    if (!r.ok) break;
    // 마지막 차례는 끝까지(ms) 기다린다: 큰 카드사 목록이 다른 목록보다 한참 늦게 올 수 있다.
    got = hasCompanyList(cards()) || !!(await waitFor(() => hasCompanyList(cards()), n < 2 ? 10000 : ms, 300));
    // 카드사 조건의 0줄 응답만 왔으면(1월 등 그해 카드 자료 없음) 줄 있는 목록을 끝까지 기다린 뒤 0줄 목록으로 받는다.
    if (!got && onlyEmptyCompanyList(cards())) { got = !!(await waitFor(() => hasCompanyList(cards()), ms, 300)) || onlyEmptyCompanyList(cards()); if (got) mark("카드사 목록 0줄"); }
    mark(got ? "카드사 목록 옴" : "카드사 목록 안 옴");
    if (got) { await sleep(500); break; }
  }
  if (!r.ok && !r.error) r.error = "카드 목록이 오지 않았습니다. 위하고에 '결제 계정 및 거래처등록' 창이 떠 있으면 한 번 직접 확인해 주세요(확장은 누르지 않음)";
  r.status = status;   // 전표상태 칸에서 읽은 글자(못 읽으면 null → 받는 쪽이 알림에 적는다)
  r.statusOptions = statusOptions;   // 그 목록의 항목 수 — 받는 쪽이 「○○ 외 n 건」을 같은 기준으로 본다
  if (r.ok && got) {   // 카드사 목록을 못 받았으면 어차피 단계 실패 — 엑셀 조회는 하지 않는다
    r.excel = await queryCardExcel(ms);
    mark(`엑셀 ${r.excel.found ? "조회함" : "항목 없음"}${r.excel.error ? " · " + r.excel.error : ""}`);
  }
  return r;
}

// ── 인사 화면(0.9.6): 조회 조건만 고른다(저장·입력 없음). 실제 위하고에서 쓰던 예전 확장 fillEarners 와 같은 순서 ──
// 사업·기타소득조회: 귀속년월 달력에서 1월~12월을 고르고, 소득자 코드도움을 열어 머리줄 체크(전체)를 누른 뒤 [확인].
async function fillEarners() {
  const dateBtn = await waitFor(() => [...document.querySelectorAll("span.icon_datefield")].filter(visible)[0], 30000);
  if (!dateBtn) throw noScreenError("귀속년월 칸을 찾지 못했습니다(위하고 로그인이 풀렸거나 인사 화면 권한이 없을 수 있음)");
  (dateBtn.closest("button") || dateBtn).click();
  const cal = await waitFor(() => [...document.querySelectorAll(".LS_calendar")].find(visible), 3000);
  if (!cal) throw new Error("귀속년월 달력이 열리지 않았습니다");
  const boxes = [...cal.querySelectorAll(".LS_date_day_bx")];
  const month = (b, m) => (b ? [...b.querySelectorAll("td.date_day button")].find((x) => x.textContent.trim() === m + "월") : null);
  const a = month(boxes[0], 1), z = month(boxes.at(-1), 12);
  const ok1 = [...cal.querySelectorAll("button")].find((x) => x.textContent.trim() === "확인");
  if (!a || !z || !ok1) throw new Error("달력에서 1월·12월·[확인]을 찾지 못했습니다");
  a.click(); await sleep(150); z.click(); await sleep(150);
  ok1.click();
  await sleep(400);
  const field = [...document.querySelectorAll(".LS_ngh_input2.righticon")].filter(visible).find((e) => !e.classList.contains("datedisabled") && e.querySelector("button"));
  if (!field) throw new Error("소득자 칸을 찾지 못했습니다");
  field.querySelector("button").click();
  const title = await waitFor(() => [...document.querySelectorAll("*")].find((e) => e.children.length === 0 && /코드도움$/.test(e.textContent.trim()) && visible(e)), 5000);
  if (!title) throw new Error("소득자 코드도움 창이 열리지 않았습니다");
  let dlg = title;
  while (dlg && !dlg.querySelector("canvas")) dlg = dlg.parentElement;
  const canvas = dlg && [...dlg.querySelectorAll("canvas")].find(visible);
  if (!canvas) throw new Error("소득자 목록 표를 찾지 못했습니다");
  await sleep(600);   // 목록이 그려진 뒤
  const r = canvas.getBoundingClientRect();
  clickAt(canvas, r.x + 11, r.y + 10);   // 머리줄 체크 = 전체 선택
  await sleep(400);
  const ok2 = [...dlg.querySelectorAll("button")].filter(visible).find((b) => /^확인/.test(b.textContent.trim()));
  if (!ok2) throw new Error("코드도움 [확인]을 찾지 못했습니다");
  ok2.click();
  await sleep(500);
}
async function queryHr(m, ms) {
  let r;
  if (m.tab) {
    // 탭 줄(li)이 아니라 단추를 눌러야 목록이 온다(예전 확장과 같음).
    const t = await waitFor(() => [...document.querySelectorAll("button, a")].find((e) => visible(e) && (e.innerText || "").trim() === m.tab), 30000);
    if (!t) throw noScreenError(`「${m.tab}」 탭을 찾지 못했습니다(보이는 단추: ${buttonLabels()})`);
    auto = true;
    t.click();
    r = await queryScreen(m.source, ms, false);
  } else if (m.open) {
    const waiting = queryScreen(m.source, ms, false);   // 받은 것 비우고 auto 를 켠 다음에 먼저 온 것을 넘긴다
    takeEarly(m.source);
    r = await waiting;
    if (!r.ok) r.noScreen = true;   // 누르는 단추가 없는 화면이라 자료가 안 왔으면 화면이 안 뜬 것이다(배경이 한 번 다시 연다)
  } else {
    if (m.fill === "earners") await fillEarners();
    r = await queryScreen(m.source, ms);
  }
  // 인사 화면은 제목에 해가 붙는다(「사업소득조회(2026)」). 다른 해 화면이면 받는 쪽이 버린다.
  return { ...r, year: (document.title.match(/\((\d{4})\)/) || [])[1] || "" };
}

// ── 거래처별초기이월(0.9.7): 목록을 받은 뒤 계정 줄을 차례로 눌러(줄 고르기만) 계정마다 거래처별 값을 받는다 ──
const gridCanvases = () => [...document.querySelectorAll("canvas")]
  .map((c) => ({ c, r: c.getBoundingClientRect() }))
  .filter(({ r }) => r.width > 150 && r.height > 80)
  .sort((a, b) => a.r.x - b.r.x || a.r.y - b.r.y);
const rect = (r) => [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];

function pressDown(fallback) {
  const t = document.activeElement && document.activeElement !== document.body ? document.activeElement : fallback;
  for (const type of ["keydown", "keyup"]) {
    const e = new KeyboardEvent(type, { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true });
    try { Object.defineProperty(e, "keyCode", { get: () => 40 }); Object.defineProperty(e, "which", { get: () => 40 }); } catch { /* 이미 있음 */ }
    t.dispatchEvent(e);
  }
}

const keyPart = (key, name) => key.split("&").find((kv) => kv.startsWith(`${name}=`))?.slice(name.length + 1).trim() ?? "";
/** 누르기 전에 온 응답이 지금 계정 목록의 거래처 값인가: 거래처 값 응답(bsfdetail_01)이고, 목록에 있는 계정 열쇠이며, 기수가 같을 때만.
 *  우리가 누른 줄의 답이 아니므로 계정코드·줄 내용으로 짐작하지 않는다. */
const earlyTradeOk = (c, list, accts) => {
  const forw = keyPart(c.key, "bsforw_key"), a = keyPart(c.key, "gisu"), b = keyPart(list.key, "gisu");
  return c.key.split("&")[0] === "bsfdetail_01" && !!forw && accts.filter((x) => x.forw === forw).length === 1 && (!a || !b || a === b);
};
const ROW = 28;   // 계정 표의 줄 높이(px)
async function queryOpening(ms) {
  openingPhase = "list";
  openingAccts = [];
  const r = await queryScreen("wehago_opening", ms);
  if (!r.ok) { openingPhase = ""; return r; }
  const lists = recent.filter((c) => c.source === "wehago_opening");
  // 계정 목록은 bsflist_01 응답만(묶음 6: 예전에는 없으면 마지막 응답을 썼다 — 다른 목록을 계정 목록으로 읽을 수 있었다).
  const list = lists.filter((c) => isMain(c, "wehago_opening")).at(-1);
  if (!list) { openingPhase = ""; return { ...r, ok: false, noList: true, error: `초기이월 계정 목록(bsflist_01) 응답이 오지 않았습니다(온 것: ${[...new Set(lists.map((c) => c.key.split("&")[0]))].join(",") || "없음"})` }; }
  const accts = openingAccounts(list.rows);
  openingAccts = accts;
  openingPhase = "detail";
  const trail = [];
  const det = () => recent.filter((c) => c.source === "wehago_opening_trade");
  // 누른 뒤 새 응답이 오면 조용해질 때까지(0.8초) 더 받는다. 안 오면 ms 뒤 빈 목록.
  const afterClick = async (n0, wait) => {
    if (!(await waitFor(() => det().length > n0, wait))) return [];
    await settle(() => det().length, 800, 10000);
    return det().slice(n0);
  };
  const note = (step, news, extra) => trail.push({ step, ...extra, 받음: news.map((c) => ({ 열쇠: c.key.slice(0, 160), 계정: c.acct, 줄: c.rows.length, 칸: Object.keys(c.rows[0] || {}).slice(0, 30) })) });
  const got = new Set();
  let at = -1;   // 지금 골라진 계정 줄(마지막으로 답한 계정의 차례)
  const take = (news) => { for (const c of news) if (c.acct) { got.add(c.acct); at = accts.findIndex((a) => a.code === c.acct); } };
  try {
    if (!accts.length) return { ...r, detail: { ok: false, why: "목록에 계정이 없습니다", trail } };
    const grids = gridCanvases();
    // 창숨음·조회누름·온응답(주소 끝만): 또 못 받으면 창이 가려진 탓인지, 화면이 스스로 연 목록인지 가리려고 남긴다(0.11.44).
    trail.push({ step: "표", 캔버스: grids.map(({ r: x }) => rect(x)), 계정수: accts.length, 창숨음: !!document.hidden, 조회누름: !!r.clicked, 온응답: [...heard], 먼저온것: [...early.values()].filter((c) => c.source === "wehago_opening_trade").length });
    // 화면이 스스로 골라 둔 줄의 거래처 값은 이미 와 있다.
    takeEarly("wehago_opening_trade", (c) => earlyTradeOk(c, list, accts));
    if (det().length) { note("먼저 온 것", det()); take(det()); }
    if (got.size === accts.length) return { ...r, detail: { ok: true, got: [...got], missing: [], trail } };
    // 첫 계정 줄: 왼쪽 표부터 머리글 아래 첫 줄을 누른다(자금계획 화면에서 쓰던 자리 42px, 안 되면 50px). 이미 골라진 줄은 눌러도 응답이 없으므로(2026-12-01 실제 기록) 그다음은 둘째 줄(70px).
    // 응답이 어느 계정 것인지 확인되면 그 자리로 정한다.
    let first = null;
    find: for (const [gi, g] of grids.slice(0, 3).entries()) {
      for (const dy of [42, 50, 42 + ROW]) {
        const n0 = det().length, x = g.c.getBoundingClientRect();
        clickAt(g.c, x.x + Math.min(120, x.width / 3), x.y + dy);
        const news = await afterClick(n0, 6000);
        note("처음 누르기", news, { 표: gi, 높이: dy });
        take(news);
        const hit = news.find((c) => c.acct);
        if (hit) { first = { g, dy, idx: accts.findIndex((a) => a.code === hit.acct) }; break find; }
      }
    }
    if (!first) return { ...r, detail: { ok: false, why: "계정 줄을 눌러도 계정별 거래처 값이 오지 않았습니다", trail } };
    // 그 줄 자리를 직접 누른다(응답이 확인된 자리에서 줄 높이만큼씩).
    const pressRow = async (i) => {
      const x = first.g.c.getBoundingClientRect(), y = x.y + first.dy + ROW * (i - first.idx);
      if (y < x.y + ROW || y > x.y + x.height - 10) return;
      const n0 = det().length;
      clickAt(first.g.c, x.x + Math.min(120, x.width / 3), y);
      const news = await afterClick(n0, 4000);
      note(`줄 누르기(${accts[i].code})`, news);
      take(news);
    };
    // 처음 응답한 줄보다 위에 있던 계정(미리 골라져 있어 건너뛴 첫 줄): 이제 다른 줄이 골라져 있으므로 누르면 온다. 표가 아래로 밀리기 전에 먼저 누른다.
    for (let i = 0; i < first.idx; i++) if (!got.has(accts[i].code)) await pressRow(i);
    // 다음 계정들: 아래 화살표로 골라진 줄에서 그 계정까지 한 줄씩 옮긴다(이미 받은 계정도 건너뛰지 않고 지나간다. 건너뛰면 골라진 줄이 밀린다).
    // 응답이 없으면 그 줄 자리를 직접 누른다. 어느 계정 것인지는 응답으로 확인한다.
    for (let i = first.idx + 1; i < accts.length; i++) {
      for (let left = i - at; left > 0 && at < i && !got.has(accts[i].code); left--) {
        const n0 = det().length, next = at + 1;
        pressDown(first.g.c);
        const news = await afterClick(n0, 4000);
        note(`아래로(${accts[next].code})`, news);
        at = next;   // 응답이 없어도 줄은 옮겨진 것으로 본다. 응답이 오면 그 계정으로 고친다.
        take(news);
      }
      if (!got.has(accts[i].code)) await pressRow(i);
    }
    const missing = accts.filter((a) => !got.has(a.code)).map((a) => a.code);
    return { ...r, detail: { ok: got.size > 0, got: [...got], missing, trail } };
  } finally {
    openingPhase = "";
  }
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  const send = (v) => reply({ ...v, sent: seq, page });   // 답에 「몇 번까지 보냈나」(묶음 6)
  if (m?.type === "clickQuery") {
    // range 가 오면(분개장) 화면의 조회 요청 기간만 그 값으로 바꾸게 한다(사용자 결정 2026-11-30, 읽기 전용 조회).
    // 화면 스크립트(다른 세계)에는 문서 이벤트로 알린다(postMessage 는 보낸 쪽 창이 달라 보여 걸러짐).
    if (m.range) document.dispatchEvent(new CustomEvent("r261128-range", { detail: JSON.stringify({ start: m.range.start, end: m.range.end }) }));
    waitFor(queryButton, 60000).then((b) => { if (b) { auto = true; b.click(); send({ ok: true }); } else send(failed(noScreenError(`[조회] 버튼을 찾지 못했습니다(보이는 단추: ${buttonLabels()})`))); });
    return true;
  }
  const queryFailed = (e) => send(failed(e));
  if (m?.type === "queryScreen") {
    queryScreen(m.source, Math.min(+m.ms || 60000, 180000)).then(send, queryFailed);
    return true;
  }
  if (m?.type === "queryHr") {
    queryHr(m, Math.min(+m.ms || 60000, 180000)).then(send, queryFailed);
    return true;
  }
  if (m?.type === "queryOpening") {
    queryOpening(Math.min(+m.ms || 60000, 180000)).then(send, (e) => { openingPhase = ""; queryFailed(e); });
    return true;
  }
  if (m?.type === "queryCard") {
    queryCard(Math.min(+m.ms || 60000, 180000)).then(send, queryFailed);
    return true;
  }
  if (m?.type === "collectMonth") {
    auto = true;
    collectMonth(m.ym).then(() => send({ ok: true }), queryFailed);
    return true;
  }
  return false;
});

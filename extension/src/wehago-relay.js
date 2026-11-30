// 엿본 응답을 개인정보를 뺀 줄 목록으로 바꿔 확장 배경에 넘긴다.
// 자료 종류는 메시지가 말하는 값이 아니라 응답 주소로 다시 정한다(다른 스크립트가 인트라넷 자료인 척 못 하게).
// 「지금 모으기」 때는 배경의 부탁으로 [조회]·달 고르기·자금항목 줄 고르기만 한다(저장·입력은 하지 않음).
import { wehagoSourceOf, wehagoRows, wehagoKey } from "./lib.js";
import { monthLabel } from "./auto-lib.js";

// 「지금 모으기」 동안만 받은 것을 잠깐 들고 있는다(평소에는 쌓지 않음).
let recent = [];
let auto = false;   // 확장이 [조회]를 누른 뒤에 온 응답인지

window.addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== window || !m || m.__r261128 !== 1 || typeof m.url !== "string" || typeof m.text !== "string") return;
  const source = wehagoSourceOf(m.url);
  if (!source) return;
  const rows = wehagoRows(m.text);
  if (!rows) return;
  const c = { type: "captured", source, key: wehagoKey(m.url, typeof m.body === "string" ? m.body : ""), rows, auto };
  if (auto) recent.push(c);
  chrome.runtime.sendMessage(c);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, step = 150) {
  for (let t = 0; t < ms; t += step) { const v = fn(); if (v) return v; await sleep(step); }
  return null;
}
const visible = (el) => el.getBoundingClientRect().width > 0;

function queryButton() {
  const el = [...document.querySelectorAll("button, a, span, div")]
    .find((x) => x.children.length === 0 && visible(x) && (x.innerText || x.textContent || "").trim() === "조회");
  return el ? el.closest("button") || el : null;
}

function clickAt(el, x, y) {
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    const E = t.startsWith("pointer") ? PointerEvent : MouseEvent;
    el.dispatchEvent(new E(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: t.endsWith("down") ? 1 : 0, pointerId: 1, isPrimary: true }));
  }
}

const param = (key, name) => new URLSearchParams(key).get(name) || "";
const inMonth = (c, ym) => param(c.key, "date").startsWith(ym);   // 날짜가 YYYYMM 이든 YYYYMMDD 든

// 한 달: 계획월 고르기 → [조회] → 자금항목 목록 → 항목 줄마다 눌러 상세 받기
async function collectMonth(ym) {
  recent = [];
  const label = monthLabel(ym);
  const picker = await waitFor(() => document.querySelector(".WSC_LUXMonthPicker"), 20000);
  if (!picker) throw new Error("'계획월' 칸을 찾지 못했습니다(위하고 로그인이 풀렸을 수 있음)");
  const find = () => [...document.querySelectorAll("li a, li")].find((e) => e.textContent.trim() === label);
  let item = find();
  if (!item) { picker.querySelector("button")?.click(); item = await waitFor(find, 3000); }
  if (!item) throw new Error(`달 목록에 ${label}이 없습니다`);
  item.click();
  await sleep(300);
  const q = await waitFor(queryButton, 5000);
  if (!q) throw new Error("[조회] 버튼을 찾지 못했습니다");
  const mark = recent.length;
  q.click();
  const listed = await waitFor(() => recent.slice(mark).some((c) => c.source === "wehago_plan" && inMonth(c, ym)), 15000);
  if (!listed) throw new Error("자금항목 목록이 오지 않았습니다");
  await sleep(500);   // 달을 고를 때 온 목록까지 다 받은 뒤 마지막 것을 쓴다
  const cats = recent.slice(mark).filter((c) => c.source === "wehago_plan" && inMonth(c, ym)).at(-1).rows;
  if (!cats.length) return;
  const canvas = [...document.querySelectorAll("canvas")].filter(visible)[1];
  if (!canvas) throw new Error("자금항목 표를 찾지 못했습니다");
  const r = canvas.getBoundingClientRect();
  if (42 + 28 * cats.length > r.height) throw new Error(`자금항목이 ${cats.length}개라 표에 다 보이지 않습니다`);
  for (let i = 0; i < cats.length; i++) {
    const before = recent.length;
    clickAt(canvas, r.x + Math.min(200, r.width - 20), r.y + 42 + 28 * i + 14);   // 줄 가운데
    const ok = await waitFor(() => recent.slice(before).some((c) => c.source === "wehago_plan_detail" && inMonth(c, ym) && param(c.key, "cd_fitem") === String(cats[i].cd_fitem)), 15000);
    if (!ok) throw new Error(`${cats[i].nm_fitem || i + 1 + "번째"} 상세가 오지 않았습니다` + (document.hidden ? "(받는 동안 다른 탭으로 옮기면 안 됩니다)" : ""));
  }
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.type === "clickQuery") {
    waitFor(queryButton, 20000).then((b) => { if (b) { auto = true; b.click(); } reply({ ok: !!b }); });
    return true;
  }
  if (m?.type === "collectMonth") {
    auto = true;
    collectMonth(m.ym).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  }
  return false;
});

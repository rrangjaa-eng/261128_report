// 「지급」 화면: 금요일 출금(자금계획 지급 줄)을 체크하고, 거래처계좌.csv 를 골라 신한 대량이체 파일을 내려받는다.
// 계좌 파일은 이 화면의 메모리에서만 쓰고 어디에도 저장하지 않는다(새로고침하면 사라짐). 파일은 브라우저에서 만들어 바로 내려받는다.
import { withPlanDirection } from "../calc/plandir";
import type { Captures, Backend } from "../localstore";
import type { RawRow } from "../calc/journal";
import { AccountFileError, decodeText, readAccountBook, type AccountBook } from "./accounts";
import { HEADER, SHEET } from "./bank";
import { buildTransfer, comingFriday, fileRows, maskNumber, payoutsOn, type Blocked, type TransferLine, type TransferPick } from "./build";
import { addLog, logItems, readLog, repeats, type LogEntry } from "./history";
import { textSheetXlsx } from "./xlsx";
import type { PayoutCheckStore } from "../payouts/checks";

const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const won = (n: number) => n.toLocaleString("ko-KR");
const isoDay = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export interface TransferState {
  payDate: string;
  picks: TransferPick[];
  unreadable: number;
  planAt: string | null;
  unchecked: Set<string>;
  book: { name: string; book: AccountBook } | null;
  bookError: string;
  log: LogEntry[];
  now: string;
  done: string;
}

export function renderTransfer(s: TransferState): string {
  const on = s.picks.filter((p) => !s.unchecked.has(p.id));
  const total = on.reduce((a, p) => a + p.amount, 0);
  const list = s.picks.length
    ? `<table class="pay-list"><thead><tr><th class="chk"><span class="sr">체크</span></th><th>거래처 · 자금항목</th><th>거래처코드</th><th class="n">금액(원)</th></tr></thead><tbody>${s.picks.map((p) =>
      `<tr><td class="chk"><input type="checkbox" data-pick="${esc(p.id)}"${s.unchecked.has(p.id) ? "" : " checked"} aria-label="${esc(p.tradeName)} 이체"></td><td>${esc(p.tradeName || "(거래처 없음)")}<span class="sub">${esc(p.itemName)}</span></td><td>${esc(p.tradeCode) || `<span class="warn">없음</span>`}</td><td class="n">${won(p.amount)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td></td><th colspan="2">체크한 ${on.length}건</th><td class="n"><b>${won(total)}</b></td></tr></tfoot></table>`
    : `<p class="meta">${isoDay(s.payDate)}에 나갈 자금계획 지급 줄이 없습니다.${s.planAt ? "" : " 자금계획을 아직 모으지 않았습니다."}</p>`;

  let result = "";
  if (s.book && on.length) {
    const { lines, blocked } = buildTransfer(on, s.book.book);
    result = renderResult(lines, blocked, repeats(s.log, lines, s.now));
  }
  const bookLine = s.bookError ? `<p class="tool-warn">${esc(s.bookError)}</p>`
    : s.book ? `<p class="meta">계좌 파일 ${esc(s.book.name)}: 계좌 ${s.book.book.rows}줄${s.book.book.noCode ? `, 거래처코드 없는 ${s.book.book.noCode}줄은 안 씀` : ""} · 저장하지 않음</p>` : "";

  return `<section class="tool transfer">
  <div class="block-head"><h2>대량이체 파일(신한)</h2><span class="count">${won(total)}원</span></div>
  <p class="tool-hint">자금계획 지급 줄 중 체크한 것만 담습니다. 계좌는 거래처코드로만 찾습니다.</p>
  <label class="pay-date">지급일 <input type="date" id="pay-date" value="${isoDay(s.payDate)}"></label>
  ${s.unreadable ? `<p class="tool-warn">자금계획 ${s.unreadable}줄은 날짜·금액을 읽지 못해 목록에 없습니다.</p>` : ""}
  ${list}
  <div class="tool-row pay-act"><label class="tool-btn">${s.book ? "계좌 파일 다시 고르기" : "거래처계좌.csv 고르기"}<input type="file" id="pay-book" accept=".csv,text/csv"></label></div>
  ${bookLine}
  ${result}
  ${s.done ? `<p class="meta" role="status">${esc(s.done)}</p>` : ""}
</section>`;
}

function renderResult(lines: TransferLine[], blocked: Blocked[], again: ReturnType<typeof repeats>): string {
  const sum = lines.reduce((a, l) => a + l.amount, 0);
  const put = lines.length ? `<h3>파일에 넣을 ${lines.length}줄 · ${won(sum)}원</h3><table><thead><tr><th>거래처</th><th>은행 · 계좌</th><th>예금주</th><th class="n">금액(원)</th></tr></thead><tbody>${lines.map((l) =>
    `<tr><td>${esc(l.tradeName)}${l.picks.length > 1 ? `<span class="sub">${l.picks.length}건 합침</span>` : ""}</td><td>${esc(l.bankName)} ${maskNumber(l.number)}</td><td>${esc(l.holder)}</td><td class="n">${won(l.amount)}</td></tr>`).join("")}</tbody></table>` : "";
  const no = blocked.length ? `<h3 class="warn">못 넣은 ${blocked.length}건 · ${won(blocked.reduce((a, b) => a + b.amount, 0))}원</h3><table><thead><tr><th>거래처</th><th>이유</th><th class="n">금액(원)</th></tr></thead><tbody>${blocked.map((b) =>
    `<tr><td>${esc(b.tradeName || "(거래처 없음)")}</td><td>${esc(b.reason)}</td><td class="n">${won(b.amount)}</td></tr>`).join("")}</tbody></table>` : "";
  const rep = again.length ? `<ul class="tool-warn">${again.map((r) => `<li>${esc(r.tradeName)} ${won(r.amount)}원은 ${esc(r.madeAt.slice(0, 10))}에 만든 파일(${esc(r.file)})에 이미 있습니다. 두 번 보내지 않게 확인하세요.</li>`).join("")}</ul>` : "";
  const btn = lines.length ? `<div class="tool-row"><button type="button" class="tool-btn is-main" id="pay-make">이체 파일 내려받기</button></div>` : "";
  return `<div class="pay-result">${put}${no}${rep}${btn}</div>`;
}

/** 자금계획 상세 조각과 가장 늦게 받은 때. */
function planParts(all: Captures): { parts: Record<string, { rows: RawRow[] }>; at: string | null } {
  const ps = all.wehago_plan_detail?.parts ?? {};
  const at = Object.values(ps).reduce<string | null>((m, p) => (!m || p.at > m ? p.at : m), null);
  return { parts: ps as Record<string, { rows: RawRow[] }>, at };
}

/** checks: 본인 확인표·대표 보고와 같은 금요일 출금 체크. onChecks: 여기서 체크를 바꾼 뒤(저장 끝) 다른 화면을 다시 그리게 부른다. */
export function mountTransfer(el: HTMLElement, d: { backend: Backend; today: () => string; onLog?: (l: LogEntry[]) => void; checks?: PayoutCheckStore; onChecks?: () => void }) {
  let all: Captures = {};
  const s: TransferState = { payDate: comingFriday(d.today()), picks: [], unreadable: 0, planAt: null, unchecked: new Set(), book: null, bookError: "", log: [], now: new Date().toISOString(), done: "" };
  const refresh = () => {
    const { parts, at } = planParts(all);
    const r = payoutsOn(parts, s.payDate);
    Object.assign(s, { picks: r.picks, unreadable: r.unreadable, planAt: at, now: new Date().toISOString() });
    if (d.checks) { const off = d.checks.off(s.payDate); s.unchecked = new Set(r.picks.filter((p) => off.has(p.key)).map((p) => p.id)); }
    el.innerHTML = renderTransfer(s);
  };
  el.addEventListener("change", async (e) => {
    const t = e.target as HTMLInputElement;
    s.done = "";
    if (t.dataset.pick) {
      if (t.checked) s.unchecked.delete(t.dataset.pick); else s.unchecked.add(t.dataset.pick);
      const p = s.picks.find((x) => x.id === t.dataset.pick);
      if (p && d.checks) { await d.checks.set(s.payDate, "off", p.key, t.checked); d.onChecks?.(); }
    }
    else if (t.id === "pay-date") { const v = t.value.replace(/-/g, ""); if (/^\d{8}$/.test(v)) { s.payDate = v; s.unchecked.clear(); } }
    else if (t.id === "pay-book") {
      const f = t.files?.[0];
      if (!f) return;
      try { s.book = { name: f.name, book: readAccountBook(decodeText(await f.arrayBuffer())) }; s.bookError = ""; }
      catch (err) { s.book = null; s.bookError = err instanceof AccountFileError ? err.message : `계좌 파일을 읽지 못했습니다(${(err as Error).message ?? err}).`; }
    } else return;
    refresh();
  });
  el.addEventListener("click", async (e) => {
    if ((e.target as HTMLElement).id !== "pay-make" || !s.book) return;
    const { lines } = buildTransfer(s.picks.filter((p) => !s.unchecked.has(p.id)), s.book.book);
    if (!lines.length) return;
    const now = new Date();
    const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium" }).format(now).replace(/\D/g, "").slice(8, 14);
    const file = `shinhan-transfer_${s.payDate}_${stamp}.xlsx`;   // 한글 이름은 크롬이 blob 내려받기에서 "download"로 바꾸는 일이 있어 영문
    const blob = new Blob([textSheetXlsx(SHEET, [HEADER, ...fileRows(lines)]) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: file });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    const entry = { madeAt: now.toISOString(), payDate: s.payDate, file, items: logItems(lines) };
    await addLog(d.backend, entry).catch(() => {});
    s.log = await readLog(d.backend).catch(() => s.log);
    d.onLog?.([entry]);   // 업무일지 후보(지급 건수·합계만)
    s.book = null;   // 계좌 원문을 메모리에서도 버린다(다시 만들려면 다시 고름)
    s.done = `${file} 내려받음 — ${lines.length}줄 ${won(lines.reduce((x, l) => x + l.amount, 0))}원. 신한 기업뱅킹 대량이체에서 불러오기 전에 금액·계좌를 한 번 더 확인하세요.`;
    el.innerHTML = renderTransfer(s);
  });
  readLog(d.backend).then((l) => { s.log = l; d.onLog?.(l); }).catch(() => {});
  return {
    /** 모은 자료가 바뀔 때마다 부른다. */
    show(c: Captures) { all = withPlanDirection(c); refresh(); },
  };
}

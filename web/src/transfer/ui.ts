// 「지급」 화면: 금요일 출금(자금계획 지급 줄)을 체크하고, 본인 버킷에 둔 거래처 계좌로 신한 대량이체 파일을 내려받는다.
// 계좌가 없거나 여러 계좌로 나눠야 하면 이 화면에서 바로 넣는다(사용자 요청 2026-12-01). 거래처는 거래처코드로만 잇는다.
// 계좌번호는 입력 칸 말고는 끝 4자리만 보인다. 계좌는 서버(버킷)에만 두고 브라우저 저장소에는 남기지 않는다.
import { failed } from "../failNote";
import { withPlanDirection } from "../calc/plandir";
import { pageTable } from "../secTabs";
import { tradeKey } from "../calc/keys";
import type { Captures, Backend } from "../localstore";
import type { RawRow } from "../calc/journal";
import { dataParts, receivedAt } from "../profile";
import { ftAttrs, ftMount, ftSort, ftWrap, type FtState } from "../report/filterTable";
import { AccountFileError, readAccountBook } from "./accounts";
import { decodeText } from "../upload/csv";
import { AccountChanged, addAccount, bookOf, editAccount, importBook, live, removeAccount, setMain, type AccountsFile, type SavedAccount } from "./book";
import { makeAccountStore, type AccountStore } from "./accountStore";
import { accountWarnings, kstMmDd } from "./warn";
import { BANK_CODES, HEADER, SHEET, MAX_BYTES, acctDigits, acctNumberOk, bankCode, bankNear, holderOk } from "./bank";
import { payDayFrom } from "../calc/bizday";
import { buildTransfer, fileRows, maskNumber, payoutsOn, type Blocked, type Splits, type TransferLine, type TransferPick } from "./build";
import { addLog, logItems, readLog, repeats, type LogEntry } from "./history";
import { TRANSFER_SPLITS, readSavedSplits, splitsOn, saveSplits, type SavedSplits } from "./splits";
import { textSheetXlsx } from "./xlsx";
import { payoutOff, unmatchedPayouts } from "../payouts/keys";
import type { PayoutCheckStore } from "../payouts/checks";
import { seoulClock, toIso } from "../calc/util";
import { amt, cnt, isBlank, parseLooseAmount, wonT } from "../calc/money";

import { escapeValue as esc } from "../escape";
const isoDay = toIso;

/** 저장 전에 넣던 값(메모리에만). 화면을 다시 그려도 이 값으로 칸을 채운다. rows = 나누기 줄. */
export interface Draft { fields: Record<string, string>; rows?: { id: string; amount: string }[] }
/** 열린 입력 칸: 계좌 넣기(거래처코드) · 고치기(계좌 id) · 나누기(거래처코드). 넣던 값은 칸을 닫거나 새로 열면 함께 없어진다. */
export type Open = { draft?: Draft } & (
  | { kind: "add"; key: string; code: string; name: string; back?: "split" }
  | { kind: "edit"; id: string; was: SavedAccount; where: "result" | "list" }
  | { kind: "split"; key: string });

export interface TransferState {
  payDate: string;
  picks: TransferPick[];
  unreadable: number;
  planAt: string | null;
  unchecked: Set<string>;
  /** 저장된 계좌(서버). null = 아직 못 읽음. */
  accounts: AccountsFile | null;
  accError: string;
  splits: Splits;
  open: Open | null;
  formError: string;
  /** 지우기를 한 번 누른 계좌(한 번 더 누르면 지움). */
  confirmDel: string;
  log: LogEntry[];
  now: string;
  done: string;
  review?: string;
  /** 오른쪽 칸에서 보는 것: 파일에 넣을 줄 · 못 넣은 건 · 저장된 계좌. */
  tab?: PayTab;
  /** 이번 파일에서 뺀 거래처코드(tradeKey). 금요일 출금 체크와 따로 — 파일을 나눠 만들 때만 쓴다. 지급일을 바꾸면 비운다. */
  skip?: Set<string>;
}
export type PayTab = "put" | "no" | "saved";

export function renderTransfer(s: TransferState): string {
  const on = s.picks.filter((p) => !s.unchecked.has(p.id));
  const total = on.reduce((a, p) => a + p.amount, 0);
  const list = s.picks.length
    ? `<table class="pay-list"><thead><tr><th class="chk"><span class="vh">체크</span></th><th>거래처 · 자금항목</th><th>거래처코드</th><th class="n">금액(원)</th></tr></thead><tbody>${s.picks.map((p) =>
      `<tr><td class="chk"><input type="checkbox" data-pick="${esc(p.id)}"${s.unchecked.has(p.id) ? "" : " checked"} aria-label="${esc(p.tradeName)} 이체"></td><td>${esc(p.tradeName || "(거래처 없음)")}<span class="sub">${esc(p.itemName)}</span></td><td>${esc(p.tradeCode) || `<span class="warn">없음</span>`}</td><td class="n">${amt(p.amount)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td></td><th colspan="2">체크한 ${cnt(on.length)}건</th><td class="n"><b>${amt(total)}</b></td></tr></tfoot></table>`
    : `<p class="meta">${isoDay(s.payDate)}에 나갈 자금계획 지급 행이 없습니다.${s.planAt ? "" : " 자금계획을 아직 수집하지 않았습니다."}</p>`;

  let result = "";
  if (s.accError) result = `<p class="tool-warn">거래처 계좌를 읽지 못했습니다(${esc(s.accError)}). <button type="button" class="tool-btn" data-act="reload">다시 읽기</button></p>`;
  else if (!s.accounts) result = `<p class="meta">거래처 계좌를 읽는 중…</p>`;
  else {
    const { lines, blocked } = on.length ? buildTransfer(on, bookOf(s.accounts), s.splits) : { lines: [], blocked: [] };
    result = renderResult(s, lines, blocked, repeats(s.log, lines, s.now));
  }

  return `<section class="tool transfer">
  <h2 class="vh">대량이체 파일(신한)</h2>
  ${s.unreadable ? `<p class="tool-warn">자금계획 ${cnt(s.unreadable)}줄은 날짜·금액을 읽지 못해 목록에 없습니다.</p>` : ""}
  ${s.review ? `<p class="tool-warn" role="alert">${esc(s.review)}</p>` : ""}
  ${s.done && s.accounts && !s.accError ? `<p class="meta pay-done" role="status">${esc(s.done)}</p>` : ""}
  <div class="pay-cols md-cols"><div class="pay-col"><div class="pay-lhead"><label class="pay-date">지급일 <input type="date" id="pay-date" value="${isoDay(s.payDate)}"></label><span class="count">${wonT(total)}</span></div>${list}</div>
  <div class="pay-col pay-right">${result}</div></div>
</section>`;
}

/** 열린 입력 칸이 있는 탭(그 칸이 보이게), 없으면 고른 탭. 넣을 줄이 없으면 못 넣은 건. */
export function payTab(s: TransferState, lines: TransferLine[], blocked: Blocked[]): PayTab {
  const o = s.open;
  if (o?.kind === "edit") return o.where === "list" ? "saved" : "no";
  if (o && blocked.some((b) => b.key === o.key)) return "no";
  if (o && lines.some((l) => l.key === o.key)) return "put";
  const t = s.tab ?? "put";
  if (t === "put" && !lines.length && blocked.length) return "no";
  if (t === "no" && !blocked.length && lines.length) return "put";
  return t;
}

const accLabel = (a: { bank: string; number: string; holder: string }) => `${esc(a.bank)} ${esc(maskNumber(a.number))}${a.holder ? ` · ${esc(a.holder)}` : ""}`;
const accsOf = (s: TransferState, key: string) => (s.accounts ? live(s.accounts).filter((a) => tradeKey(a.code) === key) : []);

function renderResult(s: TransferState, lines: TransferLine[], blocked: Blocked[], again: ReturnType<typeof repeats>): string {
  const cols = 5;
  const skip = s.skip ?? new Set<string>();
  const use = lines.filter((l) => !skip.has(l.key));
  const useSum = use.reduce((a, l) => a + l.amount, 0);
  const keys = [...new Set(lines.map((l) => l.key))];
  const formRow = (match: boolean) => (match ? `<tr class="pay-form-row"><td colspan="${cols}">${renderForm(s)}</td></tr>` : "");
  const isOpen = (k: string) => (s.open?.kind === "split" || s.open?.kind === "add") && s.open.key === k;
  const tab = payTab(s, lines, blocked);
  // 45일 안에 만든 파일에 이미 담긴 지급: 목록으로 따로 늘어놓지 않고 그 줄에 표시(두 번 보내지 않게).
  const sent = new Map(again.map((r) => [r.sig, r]));
  const sentTag = (l: TransferLine) => {
    const hit = l.picks.map((p) => sent.get(p.sig)).find(Boolean);
    return hit ? `<span class="sub warn" title="${esc(hit.file)}">${esc(kstMmDd(hit.madeAt))} 만든 파일에 있음</span>` : "";
  };
  // 계좌 확인 필요(은행별 자릿수·30일 안에 바뀜·다른 거래처와 같은 계좌): 파일에서 빼지 않고 그 행에 표시만(사용자 카드 2026-12-16).
  const warnTag = (id?: string) => warnSpan(s, s.accounts?.accounts.find((x) => x.id === id));
  const seen = new Set<string>();
  const allOn = keys.every((k) => !skip.has(k));
  const put = lines.length ? `<table class="pay-out pay-put"><thead><tr><th class="chk"><input type="checkbox" data-use-all${allOn ? " checked" : ""} aria-label="이번 파일에 모두 입력"></th><th>거래처</th><th>은행 · 계좌 · 예금주</th><th class="n">금액(원)</th><th><span class="vh">할 일</span></th></tr></thead><tbody>${lines.map((l) => {
    const last = !lines.some((x, i) => x.key === l.key && i > lines.indexOf(l));
    const first = !seen.has(l.key);
    seen.add(l.key);
    const tag = l.part ? `<span class="sub">나눔 ${l.part[0]}/${l.part[1]}</span>` : l.picks.length > 1 ? `<span class="sub">${cnt(l.picks.length)}건 합침</span>` : "";
    const act = first ? `<button type="button" class="link-btn" data-act="split" data-key="${esc(l.key)}">${l.part ? "나누기 수정" : "나누기"}</button>` : "";
    const box = first ? `<input type="checkbox" data-use="${esc(l.key)}"${skip.has(l.key) ? "" : " checked"} aria-label="${esc(l.tradeName)} 이번 파일에 넣기">` : "";
    return `<tr${skip.has(l.key) ? ` class="pay-off"` : ""}><td class="chk">${box}</td><td>${esc(l.tradeName)}${tag}${first ? sentTag(l) : ""}${warnTag(l.accountId)}</td><td title="${accLabel({ bank: l.bankName, number: l.number, holder: l.holder })}">${accLabel({ bank: l.bankName, number: l.number, holder: l.holder })}</td><td class="n">${amt(l.amount)}</td><td class="act">${act}</td></tr>${last ? formRow(isOpen(l.key)) : ""}`;
  }).join("")}</tbody></table>` : `<p class="meta">반영할 행이 없습니다.</p>`;

  const no = blocked.length ? `<table class="pay-out pay-no"><thead><tr><th>거래처</th><th>이유</th><th class="n">금액(원)</th><th><span class="vh">할 일</span></th></tr></thead><tbody>${blocked.map((b) => {
    const act = blockAction(b);
    const open = b.kind === "bad" ? s.open?.kind === "edit" && s.open.where === "result" && s.open.id === b.accountId : isOpen(b.key);
    return `<tr><td>${esc(b.tradeName || "(거래처 없음)")}${b.tradeCode ? `<span class="sub">${esc(b.tradeCode)}</span>` : ""}</td><td>${esc(b.reason)}</td><td class="n">${amt(b.amount)}</td><td class="act">${act}</td></tr>${formRow(!!b.key && open)}`;
  }).join("")}</tbody></table>` : `<p class="meta">못 반영한 건이 없습니다.</p>`;

  const accN = s.accounts ? new Set(live(s.accounts).map((a) => tradeKey(a.code))).size : 0;
  const bsum = blocked.reduce((a, b) => a + b.amount, 0);
  const sentKeys = [...new Set(lines.filter((l) => l.picks.some((p) => sent.has(p.sig))).map((l) => l.key))];
  const tb = (t: PayTab, label: string, cls = "") => `<button type="button" role="tab" data-pay-tab="${t}"${cls ? ` class="${cls}"` : ""} aria-pressed="${tab === t}" aria-selected="${tab === t}">${label}</button>`;
  const tabs = `<div class="stabs pay-tabs no-print" role="tablist">${tb("put", `파일 반영 ${use.length < lines.length ? `${use.length}/${lines.length}` : lines.length}행 · ${wonT(useSum)}`)}${tb("no", `미반영 ${cnt(blocked.length)}건${blocked.length ? ` · ${wonT(bsum)}` : ""}`, blocked.length ? "warn" : "")}${tb("saved", `저장된 계좌 ${cnt(accN)}곳`)}
  ${tab === "put" && sentKeys.length && sentKeys.some((k) => !skip.has(k)) ? `<button type="button" class="link-btn pay-skip-sent" data-act="skip-sent" data-keys="${esc(sentKeys.join("\u001f"))}">만든 파일에 있는 ${cnt(sentKeys.length)}행 제외</button>` : ""}<button type="button" class="tool-btn is-main pay-make" id="pay-make"${use.length ? "" : " disabled"}>${s.review ? "확인 후 이체 파일 만들기" : "이체 파일 만들기"}${use.length ? ` (${cnt(use.length)}행)` : ""}</button></div>`;
  const body = tab === "put" ? put : tab === "no" ? no + (accN ? "" : renderSaved(s)) : renderSaved(s);
  return `<div class="pay-result">${tabs}${body}</div>`;
}

function blockAction(b: Blocked): string {
  const k = `data-key="${esc(b.key)}"`;
  switch (b.kind) {
    case "noAccount": return `<button type="button" class="tool-btn is-small" data-act="add" ${k} data-code="${esc(b.tradeCode)}" data-name="${esc(b.tradeName)}">계좌 입력</button>`;
    case "choose": case "split": return `<button type="button" class="tool-btn is-small" data-act="split" ${k}>나누기·선택</button>`;
    case "bad": return b.accountId ? `<button type="button" class="tool-btn is-small" data-act="edit" data-id="${esc(b.accountId)}" data-where="result">계좌 수정</button>` : "";
    case "noCode": return `<span class="meta">위하고에서 거래처 입력</span>`;
    default: return "";
  }
}

const BANKS = Object.keys(BANK_CODES);
const bankList = `<datalist id="pay-banks">${BANKS.map((b) => `<option value="${esc(b)}">`).join("")}</datalist>`;

function renderForm(s: TransferState): string {
  const o = s.open;
  if (!o || !s.accounts) return "";
  const d = o.draft, val = (k: string, was = "") => ` value="${esc(d?.fields[k] ?? was)}"`;
  const err = s.formError ? `<p class="tool-warn" role="alert">${esc(s.formError)}</p>` : "";
  if (o.kind === "add") {
    const others = accsOf(s, o.key).length;
    return `<form class="pay-form" data-form="add">
  <p class="pay-form-head"><b>${esc(o.name || "거래처")}</b> <span class="meta">거래처코드 ${esc(o.code)} · 계좌 넣기</span></p>
  <div class="pay-fields">
    <label>은행<input name="bank" list="pay-banks" autocomplete="off" required placeholder="예: 신한"${val("bank")}></label>
    <label>계좌번호<input name="number" inputmode="numeric" autocomplete="off" required placeholder="숫자만(- 있어도 됨)"${val("number")}></label>
    <label>예금주(고객관리성명, 안 넣어도 됨)<input name="holder" autocomplete="off"${val("holder")}></label>
  </div>${bankList}
  ${others ? `<label class="pay-check"><input type="checkbox" name="main"${d?.fields.main ? " checked" : ""}> 이 계좌를 기본으로</label>` : ""}
  ${err}
  <div class="tool-row"><button type="submit" class="tool-btn is-main">저장</button><button type="button" class="tool-btn" data-act="${o.back === "split" ? "split" : "close"}" data-key="${esc(o.key)}">취소</button></div>
</form>`;
  }
  if (o.kind === "edit") {
    const a = s.accounts.accounts.find((x) => x.id === o.id);
    if (!a) return "";
    return `<form class="pay-form" data-form="edit">
  <p class="pay-form-head"><b>${esc(a.name || "거래처")}</b> <span class="meta">거래처코드 ${esc(a.code)} · 계좌 수정</span></p>
  <div class="pay-fields">
    <label>은행<input name="bank" list="pay-banks" autocomplete="off" required${val("bank", a.bank)}></label>
    <label>계좌번호<input name="number" inputmode="numeric" autocomplete="off" placeholder="${esc(maskNumber(a.number))} — 바꿀 때만 입력"${val("number")}></label>
    <label>예금주(고객관리성명, 안 넣어도 됨)<input name="holder" autocomplete="off"${val("holder", a.holder)}></label>
  </div>${bankList}
  ${err}
  <div class="tool-row"><button type="submit" class="tool-btn is-main">저장</button><button type="button" class="tool-btn" data-act="close">취소</button></div>
</form>`;
  }
  // 나누기: 줄마다 계좌와 금액. 같은 계좌를 여러 줄 골라 여러 번 보낼 수도 있다(2026-12-01 사용자). 합계가 지급액과 같아야 파일에 넣는다.
  const accs = accsOf(s, o.key);
  const need = sumFor(s, o.key);
  const cur = s.splits.get(o.key) ?? [];
  const rows = cur.length ? cur : accs.length > 1 ? accs.map((a) => ({ id: a.id, amount: 0 })) : accs.map((a) => ({ id: a.id, amount: 0 })).concat(accs.map((a) => ({ id: a.id, amount: 0 })));
  const given = d?.rows ? givenOf(d.rows) : cur.reduce((a, b) => a + b.amount, 0);
  const one = accs[0];
  const mains = accs.length > 1 ? `<p class="pay-mains meta">기본 계좌: ${accs.map((a) => a.main ? `${accLabel(a)} <span class="pay-main">기본</span>` : `<button type="button" class="link-btn" data-act="main" data-id="${esc(a.id)}">${accLabel(a)}을 기본으로</button>`).join(" · ")}</p>` : "";
  return `<form class="pay-form" data-form="split" data-need="${need}">
  <p class="pay-form-head"><b>${esc(one?.name || "거래처")}</b> <span class="meta">지급액 ${wonT(need)}을 나눠 보내기(다른 계좌로, 또는 같은 계좌에 여러 번)</span></p>
  <table class="pay-split"><tbody>${(d?.rows ?? rows).map((r) => splitRow(accs, r.id, r.amount)).join("")}</tbody></table>
  <div class="tool-row pay-split-tools"><button type="button" class="tool-btn is-small" data-act="addrow">행 추가</button><span class="pay-even"><label>첫 행 계좌로 <input name="times" inputmode="numeric" autocomplete="off" placeholder="2" aria-label="몇 번에 나눌지"${val("times")}> 번</label><button type="button" class="tool-btn is-small" data-act="even">같은 금액으로 나누기</button></span></div>
  <p class="pay-left meta" aria-live="polite">${leftText(need, given)}</p>
  ${mains}
  ${err}
  <div class="tool-row"><button type="submit" class="tool-btn is-main">나누기 적용</button>${cur.length ? `<button type="button" class="tool-btn" data-act="unsplit" data-key="${esc(o.key)}">나누지 않기</button>` : ""}<button type="button" class="tool-btn" data-act="add" data-key="${esc(o.key)}" data-code="${esc(one?.code ?? "")}" data-name="${esc(one?.name ?? "")}" data-back="split">계좌 더하기</button><button type="button" class="tool-btn" data-act="close">닫기</button></div>
</form>`;
}

/** 나누기 한 줄: 계좌 고르기 + 금액 + 빼기. amount 가 글이면 넣던 그대로. */
export function splitRow(accs: SavedAccount[], id: string, amount: number | string): string {
  const opts = accs.map((a) => `<option value="${esc(a.id)}"${a.id === id ? " selected" : ""}>${esc(a.bank)} ${esc(maskNumber(a.number))}${a.holder ? ` · ${esc(a.holder)}` : ""}${a.main ? " (기본)" : ""}</option>`).join("");
  // 고른 계좌가 없어졌으면(다른 기기에서 지움) 첫 계좌로 말없이 옮기지 않고 다시 고르게 한다.
  const gone = accs.some((a) => a.id === id) ? "" : `<option value="" selected>계좌 다시 선택</option>`;
  return `<tr><td><label><span class="vh">계좌</span><select data-split-acc>${gone}${opts}</select></label></td><td class="n"><label><span class="vh">금액</span><input data-split inputmode="numeric" autocomplete="off" value="${typeof amount === "string" ? esc(amount) : amount ? amt(amount) : ""}" placeholder="0"></label></td><td class="act"><button type="button" class="link-btn" data-act="delrow">빼기</button></td></tr>`;
}

/** n번에 같은 금액: 원 단위로 나누고 남는 원은 첫 줄에. */
export function evenParts(need: number, n: number): number[] {
  const each = Math.floor(need / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? need - each * (n - 1) : each));
}

/** 넣던 나누기 금액의 합(못 읽는 금액은 0). */
const givenOf = (rows: { amount: string }[]) => rows.reduce((a, r) => a + (parseWon(r.amount) || 0), 0);

const leftText = (need: number, given: number) =>
  given === need ? `나눈 합계 ${wonT(given)} — 지급액과 같습니다.` : `나눈 합계 ${wonT(given)} · 남은 금액 <b>${wonT(need - given)}</b>`;

/** 체크한 지급 중 그 거래처코드의 합계. */
function sumFor(s: TransferState, key: string) {
  return s.picks.filter((p) => !s.unchecked.has(p.id) && tradeKey(p.tradeCode) === key).reduce((a, p) => a + p.amount, 0);
}

/** 계좌 확인 필요 사유(warn.ts)를 그 행에 붙일 글. 없으면 빈칸. */
function warnSpan(s: TransferState, a?: SavedAccount): string {
  const w = a && s.accounts ? accountWarnings(a, s.accounts.accounts, s.now) : [];
  return w.length ? `<span class="sub warn">확인 필요: ${esc(w.join(" · "))}</span>` : "";
}

function renderSaved(s: TransferState): string {
  const accs = live(s.accounts!).sort((a, b) => a.code.localeCompare(b.code, "ko", { numeric: true }) || Number(!!b.main) - Number(!!a.main));
  const importBtn = `<label class="tool-btn">예전 거래처계좌.csv 한 번 가져오기<input type="file" id="pay-import" accept=".csv,text/csv"></label>`;
  if (!accs.length) {
    return `<div class="pay-saved is-empty"><p class="meta">아직 없습니다. 「못 반영한 건」에서 계좌를 넣거나 예전 파일을 한 번 가져오세요.</p><div class="tool-row">${importBtn}</div></div>`;
  }
  const row = (a: SavedAccount) => {
    const editing = s.open?.kind === "edit" && s.open.where === "list" && s.open.id === a.id;
    const del = s.confirmDel === a.id ? `<button type="button" class="tool-btn is-small is-danger" data-act="del" data-id="${esc(a.id)}">정말 지우기</button>` : `<button type="button" class="tool-btn is-small" data-act="del" data-id="${esc(a.id)}">삭제</button>`;
    return `<tr${ftAttrs({ q: `${a.code} ${a.name} ${a.bank} ${a.holder}`, s: { code: a.code, name: a.name } })}><td data-l="거래처코드">${esc(a.code)}</td><td data-l="거래처">${esc(a.name)}${a.main && accsOf(s, tradeKey(a.code)).length > 1 ? ` <span class="pay-main">기본</span>` : ""}</td><td data-l="은행·계좌">${esc(a.bank)} ${esc(maskNumber(a.number))}${warnSpan(s, a)}</td><td data-l="예금주">${esc(a.holder)}</td><td class="act"><button type="button" class="tool-btn is-small" data-act="edit" data-id="${esc(a.id)}" data-where="list">수정</button>${del}</td></tr>${editing ? `<tr class="ft-sub pay-form-row"><td colspan="5">${renderForm(s)}</td></tr>` : ""}`;
  };
  const table = `<table><thead><tr><th>${ftSort("거래처코드", "code", 1)}</th><th>${ftSort("거래처", "name", 1)}</th><th>은행·계좌</th><th>예금주</th><th><span class="vh">할 일</span></th></tr></thead><tbody>${accs.map(row).join("")}</tbody></table>`;
  const codes = new Set(accs.map((a) => tradeKey(a.code))).size;
  return `<div class="pay-saved"><div class="tool-row pay-saved-head"><span class="meta">${cnt(codes)}곳 · 계좌 ${cnt(accs.length)}개 · 계좌번호는 끝 4자리만</span>${importBtn}</div>
  ${ftWrap("pay-accounts", { find: "거래처코드·거래처·예금주", limit: 30, stack: true }, table)}
</div>`;
}

/** 입력한 계좌 칸 검사(이체 파일이 받는 모양). 문제면 까닭. */
export function checkInput(bank: string, number: string, holder: string, needNumber: boolean): string {
  const n = acctDigits(number);
  if (!bankCode(bank)) {
    const near = bankNear(bank);
    return `은행 「${bank || "빈칸"}」의 코드를 모릅니다. ${near.length ? `${near.join(" 또는 ")} 중에 맞는 이름으로 입력해 주세요.` : "목록에서 골라 주세요."}`;
  }
  if (needNumber || number.trim()) {
    const other = n.match(/\D+/)?.[0];
    if (!n) return "계좌번호를 입력해 주세요.";
    if (other) return `계좌번호에 숫자가 아닌 「${other}」 글자가 있습니다. 계좌번호만 입력해 주세요.`;
    if (!acctNumberOk(n)) return `계좌번호가 ${n.length}자리입니다. 숫자 ${MAX_BYTES.account}자리 이하로 입력해 주세요.`;
  }
  if (holder.trim() && !holderOk(holder.trim())) return "예금주는 한글 10자(영문 20자) 이하, 특수문자 없이 입력해 주세요.";
  return "";
}

/** 나눠 보낼 금액 칸: 빈 칸은 0, 원 단위 정수만(못 읽으면 NaN → 입력 오류). */
const parseWon = (t: string) => { if (isBlank(t)) return 0; const v = parseLooseAmount(t); return v !== null && Number.isInteger(v) ? v : NaN; };

/** 자금계획 상세 조각과 가장 늦게 받은 때. */
function planParts(all: Captures): { parts: Record<string, { rows: RawRow[] }>; at: string | null } {
  const ps = Object.fromEntries(dataParts(all.wehago_plan_detail));
  return { parts: ps as Record<string, { rows: RawRow[] }>, at: receivedAt(all.wehago_plan_detail) || null };
}

/** checks: 본인 확인표·대표 보고와 같은 금요일 출금 체크. onChecks: 여기서 체크를 바꾼 뒤(저장 끝) 다른 화면을 다시 그리게 부른다. accounts: 거래처 계좌 저장소(기본 /api/accounts). */
export function mountTransfer(el: HTMLElement, d: { backend: Backend; today: () => string; onLog?: (l: LogEntry[]) => void; checks?: PayoutCheckStore; onChecks?: () => void; accounts?: AccountStore }) {
  const store = d.accounts ?? makeAccountStore();
  let all: Captures = {};
  const s: TransferState = { payDate: payDayFrom(d.today()), picks: [], unreadable: 0, planAt: null, unchecked: new Set(), accounts: null, accError: "",
    splits: new Map(), open: null, formError: "", confirmDel: "", log: [], now: new Date().toISOString(), done: "" };
  const ftStates = new Map<string, FtState>();
  const ft = ftMount(el, ftStates);
  // 나누기는 지급일마다 저장해 다시 열거나 새로고침해도, 파일을 만든 뒤에도 그대로 둔다(splits.ts).
  // 나누기를 못 읽었으면(splitsOk=false) 파일을 만들지 않는다: 나눈 계좌 대신 기본 계좌에 전액이 들어간다(코덱스 검토 계산 H03).
  let saved: SavedSplits = {}, splitsOk = false;
  const readSplits = async () => {
    try { saved = readSavedSplits(await d.backend.get(TRANSFER_SPLITS)); s.splits = splitsOn(saved, s.payDate); splitsOk = true; }
    catch (e) { splitsOk = false; failed("나눠 보내기 설정을 읽지 못했습니다")(e); }
  };
  const splitsReady = readSplits();
  const keepSplits = async () => {
    try { saved = await saveSplits(d.backend, s.payDate, s.splits, d.today()); splitsOk = true; }
    catch { /* 못 읽어 저장하지 않음(알림은 saveSplits 가 띄움) */ }
  };
  const formInputs = () => Array.from(el.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".pay-form input, .pay-form select"));
  /** 나누기 칸에 지금 적힌 줄(계좌 id · 적은 그대로의 금액). */
  const splitRowsOf = (form: HTMLFormElement) => Array.from(form.querySelectorAll<HTMLTableRowElement>(".pay-split tr")).map((tr) => ({
    id: tr.querySelector<HTMLSelectElement>("select[data-split-acc]")!.value, amount: tr.querySelector<HTMLInputElement>("input[data-split]")!.value }));
  /** 넣던 값을 상태에 옮긴다(다시 그릴 때 renderForm 이 그 값으로 칸을 채움). 넣거나 줄을 바꿀 때마다 부른다. */
  const keepDraft = (form: HTMLFormElement) => {
    if (!s.open) return;
    const fields: Record<string, string> = {};
    form.querySelectorAll<HTMLInputElement>("input[name]").forEach((i) => { fields[i.name] = i.type === "checkbox" ? (i.checked ? "on" : "") : i.value; });
    s.open.draft = { fields, ...(s.open.kind === "split" ? { rows: splitRowsOf(form) } : {}) };
  };
  let drawnOpen: Open | null = null;
  const draw = () => {
    // 입력 중인 칸이 다시 그려져도 자리를 잃지 않게 스크롤과 커서는 그대로 둔다(커서를 잃으면 이어 친 숫자가 메뉴 단축키가 됨).
    const y = scrollY;
    const was = s.open && s.open === drawnOpen ? formInputs().findIndex((i) => i === document.activeElement) : -1;
    const from = was >= 0 ? formInputs()[was]! : null;
    const caret = from?.matches("input:not([type=checkbox])") ? [(from as HTMLInputElement).selectionStart, (from as HTMLInputElement).selectionEnd] as const : null;
    el.innerHTML = renderTransfer(s);
    drawnOpen = s.open;
    ft.applyAll();
    // PC: 고를 줄(왼쪽)과 파일에 넣을 줄(오른쪽)을 화면 높이에 맞춘 쪽으로. 다시 그려도 보던 쪽을 기억한다. 휴대폰은 그대로(페이지 흐름).
    if (typeof matchMedia === "function" && matchMedia("(min-width: 1100px)").matches) {
      pageTable(el.querySelector<HTMLTableElement>("table.pay-list"), 15, { key: "pay-list" });
      pageTable(el.querySelector<HTMLTableElement>(".pay-result > table.pay-out"), 15, { key: `pay-out-${el.querySelector<HTMLElement>("[data-pay-tab][aria-pressed=true]")?.dataset.payTab ?? ""}` });
    }
    const to = was >= 0 ? formInputs()[was] : undefined;
    to?.focus({ preventScroll: true });
    if (caret && to) (to as HTMLInputElement).setSelectionRange(...caret);
    scrollTo({ top: y });
  };
  const excluded = (picks: TransferPick[]) => {
    if (!d.checks) return s.unchecked;
    const off = d.checks.off(s.payDate);
    return new Set(picks.filter(p => payoutOff(off, p.key, p.legacy)).map(p => p.id));
  };
  const refresh = () => {
    const { parts, at } = planParts(all);
    const r = payoutsOn(parts, s.payDate);
    Object.assign(s, { picks: r.picks, unreadable: r.unreadable, planAt: at, now: new Date().toISOString() });
    s.unchecked = excluded(r.picks);
    s.review = "";
    draw();
  };
  const load = async () => {
    s.accError = "";
    try { s.accounts = await store.load(); } catch (e) { s.accError = (e as Error).message; }
    draw();
  };
  /** 입력 칸 아래에 까닭만 보인다(다시 그리지 않아 넣은 값이 지워지지 않게). */
  const formError = (msg: string) => {
    s.formError = msg;
    const f = el.querySelector<HTMLFormElement>(".pay-form");
    if (!f) { draw(); return; }
    let p = f.querySelector<HTMLElement>("[role=alert]");
    if (!p) { p = Object.assign(document.createElement("p"), { className: "tool-warn" }); p.setAttribute("role", "alert"); Array.from(f.querySelectorAll(".tool-row")).pop()!.before(p); }
    p.textContent = msg;
  };
  /** 고치는 일(change)을 저장소에 넘긴다(저장소가 최신 판에 적용). 실패하면 고치기 전 그대로 두고 입력 칸에 알린다. */
  const commit = async (change: (cur: AccountsFile) => AccountsFile, msg: string, keepOpen = false) => {
    try {
      const r = await store.save(change);
      s.accounts = r.file;
      if (!keepOpen) s.open = null;
      s.formError = ""; s.confirmDel = "";
      s.done = r.merged ? `${msg} 다른 기기에서 고친 것과 합쳐 저장했습니다.` : msg;
      draw();
      return true;
    } catch (e) {
      if (s.accounts) s.accounts = store.current();   // 다른 기기가 먼저 고쳤으면 저장소는 그 판을 받아 두었다: 칸을 닫으면 바뀐 계좌가 보인다
      formError(e instanceof AccountChanged ? `저장하지 못했습니다. ${e.message}` : `저장하지 못했습니다(${(e as Error).message}). 다시 눌러 주세요.`);
      if (!el.querySelector(".pay-form")) { s.done = s.formError; draw(); }
      return false;
    }
  };
  const nowIso = () => new Date().toISOString();

  let pendingChecks = 0;
  el.addEventListener("change", async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.use !== undefined || t.hasAttribute("data-use-all")) {
      s.review = "";
      const sk = (s.skip ??= new Set());
      if (t.hasAttribute("data-use-all")) { sk.clear(); if (!t.checked) el.querySelectorAll<HTMLInputElement>("input[data-use]").forEach((i) => sk.add(i.dataset.use!)); }
      else if (t.checked) sk.delete(t.dataset.use!); else sk.add(t.dataset.use!);
      draw();
      return;
    }
    if (t.dataset.pick) {
      if (t.checked) s.unchecked.delete(t.dataset.pick); else s.unchecked.add(t.dataset.pick);
      const p = s.picks.find((x) => x.id === t.dataset.pick);
      if (p && d.checks) {
        pendingChecks++;
        const group = p.legacy ? { legacy: p.legacy, keys: s.picks.filter(q => q.legacy === p.legacy).map(q => q.key) } : undefined;
        try { await d.checks.set(s.payDate, "off", p.key, t.checked, group); d.onChecks?.(); }
        catch { if (t.checked) s.unchecked.add(t.dataset.pick); else s.unchecked.delete(t.dataset.pick); t.checked = !t.checked; }   // 저장 못 함: 되돌림
        finally { pendingChecks--; }
      }
    }
    else if (t.id === "pay-date") { const v = t.value.replace(/-/g, ""); if (/^\d{8}$/.test(v)) { s.payDate = v; s.unchecked.clear(); s.skip = new Set(); s.splits = splitsOn(saved, v); s.open = null; } }
    else if (t.id === "pay-import") {
      const f = t.files?.[0];
      if (!f || !s.accounts) return;
      try {
        const book = readAccountBook(decodeText(await f.arrayBuffer()));
        const r = importBook(s.accounts, book, nowIso());
        if (!r.added) { s.done = `가져올 새 거래처가 없습니다(이미 저장된 ${cnt(r.skipped)}곳 건너뜀${book.noCode ? `, 거래처코드 없는 ${cnt(book.noCode)}줄 안 씀` : ""}).`; draw(); return; }
        await commit((cur) => importBook(cur, book, nowIso()).file, `예전 계좌 파일에서 ${cnt(r.added)}곳을 가져왔습니다${r.skipped ? `(이미 있는 ${cnt(r.skipped)}곳 건너뜀)` : ""}${book.noCode ? `. 거래처코드 없는 ${cnt(book.noCode)}줄은 안 씀` : ""}.`);
      } catch (err) { s.done = err instanceof AccountFileError ? err.message : `계좌 파일을 읽지 못했습니다(${(err as Error).message ?? err}).`; draw(); }
      return;
    } else return;
    s.done = "";
    refresh();
  });

  // 입력 칸: 넣는 대로 값을 상태에 두고 지난 알림을 지운다. 나누기 금액은 남은 금액만 고친다(다시 그리지 않아 입력이 끊기지 않게).
  el.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement, form = t.closest<HTMLFormElement>("form.pay-form");
    if (!form) return;
    if (t.hasAttribute("data-split")) showLeft(form);
    edited(form);
  });
  const edited = (form: HTMLFormElement) => {
    keepDraft(form);
    s.formError = ""; form.querySelector("[role=alert]")?.remove();   // 고치는 중이면 지난 알림은 지운다
  };
  const showLeft = (form: HTMLFormElement) => {
    form.querySelector(".pay-left")!.innerHTML = leftText(Number(form.dataset.need), givenOf(splitRowsOf(form)));
  };

  el.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const f = new FormData(form), v = (k: string) => String(f.get(k) ?? "");
    const o = s.open;
    if (!o || !s.accounts) return;
    if (o.kind === "add") {
      const why = checkInput(v("bank"), v("number"), v("holder"), true);
      if (why) { formError(why); return; }
      const input = { code: o.code, name: o.name, bank: bankName(v("bank")), number: v("number"), holder: v("holder"), main: f.get("main") === "on" };
      const back = o.back === "split" ? o.key : "";
      if (await commit((cur) => addAccount(cur, input, nowIso()).file, `${o.name || o.code} 계좌를 저장했습니다.`) && back) { s.open = { kind: "split", key: back }; draw(); }
    } else if (o.kind === "edit") {
      const why = checkInput(v("bank"), v("number"), v("holder"), false);
      if (why) { formError(why); return; }
      await commit((cur) => editAccount(cur, o.was, { bank: bankName(v("bank")), number: v("number"), holder: v("holder") }, nowIso()), "계좌를 수정했습니다.");
    } else {
      const need = Number(form.dataset.need);
      const parts = splitRowsOf(form).map((r) => ({ id: r.id, amount: parseWon(r.amount) }));
      if (parts.some((p) => Number.isNaN(p.amount) || p.amount < 0)) { formError("금액은 0 이상 원 단위 숫자로 입력해 주세요."); return; }
      const use = parts.filter((p) => p.amount > 0);
      if (use.some((p) => !p.id)) { formError("지워진 계좌가 있습니다. 「계좌 다시 선택」 행의 계좌를 골라 주세요."); return; }
      const sum = use.reduce((a, p) => a + p.amount, 0);
      if (sum !== need) { formError(`나눈 합계 ${wonT(sum)}이 지급액 ${wonT(need)}과 다릅니다.`); return; }
      if (use.length === 1) {
        // 한 계좌에 전액이면 나누기가 아니라 그 계좌를 기본으로 쓰는 것.
        s.splits.delete(o.key);
        await keepSplits();
        await commit((cur) => setMain(cur, use[0]!.id, nowIso()), "그 계좌를 기본으로 정했습니다.");
        return;
      }
      s.splits.set(o.key, use);
      await keepSplits();
      s.open = null; s.formError = ""; s.done = `${cnt(use.length)}행으로 나눴습니다. 이 지급일에는 파일을 만든 뒤에도 그대로 남습니다.`;
      draw();
    }
  });

  el.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.id === "pay-make") return make();
    if (b.dataset.payTab) { s.tab = b.dataset.payTab as PayTab; s.open = null; s.formError = ""; s.confirmDel = ""; draw(); return; }
    const act = b.dataset.act;
    if (!act) return;
    // 나누기 줄 더하기·빼기·같은 금액: 다시 그리지 않고 그 칸만 고친다(넣던 값 유지).
    const sf = b.closest<HTMLFormElement>("form[data-form=split]");
    if (sf && s.open?.kind === "split" && (act === "addrow" || act === "delrow" || act === "even")) {
      const body = sf.querySelector("tbody")!, accs = accsOf(s, s.open.key);
      const firstAcc = body.querySelector<HTMLSelectElement>("select[data-split-acc]")?.value ?? (accs.find((a) => a.main) ?? accs[0])?.id ?? "";
      if (act === "addrow") body.insertAdjacentHTML("beforeend", splitRow(accs, firstAcc, 0));
      else if (act === "delrow") { if (body.rows.length > 1) b.closest("tr")!.remove(); }
      else {
        const n = Number(sf.querySelector<HTMLInputElement>("input[name=times]")!.value.trim());
        const need = Number(sf.dataset.need);
        if (!Number.isInteger(n) || n < 2 || n > 50 || n > need) { formError("몇 번에 나눌지 2~50 사이 숫자로 입력해 주세요."); return; }
        body.innerHTML = evenParts(need, n).map((a) => splitRow(accs, firstAcc, a)).join("");
      }
      showLeft(sf);
      edited(sf);
      return;
    }
    s.formError = "";
    if (act !== "del") s.confirmDel = "";
    if (act === "reload") return void load();
    if (act === "close") s.open = null;
    else if (act === "add") s.open = { kind: "add", key: b.dataset.key!, code: b.dataset.code ?? "", name: b.dataset.name ?? "", ...(b.dataset.back === "split" ? { back: "split" as const } : {}) };
    else if (act === "edit") {
      const was = s.accounts?.accounts.find((a) => a.id === b.dataset.id);
      if (!was) return;
      s.open = { kind: "edit", id: was.id, was, where: b.dataset.where === "list" ? "list" : "result" };
    }
    else if (act === "split") s.open = { kind: "split", key: b.dataset.key! };
    else if (act === "skip-sent") { const sk = (s.skip ??= new Set()); (b.dataset.keys ?? "").split("\u001f").filter(Boolean).forEach((k) => sk.add(k)); }
    else if (act === "unsplit") { s.splits.delete(b.dataset.key!); s.open = null; await keepSplits(); }
    else if (act === "main" && s.accounts) { await commit((cur) => setMain(cur, b.dataset.id!, nowIso()), "기본 계좌를 바꿨습니다.", true); return; }
    else if (act === "del" && s.accounts) {
      if (s.confirmDel !== b.dataset.id) { s.confirmDel = b.dataset.id!; draw(); return; }
      await commit((cur) => removeAccount(cur, b.dataset.id!, nowIso()), "계좌를 지웠습니다.");
      return;
    } else return;
    draw();
    el.querySelector<HTMLInputElement>(".pay-form input:not([type=checkbox])")?.focus({ preventScroll: true });
  });

  let making = false, reviewed = "";
  async function make() {
    if (!s.accounts || making || pendingChecks) return;
    making = true;
    try { await prepare(s.accounts); }
    finally { making = false; }
  }

  async function prepare(accounts: AccountsFile) {
    const before = s.picks, previous = s.unchecked, beforeDate = s.payDate;
    const retrySplit = !splitsOk;
    if (retrySplit) await readSplits();
    // 다른 탭이 바꾼 체크도 항상 저장소에서 다시 확인한다.
    try { await d.checks?.reload(); }
    catch {
      s.review = "";
      s.done = "금요일 출금 체크를 읽지 못해 파일을 만들지 않았습니다. 다시 시도해 주세요.";
      draw();
      return;
    }
    if (!splitsOk || beforeDate !== s.payDate || before !== s.picks || pendingChecks || accounts !== s.accounts) {
      s.review = "";
      s.done = "지급 목록과 나누기 설정을 다시 확인한 뒤 파일을 만들어 주세요.";
      draw();
      return;
    }
    const latest = excluded(before);
    const changed = before.filter(p => previous.has(p.id) !== latest.has(p.id));
    s.unchecked = latest;
    const lines = buildTransfer(before.filter(p => !latest.has(p.id)), bookOf(accounts), s.splits).lines.filter(l => !s.skip?.has(l.key));
    const unmatched = unmatchedPayouts(d.checks?.off(s.payDate) ?? new Set<string>(), before);
    const unclear = [...new Set(lines.flatMap(l => l.picks))].filter(p => p.ambiguous || unmatched.has(p.key));
    // 직전 확인 대상의 거래·분할이 바뀌면 새 대상에 다시 확인받는다.
    const signature = JSON.stringify([lines.map(l => [l.key, l.amount, l.accountId, l.picks.map(p => p.key)]), [...unmatched]]);
    if (changed.length || retrySplit || ((unclear.length || s.review) && (!s.review || reviewed !== signature))) {
      reviewed = signature;
      const details = changed.map(p => `${latest.has(p.id) ? "제외" : "추가"} ${p.tradeName || p.tradeCode} ${wonT(p.amount)}`);
      if (retrySplit) details.push("나눠 보내기 설정을 다시 불러왔습니다.");
      const groups = new Map<string, number>();
      for (const p of unclear) {
        const why = unmatched.has(p.key) ? "이전 제외 건과 대조 필요" : "같은 금액이라 구분하기 어려운 지급";
        const label = `${why} · ${p.tradeName} (${p.tradeCode}) ${wonT(p.amount)}`;
        groups.set(label, (groups.get(label) ?? 0) + 1);
      }
      for (const [label, n] of groups) details.push(n > 1 ? `${label} × ${cnt(n)}건` : label);
      if (!details.length) details.push("파일에 넣는 지급이 바뀌었습니다");
      const total = wonT(lines.reduce((sum, l) => sum + l.amount, 0));
      s.done = "";
      s.review = `파일 생성을 보류했습니다. ${details.join(" / ")}. 파일 합계 ${total} (${cnt(lines.length)}행). ${lines.length ? "지급 대상을 확인하고 다시 눌러 주세요." : "넣을 지급이 없습니다."}`;
      draw();
      if (changed.length) d.onChecks?.();
      return;
    }
    if (!lines.length) return;
    s.review = "";
    const now = new Date();
    const stamp = seoulClock(now).slice(11).replace(/:/g, "");   // 서울 HHMMSS
    const file = `shinhan-transfer_${s.payDate}_${stamp}.xlsx`;   // 한글 이름은 크롬이 blob 내려받기에서 "download"로 바꾸는 일이 있어 영문
    const blob = new Blob([textSheetXlsx(SHEET, [HEADER, ...fileRows(lines)]) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: file });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    const entry = { madeAt: now.toISOString(), payDate: s.payDate, file, items: logItems(lines) };
    await addLog(d.backend, entry).catch(failed("이체 파일 기록을 저장하지 못했습니다"));
    s.log = await readLog(d.backend).catch((e) => { failed("이체 파일 기록을 다시 읽지 못했습니다(「이미 만든 파일에 있음」 표시가 늦을 수 있음)")(e); return s.log; });
    d.onLog?.([entry]);   // 업무일지 후보(지급 건수·합계만)
    s.done = `${file} 내려받음 — ${cnt(lines.length)}행 ${wonT(lines.reduce((x, l) => x + l.amount, 0))}`;
    draw();
  }

  readLog(d.backend).then((l) => { s.log = l; d.onLog?.(l); }).catch(failed("이체 파일 기록을 읽지 못했습니다"));
  void splitsReady.then(load);
  return {
    /** 모은 자료가 바뀔 때마다 부른다. */
    show(c: Captures) { all = withPlanDirection(c); refresh(); },
    /** 클라우드에서 이체 파일 기록을 합친 뒤 다시 읽는다. */
    async reloadLog() { s.log = await readLog(d.backend).catch((e) => { failed("이체 파일 기록을 다시 읽지 못했습니다")(e); return s.log; }); draw(); },
    /** 클라우드에서 나누기를 합친 뒤 다시 읽는다. */
    async reloadSplits() { await readSplits(); draw(); },
  };
}

/** 넣은 은행 이름을 목록의 이름으로(별칭이면 목록 이름, 코드를 모르면 그대로). */
function bankName(t: string): string {
  const code = bankCode(t);
  if (!code) return t.trim();
  return BANKS.find((b) => BANK_CODES[b] === code) ?? t.trim();
}

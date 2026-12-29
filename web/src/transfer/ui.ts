// 「지급」 화면: 금요일 출금(자금계획 지급 줄)을 체크하고, 본인 버킷에 둔 거래처 계좌로 신한 대량이체 파일을 내려받는다.
// 그리기는 sheet.ts, 여기는 움직임과 저장. 계좌가 없거나 여러 계좌로 나눠야 하면 이 화면에서 바로 넣는다(사용자 요청 2026-12-01). 거래처는 거래처코드로만 잇는다.
// 계좌번호는 입력 칸 말고는 끝 4자리만 보인다. 계좌는 서버(버킷)에만 두고 브라우저 저장소에는 남기지 않는다.
import { downloadFile, XLSX_TYPE } from "../download";
import { failed } from "../failNote";
import { withPlanDirection } from "../calc/plandir";
import { tradeKey } from "../calc/keys";
import { planItemsOf } from "../calc/parts";
import type { Captures, Backend } from "../localstore";
import type { RawRow } from "../calc/journal";
import { dataParts, receivedAt } from "../profile";
import { ftMount, type FtState } from "../report/filterTable";
import { mountSheet } from "../report/sheet";
import type { PayInfo } from "../report/readiness";
import { AccountFileError, readAccountBook } from "./accounts";
import { decodeText } from "../upload/csv";
import { AccountChanged, addAccount, bookOf, editAccount, importBook, removeAccount, reviveAccount, setMain, type AccountsFile } from "./book";
import { makeAccountStore, type AccountStore } from "./accountStore";
import { BANK_CODES, HEADER, SHEET, MAX_BYTES, acctDigits, acctNumberOk, bankCode, bankNear, holderOk } from "./bank";
import { payDayFrom } from "../calc/bizday";
import { buildTransfer, fileRows, maskNumber, payoutsOn, type TransferPick } from "./build";
import type { Claims } from "./claims";
import { addLog, logItems, mergeLogs, notMade, readLog, repeats, type LogEntry, type Repeat } from "./history";
import { makeSplitBook } from "./splits";
import { textSheetXlsx } from "./xlsx";
import { payoutOff, unmatchedPayouts } from "../payouts/keys";
import type { PayoutCheckStore } from "../payouts/checks";
import { toast } from "../toast";
import { seoulClock } from "../calc/util";
import { cnt, wonT } from "../calc/money";
import { BANKS, accsOf, evenParts, givenOf, leftText, parseWon, renderTransfer, splitRow, type Open, type TransferState } from "./sheet";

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

/** 자금계획 상세 조각과 가장 늦게 받은 때. */
function planParts(all: Captures): { parts: Record<string, { rows: RawRow[] }>; at: string | null } {
  const ps = Object.fromEntries(dataParts(all.wehago_plan_detail));
  return { parts: ps as Record<string, { rows: RawRow[] }>, at: receivedAt(all.wehago_plan_detail) || null };
}

/** checks: 본인 확인표·대표 보고와 같은 금요일 출금 체크. onChecks: 여기서 체크를 바꾼 뒤(저장 끝) 다른 화면을 다시 그리게 부른다. accounts: 거래처 계좌 저장소(기본 /api/accounts). latest: 다른 PC가 저장한 지금 값(이체 파일 기록·체크·나누기)을 클라우드에서 받아 이 브라우저에 더한다(못 받으면 false). push: 이 브라우저 값을 클라우드에 바로 올린다(못 올리면 false). readOnly: 읽기 전용 보기인가(기록이 남지 않아 파일을 만들지 않음). onLeft: left() 의 답이 달라질 수 있을 때(계좌를 읽음·기록이 늘어남). pays: 대표 주간 보고의 이번 출금(요청서 내용·승인 전 여부). */
export function mountTransfer(el: HTMLElement, d: { backend: Backend; today: () => string; onLog?: (l: LogEntry[]) => void; checks?: PayoutCheckStore; onChecks?: () => void; accounts?: AccountStore; latest?: () => Promise<boolean>; claims?: Claims; onLeft?: () => void; push?: () => Promise<boolean>; readOnly?: () => boolean; pays?: () => ReadonlyMap<string, PayInfo> }) {
  const store = d.accounts ?? makeAccountStore();
  let all: Captures = {};
  const s: TransferState = { payDate: payDayFrom(d.today()), picks: [], unreadable: 0, planAt: null, unchecked: new Set(), accounts: null, accError: "",
    splits: new Map(), open: null, formError: "", confirmDel: "", log: [], now: new Date().toISOString(), done: "" };
  const ftStates = new Map<string, FtState>();
  const ft = ftMount(el, ftStates);
  const sheet = mountSheet(el, "r-pay", "paySpan", () => renderTransfer(s));   // 아래 누르기보다 먼저 등록: 줄을 펼친 뒤 입력 칸을 그린다
  // 나누기는 지급일마다 저장해 다시 열거나 새로고침해도, 파일을 만든 뒤에도 그대로 둔다(splits.ts).
  // 나누기를 못 읽었으면 파일을 만들지 않는다: 나눈 계좌 대신 기본 계좌에 전액이 들어간다(코덱스 검토 계산 H03).
  const splitBook = makeSplitBook(d.backend, d.today);
  const readSplits = async () => { const ok = await splitBook.reload(); s.splits = splitBook.on(s.payDate); return ok; };
  const splitsReady = readSplits();
  const putSplit = async (key: string, parts: { id: string; amount: number }[]) => {
    const saving = splitBook.put(s.payDate, key, parts);
    s.splits = splitBook.on(s.payDate);
    await saving;
    s.splits = splitBook.on(s.payDate);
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
    const back = sheet.hold();
    el.innerHTML = sheet.fresh();
    drawnOpen = s.open;
    back();
    ft.applyAll();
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
  let dayPicked = false;   // 지급일을 직접 골랐나: 고르지 않았으면 날이 바뀔 때 다음 출금일로 옮긴다(2026-12-29 문제 분석 2-6)
  const setDay = (v: string) => { s.payDate = v; s.unchecked.clear(); s.skip = new Set(); s.splits = splitBook.on(v); s.open = null; };
  const refresh = () => {
    const due = payDayFrom(d.today());
    if (!dayPicked && s.payDate !== due) { setDay(due); s.done = ""; }
    const { parts, at } = planParts(all);
    const r = payoutsOn(parts, s.payDate);
    const trades = new Map(planItemsOf(parts).items.flatMap((p) => (p.tradeCode ? [[p.tradeCode, p.tradeName] as const] : [])));
    Object.assign(s, { picks: r.picks, unreadable: r.unreadable, planAt: at, now: new Date().toISOString(), pays: d.pays?.(), trades: [...trades] });
    s.unchecked = excluded(r.picks);
    s.review = "";
    draw();
  };
  const load = async () => {
    s.accError = "";
    try { s.accounts = await store.load(); } catch (e) { s.accError = (e as Error).message; }
    draw();
    d.onLeft?.();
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
      const all = t.hasAttribute("data-use-all"), keys = (all ? Array.from(el.querySelectorAll<HTMLInputElement>("input[data-use]")) : [t]).flatMap((i) => i.dataset.use!.split("\u001f"));
      for (const k of keys) if (t.checked) sk.delete(k); else sk.add(k);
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
    else if (t.id === "pay-date") { const v = t.value.replace(/-/g, ""); if (/^\d{8}$/.test(v)) { dayPicked = v !== payDayFrom(d.today()); setDay(v); } }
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
      const code = o.key ? o.code : v("code").trim(), name = o.key ? o.name : v("name").trim() || (s.trades ?? []).find(([c]) => tradeKey(c) === tradeKey(code))?.[1] || "";
      if (!tradeKey(code)) { formError("거래처코드를 입력해 주세요."); return; }
      if (!name) { formError("자금계획에 없는 거래처코드입니다. 거래처 이름도 입력해 주세요."); return; }
      const input = { code, name, bank: bankName(v("bank")), number: v("number"), holder: v("holder"), main: f.get("main") === "on" };
      const back = o.back === "split" ? o.key : "";
      if (await commit((cur) => addAccount(cur, input, nowIso()).file, `${name} 계좌를 저장했습니다.`) && back) { s.open = { ...(o.x ? { x: o.x } : {}), kind: "split", key: back }; draw(); }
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
        await putSplit(o.key, []);
        await commit((cur) => setMain(cur, use[0]!.id, nowIso()), "그 계좌를 기본으로 정했습니다.");
        return;
      }
      await putSplit(o.key, use);
      s.open = null; s.formError = ""; s.done = `${cnt(use.length)}행으로 나눴습니다. 이 지급일에는 파일을 만든 뒤에도 그대로 남습니다.`;
      draw();
    }
  });

  el.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.id === "pay-make") return make();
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
    const x = b.dataset.xopen ?? s.open?.x, at = x ? { x } : {};   // 입력 칸 안의 단추는 그 칸이 있던 줄 그대로
    if (act === "close") s.open = null;
    else if (act === "new") s.open = { kind: "add", key: "", code: "", name: "", x: "new" };
    else if (act === "add") s.open = { ...at, kind: "add", key: b.dataset.key!, code: b.dataset.code ?? "", name: b.dataset.name ?? "", ...(b.dataset.back === "split" ? { back: "split" as const } : {}) };
    else if (act === "edit") {
      const was = s.accounts?.accounts.find((a) => a.id === b.dataset.id);
      if (!was) return;
      s.open = { ...at, kind: "edit", id: was.id, was };
    }
    else if (act === "split") s.open = { ...at, kind: "split", key: b.dataset.key! };
    else if (act === "skip-sent") { const sk = (s.skip ??= new Set()); (b.dataset.keys ?? "").split("\u001f").filter(Boolean).forEach((k) => sk.add(k)); }
    else if (act === "unsplit") { s.open = null; await putSplit(b.dataset.key!, []); }
    else if (act === "main" && s.accounts) { await commit((cur) => setMain(cur, b.dataset.id!, nowIso()), "기본 계좌를 바꿨습니다.", true); return; }
    else if (act === "del" && s.accounts) {
      if (s.confirmDel !== b.dataset.id) { s.confirmDel = b.dataset.id!; draw(); return; }
      const was = s.accounts.accounts.find((a) => a.id === b.dataset.id);
      if (await commit((cur) => removeAccount(cur, b.dataset.id!, nowIso()), "계좌를 지웠습니다.") && was) toast(`${was.name} 계좌를 지웠습니다.`, () => { void commit((cur) => reviveAccount(cur, was, nowIso()), "지운 계좌를 되돌렸습니다."); });
      return;
    } else return;
    draw();
    el.querySelector<HTMLInputElement>(".pay-form input:not([type=checkbox])")?.focus({ preventScroll: true });
  });

  let reviewed = "", reviewedAll = false, making: LogEntry[] = [];   // reviewedAll = 다른 PC 기록까지 받아 확인한 것인가
  async function make() {
    if (!s.accounts || s.busy || pendingChecks) return;
    if (d.readOnly?.()) { s.done = "읽기 전용 보기라 이체 파일을 만들지 않았습니다. 만든 기록이 남지 않아 다른 PC에서 또 보낼 수 있습니다. 수집 확장이 있는 PC에서 만들어 주세요."; draw(); return; }
    s.busy = true;
    try { await prepare(); }
    finally { s.busy = false; draw(); }
  }

  // 클라우드에 올라간 것을 확인한 파일과, 못 올린 파일. 알림은 못 올린 것 가운데 아직 확인되지 않은 파일만 적는다.
  const up = new Set<string>(), failedUp = new Set<string>();
  const warnUnsent = () => { const was = s.unsent ?? ""; s.unsent = [...failedUp].filter((f) => !up.has(f)).join(", "); if (s.unsent !== was) draw(); };
  /** 지금 상태로 만들 파일(화면에 보이는 것과 같은 셈). */
  const plan = () => {
    const use = s.picks.filter(p => !s.unchecked.has(p.id) && !s.skip?.has(p.key));
    const lines = buildTransfer(use, bookOf(s.accounts!), s.splits).lines;
    return { use, lines, hits: repeats(mergeLogs(s.log, making).merged, lines, new Date().toISOString(), s.picks), unchecked: s.unchecked, splits: s.splits, splitsRead: splitBook.ok(),
      book: new Map(s.accounts!.accounts.map(a => [a.id, JSON.stringify([a.bank, a.number, a.holder])])),
      picks: JSON.stringify(s.picks.map(p => [p.key, p.amount])) };
  };
  type Plan = ReturnType<typeof plan>;
  const hitText = (h: Repeat) => h.making ? `다른 PC나 창에서 만들고 있거나 만들다 만 파일에 있음 · ${h.tradeName} ${wonT(h.amount)}` : h.was === undefined ? `이미 만든 파일에 있음 · ${h.tradeName} ${wonT(h.amount)}` : `이미 만든 파일에 다른 금액으로 있음 · ${h.tradeName} ${wonT(h.was)}, 지금 ${wonT(h.amount)}`;
  /** 화면이 보여 준 것(was)과 지금 다시 받은 값(now)이 다른 점. 나누기·체크가 바뀐 거래처라도 계좌가 바뀐 것은 따로 말한다. */
  const changesOf = (was: Plan, now: Plan) => {
    const picked = s.picks.filter(p => was.unchecked.has(p.id) !== now.unchecked.has(p.id));
    const out = picked.map(p => `${now.unchecked.has(p.id) ? "제외" : "추가"} ${p.tradeName || p.tradeCode} ${wonT(p.amount)}`);
    const splitOf = (x: Plan, k: string) => JSON.stringify(x.splits.get(k) ?? []);
    if (!was.splitsRead || [...new Set([...was.splits.keys(), ...now.splits.keys()])].some(k => splitOf(was, k) !== splitOf(now, k))) out.push("나눠 보내기 설정을 다시 불러왔습니다");
    const seen = new Set(was.hits.map(h => JSON.stringify([h.sig, h.was, h.madeAt, h.file])));
    out.push(...now.hits.filter(h => !seen.has(JSON.stringify([h.sig, h.was, h.madeAt, h.file]))).map(hitText));
    const names = new Map(now.use.map(p => [tradeKey(p.tradeCode), p.tradeName || p.tradeCode]));
    const idsOf = (x: Plan, k: string) => [...new Set(x.lines.filter(l => l.key === k).map(l => l.accountId))].sort().join();
    for (const [k, name] of names) {
      const mine = now.lines.filter(l => l.key === k);
      const text = mine.some(l => l.accountId && was.book.get(l.accountId) !== now.book.get(l.accountId));
      const had = was.lines.some(l => l.key === k);
      // 막혀 있던 거래처가 다른 PC의 계좌 지정으로 들어가거나, 들어 있던 거래처가 막혀 빠지는 것도 말한다(그때는 화면에 계좌가 보이지 않았다).
      const other = (splitOf(was, k) === splitOf(now, k) || had !== mine.length > 0) && was.use.some(p => tradeKey(p.tradeCode) === k) && (had || mine.length > 0) && idsOf(was, k) !== idsOf(now, k);
      if (text || other) out.push(`${!had ? "이제 파일에 넣음" : mine.length ? "계좌가 바뀜" : "파일에서 빠짐"} · ${name} ${[...new Set(mine.map(l => `${l.bankName} ${maskNumber(l.number)}`))].join(", ") || "계좌나 나눠 보내기를 확인하세요"}`);
    }
    return { out, picked: picked.length > 0 };
  };

  /** 서버에서 받은 기록 가운데 이 브라우저에 없거나 덜 적힌 것만 더하고 채운다. 「만드는 중」은 만든 것으로 남기지 않고 만들기 직전 확인에만 쓴다. */
  const learn = async (all: LogEntry[]) => { const theirs = all.filter((e) => !e.making); making = all.filter((e) => e.making); if (mergeLogs(await readLog(d.backend), theirs).changed) await addLog(d.backend, ...theirs); };
  // 화면이 보여 준 것과 저장소·클라우드의 지금 값을 견준다. 다르면 파일 대신 무엇이 바뀌었는지 보이고 확인을 받는다.
  // 다른 탭은 이 브라우저 저장소로, 다른 PC는 클라우드로 알 수 있다(2026-12-29 문제 분석 2-1·2-2).
  async function prepare(again = 0): Promise<void> {
    const before = plan(), beforeDate = s.payDate, hadReview = !!s.review;
    // 도중에 멈춰도 그때까지 다시 받은 것이 화면 값이 되므로, 바뀐 것은 멈춘 까닭과 함께 바로 알린다(다음에 누를 때는 이미 아는 것이 된다).
    const stop = (msg: string) => {
      const { out, picked } = beforeDate === s.payDate ? changesOf(before, plan()) : { out: [], picked: false };
      s.review = ""; s.done = [msg, ...out].join(" / "); draw();
      if (picked) d.onChecks?.();
    };
    s.done = "다른 PC에서 만든 기록과 계좌를 확인하고 있습니다.";
    draw();
    let verified = await (d.latest?.() ?? Promise.resolve(true)).catch(() => false);
    // 전체 백업이 올라가기 전이라도 다른 PC가 방금 만든 것을 안다. 기록을 받아야 아래에서 먼저 잡을 수 있다.
    let claims = d.claims;
    try { if (claims) await learn(await claims.load()); }
    catch (e) { console.error("다른 PC에서 만든 이체 파일 기록을 받지 못했습니다", e); verified = false; claims = undefined; }
    // 답이 늦을 수 있는 계좌를 먼저 받고, 이 브라우저의 값(나누기·체크·만든 기록)은 그 뒤에 읽는다: 기다리는 사이 다른 탭이 만든 기록을 놓치지 않게.
    let accFail = "";
    try { s.accounts = await store.load(); } catch (e) { accFail = (e as Error).message; }
    await readSplits();
    try { await d.checks?.reload(); }
    catch { return stop("금요일 출금 체크를 읽지 못해 파일을 만들지 않았습니다. 다시 시도해 주세요."); }
    s.unchecked = excluded(s.picks);
    try { s.log = await readLog(d.backend); }
    catch { return stop("이체 파일 기록을 읽지 못해 파일을 만들지 않았습니다. 다시 시도해 주세요."); }
    if (accFail) return stop(`거래처 계좌를 다시 받지 못해 파일을 만들지 않았습니다(${accFail}). 다시 시도해 주세요.`);
    const now = plan(), { lines } = now;
    if (!splitBook.ok() || beforeDate !== s.payDate || before.picks !== now.picks || pendingChecks) return stop("지급 목록과 나누기 설정을 다시 확인한 뒤 파일을 만들어 주세요.");
    const { out: details, picked } = changesOf(before, now);
    const unmatched = unmatchedPayouts(d.checks?.off(s.payDate) ?? new Set<string>(), s.picks);
    const unclear = [...new Set(lines.flatMap(l => l.picks))].filter(p => p.ambiguous || unmatched.has(p.key));
    const sent = now.hits.filter(h => h.was === undefined);   // 같은 금액으로 이미 만든 지급은 화면에 표시돼 있었어도 꼭 한 번 확인받는다
    // 직전 확인 대상의 거래·분할·계좌가 바뀌면 새 대상에 다시 확인받는다.
    const signature = JSON.stringify([lines.map(l => [l.key, l.amount, l.accountId, l.bank, l.number, l.holder, l.picks.map(p => p.key)]), [...unmatched], sent.map(h => [h.sig, h.madeAt, h.file])]);
    if (details.length || ((unclear.length || sent.length || !verified || hadReview) && (!hadReview || reviewed !== signature || (reviewedAll && !verified)))) {
      reviewed = signature; reviewedAll = verified;
      for (const t of sent.map(hitText)) if (!details.includes(t)) details.push(t);
      if (!verified) details.push("다른 PC에서 만든 기록을 받지 못했습니다. 다른 PC에서 만든 파일이 있으면 겹치지 않는지 확인해 주세요");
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
      if (picked) d.onChecks?.();
      return;
    }
    if (!lines.length) return stop("넣을 지급이 없습니다.");
    const made = new Date();
    const stamp = seoulClock(made).slice(11).replace(/:/g, "");   // 서울 HHMMSS
    const file = `shinhan-transfer_${s.payDate}_${stamp}.xlsx`;
    const bytes = textSheetXlsx(SHEET, [HEADER, ...fileRows(lines)]) as BlobPart;
    const entry = { madeAt: made.toISOString(), payDate: s.payDate, file, items: logItems(lines, s.picks) };
    // 서버에 먼저 적은 쪽만 만든다. 그 사이 다른 PC가 만들었으면 그 기록을 받아 처음부터 다시 견준다.
    if (claims) {
      let theirs: LogEntry[] | null;
      try { theirs = await claims.take(entry); if (theirs) await learn(theirs); }
      catch (e) { return stop(`서버에 이체 파일 기록을 남기지 못해 파일을 만들지 않았습니다(${(e as Error).message}). 다시 시도해 주세요.`); }
      if (theirs) return again < 3 ? prepare(again + 1) : stop("다른 PC에서 이체 파일을 만들고 있어 파일을 만들지 않았습니다. 잠시 뒤 다시 시도해 주세요.");
    }
    s.review = "";
    // 기록을 먼저 남기고 내려받는다: 기록 없이 파일만 나가면 다시 누를 때 같은 지급이 또 만들어진다.
    try { await addLog(d.backend, entry); }
    catch (e) { void claims?.drop(entry); failed("이체 파일 기록을 저장하지 못했습니다")(e); return stop("이체 파일 기록을 저장하지 못해 파일을 만들지 않았습니다. 다시 시도해 주세요."); }
    downloadFile(file, bytes, XLSX_TYPE);
    s.log = await readLog(d.backend).catch((e) => { failed("이체 파일 기록을 다시 읽지 못했습니다(「이미 만든 파일에 있음」 표시가 늦을 수 있음)")(e); return s.log; });
    void d.claims?.made(s.log);
    d.onLeft?.();
    d.onLog?.([entry]);   // 업무일지 후보(지급 건수·합계만)
    s.done = `${file} 내려받음 — ${cnt(lines.length)}행 ${wonT(lines.reduce((x, l) => x + l.amount, 0))}`;
    draw();
    // 다른 PC가 바로 알 수 있게 기다리지 않고 올린다. 못 올렸으면 알린다.
    void d.push?.().catch(() => false).then((ok) => { (ok ? up : failedUp).add(file); warnUnsent(); });
  }

  readLog(d.backend).then((l) => { s.log = l; d.onLeft?.(); d.onLog?.(l); if (l.length) void d.claims?.made(l); }).catch(failed("이체 파일 기록을 읽지 못했습니다"));
  void splitsReady.then(load);
  return {
    /** 모은 자료가 바뀔 때마다 부른다. */
    show(c: Captures) { all = withPlanDirection(c); refresh(); },
    /** 그 지급일에 낼 지급 가운데 만든 파일에 같은 금액으로 들어 있지 않은 수. 나눈 합계가 어긋나거나 기본 계좌를 안 골라 못 넣은 것도 센다(이 화면에서 고칠 수 있음). 계좌나 거래처코드가 없는 지급은 은행에서 따로 보내는 것일 수 있어 세지 않는다. 계좌를 아직 못 읽었으면 null. */
    left(payDate: string): number | null {
      if (!s.accounts || s.accError) return null;
      const picks = payoutsOn(planParts(all).parts, payDate).picks, off = d.checks?.off(payDate) ?? new Set<string>();
      const use = d.checks ? picks.filter((p) => !payoutOff(off, p.key, p.legacy)) : payDate === s.payDate ? picks.filter((p) => !s.unchecked.has(p.id)) : picks;
      const { lines, blocked } = buildTransfer(use, bookOf(s.accounts), payDate === s.payDate ? s.splits : splitBook.on(payDate)), now = new Date().toISOString();
      const due = [...lines, ...blocked.filter((b) => b.kind === "choose" || b.kind === "split" || b.kind === "bad")];
      return notMade(s.log, due.flatMap((l) => l.picks), now, payDate, picks);
    },
    /** 이 PC의 값이 클라우드에 올라갔을 때 올라간 기록과 함께 부른다: 그 기록이 들어 있으면 「올리지 못했습니다」 알림을 지운다(다른 저장의 늦은 실패도 다시 띄우지 않는다). */
    pushed(log: readonly LogEntry[]) { for (const e of log) up.add(e.file); warnUnsent(); },
    /** 대표 보고 모델이 바뀌면 부른다: 요청서 내용·승인 전 표시만 새로. */
    redraw() {
      const pays = d.pays?.(), text = (m?: ReadonlyMap<string, PayInfo>) => JSON.stringify([...(m ?? [])]);
      if (text(pays) === text(s.pays)) return;
      if (pays) s.pays = pays; else delete s.pays;
      draw();
    },
    /** 클라우드에서 이체 파일 기록을 합친 뒤 다시 읽는다. */
    async reloadLog(): Promise<boolean> {
      let ok = true;
      s.log = await readLog(d.backend).catch((e) => { ok = false; failed("이체 파일 기록을 다시 읽지 못했습니다")(e); return s.log; });
      draw();
      return ok;
    },
    /** 클라우드에서 나누기를 합친 뒤 다시 읽는다. */
    async reloadSplits(): Promise<boolean> { const ok = await readSplits(); draw(); return ok; },
  };
}

/** 넣은 은행 이름을 목록의 이름으로(별칭이면 목록 이름, 코드를 모르면 그대로). */
function bankName(t: string): string {
  const code = bankCode(t);
  if (!code) return t.trim();
  return BANKS.find((b) => BANK_CODES[b] === code) ?? t.trim();
}

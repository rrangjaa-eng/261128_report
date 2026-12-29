// 대량이체 화면 한 장(사용자 승인 2026-12-26): 지급일에 나갈 지급마다 한 줄 — 은행과 계좌 · 예금주 · 마지막 이체 · 금액 · 확인할 것.
// 그리기만 한다. 파일에 들어가는 줄은 build.ts 의 결과, 승인 전 여부와 요청서 내용은 대표 보고 모델(readiness.ts payInfo)을 읽는다. 움직임은 ui.ts.
import { linesOf, say, sayHtml } from "../calc/how";
import { tradeKey } from "../calc/keys";
import { amt, cnt, isBlank, parseLooseAmount, wonT } from "../calc/money";
import { mdKo, seoulIso, toIso } from "../calc/util";
import { escapeValue as esc } from "../escape";
import { ftAttrs, ftSort, ftWrap } from "../report/filterTable";
import { md } from "../report/format";
import { caret, day as cellDay, dTd, lowerTable, nTd, pair, sheetBox, tTd, th } from "../report/sheet";
import type { PayInfo } from "../report/readiness";
import { BANK_CODES } from "./bank";
import { bookOf, live, type AccountsFile, type SavedAccount } from "./book";
import { buildTransfer, maskNumber, type Blocked, type BlockKind, type Splits, type TransferLine, type TransferPick } from "./build";
import { lastSent, repeats, type LogEntry, type Repeat } from "./history";
import { accountWarnings } from "./warn";

/** 저장 전에 넣던 값(메모리에만). 화면을 다시 그려도 이 값으로 칸을 채운다. rows = 나누기 줄. */
export interface Draft { fields: Record<string, string>; rows?: { id: string; amount: string }[] }
/** 열린 입력 칸: 계좌 넣기(거래처코드, 빈칸이면 코드부터 넣음) · 고치기(계좌 id) · 나누기(거래처코드). x = 그 칸이 놓일 줄(누른 줄). 넣던 값은 칸을 닫거나 새로 열면 함께 없어진다. */
export type Open = { draft?: Draft; x?: string } & (
  | { kind: "add"; key: string; code: string; name: string; back?: "split" }
  | { kind: "edit"; id: string; was: SavedAccount }
  | { kind: "split"; key: string });

export interface TransferState {
  payDate: string;
  picks: TransferPick[];
  unreadable: number;
  planAt: string | null;
  unchecked: Set<string>;
  /** 거래처 계좌(서버). null = 아직 못 읽음. */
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
  /** 만든 기록을 클라우드에 아직 올리지 못한 파일 이름(없으면 올렸거나 만들지 않음). */
  unsent?: string;
  review?: string;
  /** 만들기를 눌러 다른 PC의 기록·계좌를 확인하는 중: 단추를 끈다. */
  busy?: boolean;
  /** 이번 파일에서 뺀 지급(체크 열쇠 key). 금요일 출금 체크와 따로 — 파일을 나눠 만들 때만 쓴다. 지급일을 바꾸면 비운다. */
  skip?: Set<string>;
  /** 이번 금요일 출금마다 요청서 내용과 관리팀 승인 전 여부(체크 열쇠로). 대표 주간 보고의 지급일에만 있다. */
  pays?: ReadonlyMap<string, PayInfo>;
  /** 자금계획에 나온 거래처(코드, 이름): 계좌를 새로 더할 때 고른다. */
  trades?: readonly (readonly [string, string])[];
}

/** 줄 이름은 주소와 선택자에 그대로 쓰므로 글자·숫자·-·_ 만. */
const rowX = (kind: "pay" | "acc", id: string) => `${kind}-${id.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.codePointAt(0)!.toString(36)}_`)}`;
const accText = (a: { bank: string; number: string }) => `${a.bank} ${maskNumber(a.number)}`;
const accLabel = (a: { bank: string; number: string; holder: string }) => `${esc(accText(a))}${a.holder ? ` · ${esc(a.holder)}` : ""}`;
/** 열린 입력 칸이 놓일 줄. 누른 줄을 따라가고, 자료가 새로 와 그 지급이 없어졌으면 같은 거래처의 첫 줄. */
function openRow(o: Open, picks: readonly TransferPick[]): string {
  if (o.x === "new" || o.x?.startsWith("acc-")) return o.x;
  if (o.x && picks.some((p) => rowX("pay", p.key) === o.x)) return o.x;
  const trade = o.kind === "edit" ? tradeKey(o.was.code) : o.key, p = o.kind === "edit" && !o.x ? undefined : picks.find((q) => tradeKey(q.tradeCode) === trade);
  return p ? rowX("pay", p.key) : o.kind === "edit" ? rowX("acc", o.id) : "";
}
export const accsOf = (s: TransferState, key: string) => (s.accounts && key ? live(s.accounts).filter((a) => tradeKey(a.code) === key) : []);
const btn = (act: string, x: string, label: string, attrs: string) => `<button type="button" class="tool-btn is-small" data-act="${act}" ${attrs} data-xopen="${x}">${label}</button>`;
const addBtn = (p: { tradeCode: string; tradeName: string }, x: string) => btn("add", x, "계좌 넣기", `data-key="${esc(tradeKey(p.tradeCode))}" data-code="${esc(p.tradeCode)}" data-name="${esc(p.tradeName)}"`);
const editBtn = (id: string, x: string, label = "계좌 고치기") => btn("edit", x, label, `data-id="${esc(id)}"`);

/** 파일에 못 넣는 까닭: 그 줄에 적을 한 문장. 없는 것(bad·split·zero)은 build.ts 의 까닭 그대로. */
const BLOCK_TEXT: Partial<Record<BlockKind, string>> = {
  noCode: "자금계획에 거래처코드가 없습니다. 위하고에서 거래처를 넣어 주세요.", noAccount: "거래처 계좌가 없습니다.", choose: "계좌가 여럿인데 기본 계좌가 없습니다.",
};
const blockText = (b: Blocked) => BLOCK_TEXT[b.kind] ?? `${b.reason}.`;
function blockBtn(b: Blocked, x: string): string {
  switch (b.kind) {
    case "noAccount": return addBtn(b, x);
    case "choose": case "split": return btn("split", x, "계좌 고르기·나누기", `data-key="${esc(b.key)}"`);
    case "bad": return b.accountId ? editBtn(b.accountId, x) : "";
    default: return "";
  }
}

const calcRow = (l: string, v: string) => `<tr><td>${l}</td><td>${v}</td></tr>`;
const COLS = 7, ACC_COLS = 7;

export function renderTransfer(s: TransferState): string {
  const day = mdKo(s.payDate), on = s.picks.filter((p) => !s.unchecked.has(p.id)), skip = s.skip ?? new Set<string>(), ready = !!s.accounts && !s.accError;
  const { lines, blocked } = ready ? buildTransfer(on.filter((p) => !skip.has(p.key)), bookOf(s.accounts!), s.splits) : { lines: [], blocked: [] };
  const sumOf = (xs: readonly { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);
  const again = new Map(repeats(s.log, lines, s.now, s.picks).map((r) => [r.sig, r])), last = lastSent(s.log, s.payDate);
  const lineOf = (key: string) => lines.filter((l) => l.key === key), blockOf = new Map(blocked.flatMap((b) => b.picks.map((p) => [p.id, b] as const)));
  const warnOf = (ids: readonly (string | undefined)[]) => [...new Set(ids.flatMap((id) => { const a = s.accounts?.accounts.find((x) => x.id === id); return a ? accountWarnings(a, s.accounts!.accounts, s.now) : []; }))];

  // 확인할 줄을 위로. 체크를 켜고 꺼도 줄이 움직이지 않게 순서는 모두 체크했다고 보고 정한다.
  const all = ready ? buildTransfer(s.picks, bookOf(s.accounts!)) : { lines: [], blocked: [] };
  const allAgain = new Map(repeats(s.log, all.lines, s.now, s.picks).map((r) => [r.sig, r]));
  const first = new Set([...all.blocked.flatMap((b) => b.picks), ...all.lines.filter((l) => warnOf([l.accountId]).length || l.picks.some((p) => allAgain.has(p.sig))).flatMap((l) => l.picks), ...s.picks.filter((p) => s.pays?.get(p.key)?.waiting)].map((p) => p.id));
  const picks = [...s.picks.filter((p) => first.has(p.id)), ...s.picks.filter((p) => !first.has(p.id))];
  const openX = s.open ? openRow(s.open, picks) : null;

  let need = 0;
  const row = (p: TransferPick): string => {
    const x = rowX("pay", p.key), key = tradeKey(p.tradeCode), checked = !s.unchecked.has(p.id), off = checked && skip.has(p.key), mine = checked && !off ? lineOf(key) : [], b = checked ? blockOf.get(p.id) : undefined;
    const accs = accsOf(s, key), main = accs.find((a) => a.main) ?? accs[0], used = mine.length ? mine.map((l) => ({ bank: l.bankName, number: l.number, holder: l.holder })) : main ? [main] : [];
    const kinds = [...new Map(used.map((a) => [accText(a), a])).values()], more = kinds.length > 1 ? ` 외 ${cnt(kinds.length - 1)}` : "";
    const notes: string[] = [], quiet: string[] = [], hit = again.get(p.sig), warns = warnOf(mine.map((l) => l.accountId));
    if (b) notes.push(`<b>${esc(blockText(b))}</b> ${blockBtn(b, x)}`);
    if (checked && !off && s.pays?.get(p.key)?.waiting) notes.push("<b>아직 관리팀 승인 전입니다.</b> 이번에 안 내면 체크를 뺍니다.");
    if (hit && !off) notes.push(`<b title="${esc(hit.file)}">${md(seoulIso(hit.madeAt))}에 만든 파일에 ${hit.was === undefined ? "이미 있습니다." : `같은 전표가 ${wonT(hit.was)}으로 있습니다.`}</b> ${hit.was === undefined ? "" : "나눠 내는 것이 아니면 두 번 보내지 않게 확인해 주세요. "}<button type="button" class="tool-btn is-small" data-act="skip-sent" data-keys="${esc(p.key)}">이번 파일에서 빼기</button>`);
    if (warns.length && !off) notes.push(`<b>계좌를 확인해 주세요.</b> ${esc(warns.join(" · "))}`);
    const old = checked ? undefined : allAgain.get(p.sig);
    if (!checked) quiet.push("이번에 내지 않습니다.", ...(old ? [`${md(seoulIso(old.madeAt))}에 만든 파일에는 들어 있습니다.`] : []));
    if (off) quiet.push("이번 파일에서 뺐습니다.");
    const parts = mine.filter((l) => l.part).length;
    if (parts) quiet.push(`${cnt(parts)}번에 나눠 보냅니다.`);
    else if (mine[0] && mine[0].picks.length > 1) quiet.push(`${cnt(mine[0].picks.length)}건을 합쳐 한 번에 보냅니다.`);
    if (notes.length) need++;
    const what = s.pays?.get(p.key)?.what || p.itemName, sent = last.get(key), name = p.tradeName || "(거래처 없음)", bank = !ready ? "—" : kinds.length ? `${accText(kinds[0]!)}${more}` : "없음";
    const acts = `${accs.map((a) => editBtn(a.id, x, accs.length > 1 ? `${esc(accText(a))} 고치기` : "계좌 고치기")).join("")}${ready && key && !accs.length ? addBtn(p, x) : ""}${checked && !off && accs.length ? btn("split", x, parts ? "나누기 고치기" : "나눠 보내기", `data-key="${esc(key)}"`) : ""}`;
    const body = `<div class="cs-two"><div class="cs-calc"><table><tbody>${calcRow("거래처코드", esc(p.tradeCode) || "없음")}${calcRow("자금항목", esc(p.itemName) || "—")}${calcRow("거래처 계좌", accs.map((a) => `${accLabel(a)}${a.main && accs.length > 1 ? " (기본)" : ""}`).join("<br>") || "없음")}${mine.map((l) => calcRow(l.part ? `나눈 이체 ${l.part[0]}/${l.part[1]}` : "이번 이체", `${wonT(l.amount)}, ${esc(accText({ bank: l.bankName, number: l.number }))}`)).join("")}${calcRow("마지막 이체", sent ? cellDay(sent, seoulIso(s.now)) : "만든 파일에 없음")}</tbody></table>${acts ? `<div class="tool-row">${acts}</div>` : ""}</div><div>${openX === x ? renderForm(s) : ""}</div></div>`;
    const attrs = ` id="r-${x}"${ftAttrs({ q: `${p.tradeCode} ${p.tradeName} ${what} ${p.itemName}`, s: { name: p.tradeName, what, sent: sent ?? null, amt: p.amount } })}`;
    return pair(x, `<td><input type="checkbox" data-pick="${esc(p.id)}"${checked ? " checked" : ""} aria-label="${esc(name)} 이체">${caret(esc(name), x)}</td>${tTd("내용", what || "—")}${tTd("은행과 계좌", bank)}${tTd("예금주", kinds[0]?.holder || "—")}${dTd("마지막 이체", sent ? cellDay(sent, seoulIso(s.now)) : "—")}${nTd("금액", amt(p.amount), " tot")}<td class="wy">${notes.length ? sayHtml(notes) : ""}${quiet.length ? `${notes.length ? " " : ""}<span class="meta">${say(quiet)}</span>` : ""}</td>`, COLS, body, attrs, notes.length ? "nd" : checked ? "" : "off");
  };
  const rows = picks.map(row).join(""), total = sumOf(on), out = sumOf(lines), unknown = on.filter((p) => !skip.has(p.key) && !blockOf.has(p.id) && !s.pays?.get(p.key)?.known).length;
  const table = s.picks.length ? ftWrap("pay", { find: "거래처·내용" },
    `<table class="csh csh-t csh-tr"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("내용", "what", 1), "t")}${th("은행과 계좌", "t")}${th("예금주", "t")}${th(ftSort("마지막 이체", "sent"), "d")}${th(ftSort("금액", "amt"), "n tot")}${th("확인할 것", "wy")}</tr></thead><tbody>${rows}</tbody>
<tfoot><tr class="sum"><td>고른 것<small>${cnt(on.length)}건</small></td><td></td><td></td><td></td><td></td>${nTd("금액", amt(total), " tot")}<td class="wy">${ready && out !== total ? `파일에는 ${cnt(lines.length)}행, ${wonT(out)}을 넣습니다.` : ""}</td></tr></tfoot></table>`)
    : "";
  const lead = !s.picks.length ? `${day}에 나갈 자금계획 지급 행이 없습니다.${s.planAt ? "" : "\n자금계획을 아직 수집하지 않았습니다."}`
    : s.accError ? "거래처 계좌를 읽지 못해 파일을 만들 수 없습니다." : !ready ? "거래처 계좌를 읽는 중입니다."
    : need ? `확인할 것 ${cnt(need)}가지가 남았습니다. 노란 줄만 보고 파일을 만들면 됩니다.`
    : lines.length ? unknown ? `계좌는 모두 맞습니다. 승인을 확인하지 못한 지급이 ${cnt(unknown)}건 있습니다(지급 요청서가 없거나 못 읽음).` : "계좌와 승인이 모두 맞습니다. 바로 파일을 만들 수 있습니다." : "이번 파일에 넣을 것을 골라 주세요.";
  const make = ready ? `<button type="button" class="btn pri" id="pay-make"${lines.length && !s.busy ? "" : " disabled"}>${s.review ? "확인 후 이체 파일 만들기" : "이체 파일 만들기"}${lines.length ? ` (${cnt(lines.length)}행)` : ""}</button>` : "";
  const spans = [{ k: "now", name: "이번 이체", title: `${day} 이체 ${ready ? `${cnt(lines.length)}건, ${wonT(out)}` : `${cnt(on.length)}건, ${wonT(total)}`}`, lead, html: `${table}${lowerTable([...(ready && s.picks.length ? [useRow(on.filter((p) => skip.has(p.key)), lines, again), blockedRow(blocked)] : []), logRow(s.log, seoulIso(s.now))])}`,
    go: `<label class="pay-date">지급일 <input type="date" id="pay-date" value="${toIso(s.payDate)}"></label><a class="btn" href="#own/manual" title="자금계획에 없는 출금을 예상 출금에 적습니다. 이체 파일에는 들어가지 않으니 은행에서 따로 보내세요.">예정 출금 적기(파일에는 안 들어감)</a>${make}` },
  ...(ready ? [savedSpan(s, openX, warnOf)] : [])];
  return `<section class="tool transfer">
  ${s.unreadable ? `<p class="tool-warn">자금계획 ${cnt(s.unreadable)}줄은 날짜·금액을 읽지 못해 목록에 없습니다.</p>` : ""}
  ${s.accError ? `<p class="tool-warn">거래처 계좌를 읽지 못했습니다(${esc(s.accError)}). <button type="button" class="tool-btn is-small" data-act="reload">다시 읽기</button></p>` : ""}
  ${s.review ? `<p class="tool-warn" role="alert">${say(s.review)}</p>` : ""}
  ${s.unsent ? `<p class="tool-warn" role="alert">${say(linesOf(`${s.unsent} 파일을 만든 기록을 클라우드에 올리지 못했습니다.`, "다른 PC에서는 이 파일을 모르니 이 PC에서 이어서 해 주세요."))}</p>` : ""}
  ${s.done && ready ? `<p class="meta pay-done" role="status">${esc(s.done)}</p>` : ""}
  ${sheetBox("r-pay", spans, "", "")}
</section>`;
}

/** 이번 파일에 넣을 줄: 파일의 행 그대로, 그 아래 이번 파일에서만 뺀 지급. 금요일 출금 체크는 두고 파일을 나눠 만들 때 쓴다. */
function useRow(off: TransferPick[], lines: TransferLine[], again: ReadonlyMap<string, Repeat>) {
  const seen = new Set<string>(), sent = [...new Map(lines.flatMap((l) => l.picks).filter((p) => again.has(p.sig) && again.get(p.sig)!.was === undefined).map((p) => [p.key, p])).keys()];
  const text = off.length ? `${cnt(lines.length)}행을 넣고 ${cnt(off.length)}건은 뺍니다.` : lines.length ? `${cnt(lines.length)}행을 모두 넣습니다. 이번 파일에서만 뺄 줄이 있으면 여기서 고릅니다.` : "넣을 줄이 없습니다.";
  const box = (keys: string[], on: boolean, name: string) => `<input type="checkbox" data-use="${esc(keys.join("\u001f"))}"${on ? " checked" : ""} aria-label="${esc(name)} 이번 파일에 넣기">`;
  const row = (l: TransferLine) => {
    const first = !seen.has(l.key), tag = l.part ? `나눔 ${l.part[0]}/${l.part[1]}` : l.picks.length > 1 ? `${cnt(l.picks.length)}건 합침` : "";
    seen.add(l.key);
    return `<tr><td class="chk">${first ? box(l.picks.map((p) => p.key), true, l.tradeName) : ""}</td><td>${esc(l.tradeName)}${tag ? ` <span class="meta">${tag}</span>` : ""}</td><td>${accLabel({ bank: l.bankName, number: l.number, holder: l.holder })}</td><td class="n">${amt(l.amount)}</td></tr>`;
  };
  const offRow = (p: TransferPick) => `<tr class="off"><td class="chk">${box([p.key], false, p.tradeName)}</td><td>${esc(p.tradeName || "(거래처 없음)")}</td><td>이번 파일에서 뺌</td><td class="n">${amt(p.amount)}</td></tr>`;
  const skipBtn = sent.length ? `<div class="tool-row"><button type="button" class="tool-btn is-small" data-act="skip-sent" data-keys="${esc(sent.join("\u001f"))}">만든 파일에 있는 ${cnt(sent.length)}건 빼기</button></div>` : "";
  return { x: "use", label: "이번 파일에 넣을 줄", text, body: lines.length || off.length ? `${skipBtn}<table><thead><tr><th class="chk"><input type="checkbox" data-use-all${off.length ? "" : " checked"} aria-label="이번 파일에 모두 넣기"></th><th>거래처</th><th>은행 · 계좌 · 예금주</th><th class="n">금액</th></tr></thead><tbody>${lines.map(row).join("")}${off.map(offRow).join("")}</tbody></table>` : `<p class="meta">${text}</p>` };
}

function blockedRow(blocked: Blocked[]) {
  const text = blocked.length ? `${cnt(blocked.length)}건, ${wonT(blocked.reduce((a, b) => a + b.amount, 0))}` : "없습니다.";
  return { x: "no", label: "파일에 못 넣는 것", text, body: blocked.length ? `<table><thead><tr><th>거래처</th><th>까닭</th><th class="n">금액</th></tr></thead><tbody>${blocked.map((b) => `<tr><td>${esc(b.tradeName || "(거래처 없음)")}</td><td>${esc(blockText(b))}</td><td class="n">${amt(b.amount)}</td></tr>`).join("")}</tbody></table>` : `<p class="meta">고른 지급이 모두 파일에 들어갑니다.</p>` };
}

function logRow(log: LogEntry[], ref: string) {
  const xs = [...log].sort((a, b) => b.madeAt.localeCompare(a.madeAt)), sum = (e: LogEntry) => e.items.reduce((a, i) => a + i.amount, 0), t = xs[0];
  return { x: "log", label: "지난 이체 파일", text: t ? `${md(seoulIso(t.madeAt))}에 ${cnt(t.items.length)}건, ${wonT(sum(t))}` : "아직 만든 파일이 없습니다.",
    body: t ? `<table><thead><tr><th>만든 날</th><th>지급일</th><th>거래처</th><th class="n">금액</th></tr></thead><tbody>${xs.map((e) => `<tr><td title="${esc(e.file)}">${cellDay(seoulIso(e.madeAt), ref)}</td><td>${cellDay(e.payDate, ref)}</td><td><details><summary>${cnt(e.items.length)}건 보기</summary><table><tbody>${e.items.map((i) => `<tr><td>${esc(i.tradeName || "(거래처 없음)")}</td><td class="n">${amt(i.amount)}</td></tr>`).join("")}</tbody></table><p class="meta">${esc(e.file)}</p></details></td><td class="n">${amt(sum(e))}</td></tr>`).join("")}</tbody></table>` : `<p class="meta">파일을 만들면 여기에 남습니다.</p>` };
}

/** 거래처 계좌: 계좌마다 한 줄. */
function savedSpan(s: TransferState, openX: string | null, warnOf: (ids: string[]) => string[]) {
  const accs = live(s.accounts!).sort((a, b) => a.code.localeCompare(b.code, "ko", { numeric: true }) || Number(!!b.main) - Number(!!a.main)), last = lastSent(s.log), n = new Set(accs.map((a) => tradeKey(a.code))).size;
  let need = 0;
  const row = (a: SavedAccount): string => {
    const x = rowX("acc", a.id), sent = last.get(tradeKey(a.code)), warns = warnOf([a.id]), many = accsOf(s, tradeKey(a.code)).length > 1, sure = s.confirmDel === a.id;
    if (warns.length) need++;
    const body = `<div class="cs-two"><div class="cs-calc"><table><tbody>${calcRow("거래처코드", esc(a.code))}${calcRow("은행과 계좌", accLabel(a))}${calcRow("고친 날", cellDay(seoulIso(a.updatedAt), seoulIso(s.now)))}</tbody></table>${many && !a.main ? `<div class="tool-row"><button type="button" class="tool-btn is-small" data-act="main" data-id="${esc(a.id)}">이 계좌를 기본으로</button></div>` : ""}</div><div>${openX === x ? renderForm(s) : ""}</div></div>`;
    return pair(x, `<td>${caret(esc(a.name || "(이름 없음)"), x)}${a.main && many ? "<small>기본</small>" : ""}</td>${tTd("거래처코드", a.code)}${tTd("은행과 계좌", accText(a))}${tTd("예금주", a.holder || "—")}${dTd("마지막 이체", sent ? cellDay(sent, seoulIso(s.now)) : "—")}<td class="wy">${warns.length ? `<b>계좌를 확인해 주세요.</b> ${esc(warns.join(" · "))}` : ""}</td><td class="act">${editBtn(a.id, x, "고치기")}<button type="button" class="tool-btn is-small${sure ? " is-danger" : ""}" data-act="del" data-id="${esc(a.id)}">${sure ? "정말 지우기" : "지우기"}</button></td>`,
      ACC_COLS, body, ` id="r-${x}"${ftAttrs({ q: `${a.code} ${a.name} ${a.bank} ${a.holder}`, s: { name: a.name, code: a.code, bank: a.bank, sent: sent ?? null } })}`, warns.length ? "nd" : "");
  };
  const rows = accs.map(row).join("");
  const table = accs.length ? ftWrap("pay-accounts", { find: "거래처코드·거래처·예금주" },
    `<table class="csh csh-t csh-ac"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("거래처코드", "code", 1), "t")}${th(ftSort("은행과 계좌", "bank", 1), "t")}${th("예금주", "t")}${th(ftSort("마지막 이체", "sent"), "d")}${th("확인할 것", "wy")}${th(`<span class="vh">할 일</span>`, "act")}</tr></thead><tbody>${rows}</tbody></table>`) : `<p class="meta">아직 저장한 계좌가 없습니다.</p>`;
  return { k: "acc", name: `거래처 계좌 ${cnt(n)}곳`, title: `거래처 계좌 ${cnt(accs.length)}개`, lead: need ? `확인할 계좌가 ${cnt(need)}개 있습니다. 계좌번호는 끝 4자리만 보입니다.` : "거래처코드로 이어 이체 파일에 넣습니다. 계좌번호는 끝 4자리만 보입니다.",
    go: `<button type="button" class="btn" data-act="new">계좌 더하기</button>`,
    html: `${openX === "new" ? renderForm(s) : ""}${table}<div class="tool-row"><label class="tool-btn is-small">예전 거래처계좌.csv 한 번 가져오기<input type="file" id="pay-import" accept=".csv,text/csv"></label></div>` };
}

/** 나눠 보낼 금액 칸: 빈 칸은 0, 원 단위 정수만(못 읽으면 NaN → 입력 오류). */
export const parseWon = (t: string) => { if (isBlank(t)) return 0; const v = parseLooseAmount(t); return v !== null && Number.isInteger(v) ? v : NaN; };

export const BANKS = Object.keys(BANK_CODES);
const bankList = `<datalist id="pay-banks">${BANKS.map((b) => `<option value="${esc(b)}">`).join("")}</datalist>`;

function renderForm(s: TransferState): string {
  const o = s.open;
  if (!o || !s.accounts) return "";
  const d = o.draft, val = (k: string, was = "") => ` value="${esc(d?.fields[k] ?? was)}"`;
  const err = s.formError ? `<p class="tool-warn" role="alert">${say(s.formError)}</p>` : "";
  if (o.kind === "add") {
    const others = accsOf(s, o.key).length;
    return `<form class="pay-form" data-form="add">
  ${o.key ? `<p class="pay-form-head"><b>${esc(o.name || "거래처")}</b> <span class="meta">거래처코드 ${esc(o.code)} · 계좌 넣기</span></p>` : `<p class="pay-form-head"><b>계좌 더하기</b> <span class="meta">거래처는 거래처코드로 찾습니다</span></p>
  <div class="pay-fields pay-who"><label>거래처코드<input name="code" list="pay-trades" inputmode="numeric" autocomplete="off" required placeholder="위하고 거래처코드"${val("code")}></label><label>거래처 이름(자금계획에 있으면 비워도 됨)<input name="name" autocomplete="off"${val("name")}></label></div><datalist id="pay-trades">${(s.trades ?? []).map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join("")}</datalist>`}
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
  const need = checkedSum(s, o.key);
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
export const givenOf = (rows: { amount: string }[]) => rows.reduce((a, r) => a + (parseWon(r.amount) || 0), 0);

export const leftText = (need: number, given: number) =>
  given === need ? `나눈 합계 ${wonT(given)} — 지급액과 같습니다.` : `나눈 합계 ${wonT(given)} · 남은 금액 <b>${wonT(need - given)}</b>`;

/** 이번 파일에 넣는 지급 중 그 거래처코드의 합계. */
function checkedSum(s: TransferState, key: string) {
  return s.picks.filter((p) => !s.unchecked.has(p.id) && !s.skip?.has(p.key) && tradeKey(p.tradeCode) === key).reduce((a, p) => a + p.amount, 0);
}


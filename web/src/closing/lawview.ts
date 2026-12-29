// 「세법 기준」 부분: 계산에 쓰는 세법 값마다 지금 값·상태·조문 확인 결과를 보이고, 화면에서 확인하거나 고쳐 넣게 한다.
// 순서: 한 줄 결론 → 까닭 → 할 일과 효과 → 근거(값 목록) → 쉬운 뜻 → 세무사에게 물을 것.
import { lawUses } from "./dividend";
import { say, sayHtml } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { qField } from "./field";
import { articleLabel } from "./lawcheck";
import { checksLater, creditAsk, creditNumbers, creditStates } from "./creditlaw";
import { itemsFor, watchList, type WatchRow, type WatchStore } from "./lawwatch";
import { rule, ruleKind, ruleLabel, ruleRef, showRule, type RuleCause, type RuleKey, type RuleStatus } from "./rules";
import { toIso } from "../calc/util";
import { amt, cnt } from "../calc/money";

const iso = (d: string) => (/^\d{8}$/.test(d) ? toIso(d) : d || "모름");

/** year = 그 값의 해(주주 세금 기준은 배당을 지급하는 해), id = 화면 칸과 저장할 때의 이름(결산하는 해와 다른 해면 「열쇠@해」). */
export interface LawRow { key: RuleKey; year: number; id: string; label: string; shown: string; value: unknown; kind: string; status: RuleStatus; /** 그해가 오면 확인할 값(아직 오지 않은 해). */ later: boolean; cause: RuleCause | null; note: string; article: string; watch: string }
export interface LawModel {
  year: number; rows: LawRow[]; needs: number;
  /** 마지막으로 전부 확인을 해 본 결과 한 줄과 실패 이유. */
  last: string; fails: string[]; articles: number;
  /** 감면·공제 후보별 조문 대조 결과. */
  credits: { id: string; name: string; ok: boolean; confirmed: boolean; missing: boolean; ended: boolean; numbers: string; text: string }[];
}

/** 지금 확인할 줄인가. */
const asks = (r: LawRow) => r.status === "확인 필요" && !r.later;
/** 줄의 확인 상태 글. */
export const lawStatus = (r: LawRow) => (r.later ? `${r.year}년에 확인` : r.status);

/** rows: 방금 한 확인의 결과(없으면 저장된 기록으로 보인다). */
export function lawModel(year: number, store: WatchStore | undefined, rows?: WatchRow[], { payYear = year, foundedYear = null, thisYear = Infinity }: { payYear?: number; foundedYear?: number | null; thisYear?: number } = {}): LawModel {
  const failed = new Map((rows ?? []).filter((r) => r.state === "실패").map((r) => [r.tag, r.note]));
  const out: LawRow[] = lawUses(year, payYear).map(({ key, year: of }) => {
    const r = rule(key, of), article = articleLabel(ruleRef(key)), it = itemsFor(store, of)[article];
    const watch = failed.has(article) ? `조문을 못 받음: ${failed.get(article)}`
      : !it ? "조문을 아직 미수령"
      : `${iso(it.checkedAt)} 받음 · 시행 ${iso(it.effective)} · ${it.tmiss?.[key] ? `표의 값 일부가 법률·시행령·시행규칙에 안 보임` : it.miss[key] ? `지금 값이 법률·시행령·시행규칙에 안 보임(조문 숫자 ${it.nums})` : it.changedAt ? `${iso(it.changedAt)}에 글이 바뀐 것을 봄` : it.where?.[key] ? `${ruleKind(key) === "표" ? "표의 값이 있는 곳" : "지금 값이 있는 곳"}: ${it.where[key]}` : ruleKind(key) === "표" ? (it.tmiss === undefined ? "표의 값은 아직 조문과 대조하지 않음" : "글이 그대로임") : "지금 값이 조문에 있음"}${it.deleg === undefined ? " · 시행령은 아직 보지 않음" : it.deleg.length ? ` · 함께 본 시행령·시행규칙: ${it.deleg.slice(0, 6).join(", ")}${it.deleg.length > 6 ? ` 외 ${cnt(it.deleg.length - 6)}개` : ""}` : ""}`;
    return { key, year: of, id: of === year ? key : `${key}@${of}`, label: of === year ? ruleLabel(key) : `${ruleLabel(key)} · ${of}년에 지급하는 배당`, shown: showRule(key, r.value), value: r.value, kind: ruleKind(key), status: r.status, later: checksLater(r.status, of, thisYear), cause: r.cause, note: r.note, article, watch };
  });
  const t = store?.lastTry;
  const last = !t ? "아직 한 번도 확인하지 않았습니다."
    : `마지막 확인 ${iso(t.day)}(${t.year}년 값) · 조문 ${cnt(t.total)}개 가운데 ${cnt(t.got)}개 받음${t.got < t.total ? " — 못 받은 조문이 있어 다음에 사이트를 열 때 다시 합니다" : ""}`;
  return { year, rows: out, needs: out.filter(asks).length, last, fails: t?.fails ?? [], articles: watchList(year).length,
    credits: creditStates(year, foundedYear).map(({ c, s }) => ({ id: c.id, name: c.name, ok: s.ok, confirmed: !!s.confirmed, missing: !!s.missing, ended: !!s.ended, numbers: creditNumbers(c), text: s.text })) };
}

const WORDS: [string, string][] = [
  ["세법 기준", "세금 계산에 사용하는 세율·한도 같은 숫자입니다. 법이 바뀌면 이 숫자도 바뀝니다."],
  ["조문", "법의 한 조. 예: 법인세법 제55조에 법인세율이 적혀 있습니다."],
  ["시행일", "바뀐 법이 실제로 적용되기 시작하는 날."],
  ["자료확인", "법령 글이나 고시 같은 공개 자료로 확인한 값. 세무사 확인 전입니다."],
  ["세무사 확인", "세무사에게 물어 확인한 값."],
  ["확인 필요", "그해 값을 아직 확인하지 않았거나, 조문이 바뀌었거나, 지금 값이 조문에 보이지 않는 것."],
];
const ASK = [
  "「확인 필요」로 표시된 값이 결산하는 해에 그대로 맞는지, 바뀌었다면 새 값과 시행일",
  "값이 법률·시행령·시행규칙 어디에도 안 보인다고 나온 항목은 고시·별표 등으로 따로 정해졌는지, 그 값이 맞는지",
  "우리 회사에 특례(중소기업·창업 감면 등)로 다른 값이 적용되는 항목이 있는지",
];

// 값 고치기(2026-12-01 사용자: 글로 고치지 말고 숫자 등으로): 원·비율은 숫자 칸 하나, 구간은 「상한 원까지 세율 %」 줄들과 줄 더하기·빼기.
const pctNum = (r: number) => String(+(r * 100).toFixed(4));
const wonIn = (attr: string, v: string, label: string) =>
  `<input ${attr} type="text" inputmode="numeric" autocomplete="off" value="${v}" aria-label="${esc(label)}" class="law-won">`;
const pctIn = (attr: string, v: string, label: string) =>
  `<input ${attr} type="number" inputmode="decimal" min="0" max="100" step="any" value="${v}" aria-label="${esc(label)}" class="law-pct">`;
function bracketRow(hi: string, rate: string, label: string, last = false): string {
  return last
    ? `<tr data-br-last><td>그 위 전부</td><td>${pctIn("data-rate", rate, `${label} 맨 위 구간 세율`)} %</td><td></td></tr>`   // 입력 칸 옆 단위 글(금액 꼴 아님)
    : `<tr><td>${wonIn("data-hi", hi, `${label} 구간 상한`)} 원까지</td><td>${pctIn("data-rate", rate, `${label} 구간 세율`)} %</td><td><button type="button" class="law-del" data-br-del>빼기</button></td></tr>`;   // 입력 칸 옆 단위 글(금액 꼴 아님)
}
function valueInput(r: LawRow): string {
  if (r.kind === "표") return `<span class="meta">표는 코드에 들어 있어 값은 수정하지 않고 확인만 합니다.</span>`;
  if (r.kind === "원") return `<span class="law-num" data-rv="${r.id}" data-kind="원">${wonIn("data-n", amt(Number(r.value), ""), `${r.label} 금액`)} 원</span>`;   // 입력 칸 옆 단위 글(금액 꼴 아님)
  if (r.kind === "비율") return `<span class="law-num" data-rv="${r.id}" data-kind="비율">${pctIn("data-n", pctNum(Number(r.value)), `${r.label} 비율`)} %</span>`;   // 입력 칸 옆 단위 글(금액 꼴 아님)
  const rows = (r.value as [number, number][]).map(([hi, rate]) => bracketRow(amt(hi, ""), pctNum(rate), r.label, !Number.isFinite(hi))).join("");
  return `<div data-rv="${r.id}" data-kind="구간"><table class="law-br"><thead><tr><th>과세표준</th><th>세율</th><th></th></tr></thead><tbody>${rows}</tbody></table>
<button type="button" class="law-add" data-br-add>구간 한 행 추가</button></div>`;
}

function item(r: LawRow): string {
  const cls = asks(r) ? "is-check" : "is-in";
  const input = valueInput(r);
  return `<li class="law-item" data-hold="law-${r.id}"><label class="item-head"><input type="checkbox" data-rk="${r.id}"><span class="tag ${cls}">${lawStatus(r)}</span><b>${esc(r.label)}</b></label>
<p class="law-shown">${say(r.shown)}</p>
<details class="lines more" data-key="law-${r.id}"><summary>${esc(r.article)} · 근거 보기 · 값 수정</summary><div class="law-val">${input}</div><p class="meta">${say(`${r.watch}${r.note ? ` · ${r.note}` : ""}`)}</p></details></li>`;
}

type CreditRow = LawModel["credits"][number];
/** 감면·공제 후보(조문에 값이 안 보인 것·기한이 지났을 수 있는 것·확인한 것): 값은 고치지 않고 확인 근거만 남긴다. */
function creditItem(c: CreditRow): string {
  return `<li class="law-item" data-hold="law-credit-${esc(c.id)}"><label class="item-head"><input type="checkbox" data-rk="credit:${esc(c.id)}"><span class="tag ${c.ok ? "is-in" : "is-check"}">${c.ok ? "확인함" : "확인 필요"}</span><b>${esc(c.name)} 금액</b></label>
<p class="law-shown">${say(c.numbers || "금액은 세무사 계산")}</p>
<details class="lines more" data-key="law-credit-${esc(c.id)}"><summary>감면·공제 · 조문 대조 결과 보기</summary><p class="meta">${say(c.text)}</p></details></li>`;
}

export function renderLaw(m: LawModel, busy = ""): string {
  const need = m.rows.filter(asks), later = m.rows.filter((r) => r.later), rest = m.rows.filter((r) => r.status !== "확인 필요");
  // 조문(시행령·시행규칙 포함)에 금액이 안 보이거나 적용기한이 지났을 수 있는 것만 여기서 확인한다(아직 못 받은 것은 「지금 전부 확인」이 먼저).
  const cNeed = m.credits.filter(creditAsk), cDone = m.credits.filter((c) => c.confirmed);
  const n = (c: RuleCause) => need.filter((r) => r.cause === c).length;
  const borrowed = n("앞 해 값"), changed = n("조문 바뀜"), missing = n("조문에 안 보임"), unchecked = n("대조 안 함");
  const why = [borrowed ? `그해 값을 따로 확인하지 않아 앞 해 값을 쓰는 것 ${cnt(borrowed)}개` : "", changed ? `조문이 바뀐 것 ${cnt(changed)}개` : "", missing ? `지금 값이 조문에 안 보이는 것 ${cnt(missing)}개` : "", unchecked ? `그해 조문과 아직 대조하지 않은 표 ${cnt(unchecked)}개` : ""].filter(Boolean).join(", ");
  const credNeed = cNeed.length, noAmt = cNeed.filter((c) => c.missing).length;
  const why2 = [why, noAmt ? `조문에 금액이 안 보이는 감면·공제 ${cnt(noAmt)}개` : "", credNeed - noAmt ? `적용기한이 지났을 수 있는 감면·공제 ${cnt(credNeed - noAmt)}개` : ""].filter(Boolean).join(", ");
  const laterSay = later.length ? `<p class="meta">${say(`${later[0]!.year}년에 지급하는 배당의 세금 기준 ${cnt(later.length)}개는 ${later[0]!.year}년 법령으로만 확인할 수 있어, 그해에 확인합니다.`)}</p>` : "";
  const head = (m.needs || credNeed
    ? `<p><b>${m.year}년 세법 기준 ${cnt(m.rows.length)}개 가운데 ${cnt(m.needs)}개${credNeed ? `와 감면·공제 ${cnt(credNeed)}개` : ""}를 확인해야 합니다.</b></p><p class="meta">사유: ${esc(why2)}.</p>`
    : `<p><b>${m.year}년 세법 기준 ${cnt(m.rows.length - later.length)}개를 모두 확인했습니다.</b></p>`) + laterSay;
  const form = `<h3 id="c-lawvals">값 확인하고 저장</h3>
<form class="closing-form law-form">
${need.length + cNeed.length ? `<h4>확인 필요 ${cnt(need.length + cNeed.length)}개</h4><ul class="items">${need.map(item).join("")}${cNeed.map(creditItem).join("")}</ul>` : ""}
${later.length ? `<details class="lines" data-key="law-later"><summary>${later[0]!.year}년에 확인할 것 ${cnt(later.length)}개</summary><ul class="items">${later.map(item).join("")}</ul></details>` : ""}
<details class="lines" data-key="law-rest"><summary>확인된 것 ${cnt(rest.length + cDone.length)}개</summary><ul class="items">${rest.map(item).join("")}${cDone.map(creditItem).join("")}</ul></details>
<h4>체크한 항목 확인함으로 저장</h4>
${qField({ key: "by", attr: "data-law-by", label: "누구에게 확인했나요?", options: [["세무사", "세무사"], ["자료", "조문·고시 같은 자료"]], empty: null })}
${qField({ key: "src", attr: "data-law-src", label: "확인처", placeholder: "예: ○○세무회계, 국세청 고시" })}
${qField({ key: "who", attr: "data-law-who", label: "확인한 사람" })}
${qField({ key: "eff", attr: "data-law-eff", label: "시행일(아는 경우만)", kind: "date" })}
${qField({ key: "memo", attr: "data-law-memo", label: "메모(선택)", placeholder: "예: 시행령 제26조의8 별표 금액과 같음, 2026-12-02 전화 확인" })}
<button type="submit" class="tool-btn">체크한 항목 확인함으로 저장</button> <span class="meta" data-law-msg></span></form>`;
  return `<h3 id="c-law">세법 기준 확인</h3>
${head}
<h4>할 일과 효과</h4>
<ul class="notes"><li>${sayHtml(`「확인 필요」 값을 세무사에게 물어, 맞으면 체크만 하고 다르면 값을 수정해 반영한 뒤 저장합니다. 저장한 값은 바로 모든 세금 계산에 쓰입니다.`)}</li>
<li>확인하기 전에도 계산은 지금 값으로 하고, 그 값을 사용한 곳에 「확인 필요」라고 적습니다.</li>
<li>${sayHtml(`조문이 바뀌어도 값을 스스로 바꾸지 않습니다. 여기서 확인한 값만 사용합니다.`)}</li></ul>
<p><button type="button" class="tool-btn" data-law-all${busy ? " disabled" : ""}>지금 전부 확인</button> <span class="meta" data-law-all-msg>${esc(busy || m.last)}</span></p>
<p class="meta">${sayHtml(`국가법령정보센터에서 조문 ${cnt(m.articles)}개와, 그 조문을 번호로 부르는 시행령·시행규칙 조문을 함께 받아 지난번 글과 비교하고, 금액·비율에 지금 값이 있는지 봅니다. 오늘 시행 중인 최신 판을 받습니다. 1월과 7월에 사이트를 처음 열 때, 그리고 결산하는 해의 값이 비어 있을 때 스스로 합니다. 보내는 것은 법령 이름과 조문 번호뿐입니다.`)}</p>
${m.fails.length ? `<details class="lines" data-key="law-fails" open><summary>못 받은 조문 ${cnt(m.fails.length)}개와 이유</summary><ul class="notes">${m.fails.map((f) => `<li class="meta">${say(f)}</li>`).join("")}</ul></details>` : ""}
<details class="lines" data-key="law-words"><summary>용어 설명 ${cnt(WORDS.length)}개</summary><dl class="tax-words">${WORDS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${say(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="law-ask"><summary>세무사에게 확인할 것 ${cnt(ASK.length)}개</summary><ul class="notes">${ASK.map((t) => `<li>${say(t)}</li>`).join("")}</ul></details>
${form}
${m.credits.length ? `<h3 id="c-lawcredits">감면·공제 조문 대조</h3>
<p class="meta">${sayHtml(`법인세 감면·공제 ${cnt(m.credits.length)}개는 근거 조문과 그 시행령·시행규칙을 받아 계산에 사용하는 비율·금액이 어디에 있는지 비교합니다. 어디에도 없으면 세무사와 확인한 뒤 위 「값 확인하고 저장」에서 근거와 함께 저장하세요. ${m.credits.some((c) => !c.ok) ? `<b>대조하지 못한 ${cnt(m.credits.filter((c) => !c.ok).length)}개는 법인세 예상에 스스로 반영하지 않습니다.</b>` : "모두 대조했습니다."}`)}</p>
<details class="lines" data-key="law-credits"${m.credits.some((c) => !c.ok) ? " open" : ""}><summary>감면·공제 ${cnt(m.credits.length)}개 대조 결과</summary><ul class="items">${m.credits.map((c) =>
    `<li class="law-item"><span class="tag ${c.ok ? "is-in" : "is-check"}">${c.confirmed ? "확인함(근거)" : c.ok ? "대조함" : "확인 필요"}</span> <b>${esc(c.name)}</b><p class="meta">${say(c.text)}</p></li>`).join("")}</ul></details>` : ""}`;
}

/** 값 칸을 저장용 글(showRule 모양)로 읽는다. parseRule이 다시 값으로 바꾸고 검사한다. 칸이 없으면 null. */
export function readRuleInput(form: ParentNode, id: string): string | null {
  const box = form.querySelector<HTMLElement>(`[data-rv="${id}"]`);
  if (!box) return null;
  const v = (i: HTMLInputElement | null) => (i?.value ?? "").trim();
  const kind = box.dataset.kind;
  if (kind === "원") return `${v(box.querySelector("input[data-n]"))}원`;   // 저장 글 꼴(금액 꼴 아님)
  if (kind === "비율") return `${v(box.querySelector("input[data-n]"))}%`;   // 저장 글 꼴(금액 꼴 아님)
  return Array.from(box.querySelectorAll<HTMLTableRowElement>("tbody tr")).map((tr) =>
    `${tr.hasAttribute("data-br-last") ? "그 위" : `${v(tr.querySelector("input[data-hi]"))}원까지`} ${v(tr.querySelector("input[data-rate]"))}%`).join(" / ");   // 저장 글 꼴(금액 꼴 아님)
}

/** 세법 기준 칸 동작: 값을 고치면 그 항목을 체크하고, 금액은 쉼표를 넣어 보이며, 구간 줄을 더하고 뺀다. el에 한 번만 붙인다. */
export function wireLaw(el: HTMLElement): void {
  el.addEventListener("input", (ev) => {
    const t = ev.target as HTMLInputElement;
    const li = t.closest?.(".law-form .law-item");
    if (!li || !t.matches("input[data-n], input[data-hi], input[data-rate]")) return;
    const c = li.querySelector<HTMLInputElement>("input[data-rk]");
    if (c) c.checked = true;
    if (t.classList.contains("law-won")) {
      // 숫자만 남기고 쉼표를 다시 넣는다. 커서는 오른쪽에서 센 자리를 지킨다.
      const fromEnd = t.value.length - (t.selectionStart ?? t.value.length);
      const digits = t.value.replace(/\D/g, "");
      t.value = digits ? amt(Number(digits), "") : "";
      const at = Math.max(0, t.value.length - fromEnd);
      try { t.setSelectionRange(at, at); } catch { /* 일부 칸은 커서 위치를 못 줌 */ }
    }
  });
  el.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement;
    const li = t.closest?.<HTMLElement>(".law-form .law-item");
    if (!li) return;
    const tick = () => { li.dataset.dirty = ""; const c = li.querySelector<HTMLInputElement>("input[data-rk]"); if (c) c.checked = true; };
    if (t.closest("[data-br-add]")) {
      const body = li.querySelector("tbody"), last = body?.querySelector("tr[data-br-last]");
      if (!body || !last) return;
      const label = li.querySelector("b")?.textContent ?? "";
      last.insertAdjacentHTML("beforebegin", bracketRow("", "", label));
      (last.previousElementSibling?.querySelector("input[data-hi]") as HTMLInputElement | null)?.focus();
      tick();
    } else if (t.closest("[data-br-del]")) {
      t.closest("tr")?.remove();
      tick();
    }
  });
}

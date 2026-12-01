// 「세법 기준」 부분: 계산에 쓰는 세법 값마다 지금 값·상태·조문 확인 결과를 보이고, 화면에서 확인하거나 고쳐 넣게 한다.
// 순서: 한 줄 결론 → 까닭 → 할 일과 효과 → 근거(값 목록) → 쉬운 뜻 → 세무사에게 물을 것.
import { articleLabel } from "./lawcheck";
import { creditLawState, creditLaws } from "./creditlaw";
import { watchList, type WatchRow, type WatchStore } from "./lawwatch";
import { RULE_KEYS, rule, ruleKind, ruleLabel, ruleRef, showRule, type RuleKey, type RuleStatus } from "./rules";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const iso = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d || "모름");

export interface LawRow { key: RuleKey; label: string; shown: string; kind: string; status: RuleStatus; note: string; article: string; watch: string }
export interface LawModel {
  year: number; rows: LawRow[]; needs: number;
  /** 마지막으로 전부 확인을 해 본 결과 한 줄과 실패 이유. */
  last: string; fails: string[]; articles: number;
  /** 감면·공제 후보별 조문 대조 결과. */
  credits: { name: string; ok: boolean; text: string }[];
}

/** rows: 방금 한 확인의 결과(없으면 저장된 기록으로 보인다). */
export function lawModel(year: number, store: WatchStore | undefined, rows?: WatchRow[]): LawModel {
  const failed = new Map((rows ?? []).filter((r) => r.state === "실패").map((r) => [r.tag, r.note]));
  const out: LawRow[] = RULE_KEYS.map((key) => {
    const r = rule(key, year), article = articleLabel(ruleRef(key)), it = store?.items[article];
    const watch = failed.has(article) ? `조문을 못 받음: ${failed.get(article)}`
      : !it ? "조문을 아직 받지 않음"
      : `${iso(it.checkedAt)} 받음 · 시행 ${iso(it.effective)} · ${it.miss[key] ? `지금 값이 조문에 안 보임(조문 숫자 ${it.nums})` : it.changedAt ? `${iso(it.changedAt)}에 글이 바뀐 것을 봄` : ruleKind(key) === "표" ? "글이 그대로임" : "지금 값이 조문에 있음"}`;
    return { key, label: ruleLabel(key), shown: showRule(key, r.value), kind: ruleKind(key), status: r.status, note: r.note, article, watch };
  });
  const t = store?.lastTry;
  const last = !t ? "아직 한 번도 확인하지 않았습니다."
    : `마지막 확인 ${iso(t.day)}(${t.year}년 값) · 조문 ${t.total}개 가운데 ${t.got}개 받음${t.got < t.total ? " — 못 받은 조문이 있어 다음에 사이트를 열 때 다시 합니다" : ""}`;
  return { year, rows: out, needs: out.filter((r) => r.status === "확인 필요").length, last, fails: t?.fails ?? [], articles: watchList(year).length,
    credits: creditLaws(year).flatMap((c) => { const st = creditLawState(c.id, year); return st ? [{ name: c.name, ok: st.ok, text: st.text }] : []; }) };
}

const WORDS: [string, string][] = [
  ["세법 기준", "세금 계산에 쓰는 세율·한도 같은 숫자입니다. 법이 바뀌면 이 숫자도 바뀝니다."],
  ["조문", "법의 한 조. 예: 법인세법 제55조에 법인세율이 적혀 있습니다."],
  ["시행일", "바뀐 법이 실제로 적용되기 시작하는 날."],
  ["자료확인", "법령 글이나 고시 같은 공개 자료로 확인한 값. 세무사 확인 전입니다."],
  ["세무사 확인", "세무사에게 물어 확인한 값."],
  ["확인 필요", "그해 값을 아직 확인하지 않았거나, 조문이 바뀌었거나, 지금 값이 조문에 보이지 않는 것."],
];
const ASK = [
  "「확인 필요」로 표시된 값이 결산하는 해에 그대로 맞는지, 바뀌었다면 새 값과 시행일",
  "값이 조문에 안 보인다고 나온 항목은 시행령·고시로 따로 정해졌는지",
  "우리 회사에 특례(중소기업·창업 감면 등)로 다른 값이 적용되는 항목이 있는지",
];

function item(r: LawRow): string {
  const cls = r.status === "확인 필요" ? "is-check" : "is-in";
  const input = r.kind === "표"
    ? `<span class="meta">표는 코드에 들어 있어 값은 고치지 않고 확인만 합니다.</span>`
    : r.kind === "구간"
      ? `<textarea data-rv="${r.key}" rows="${Math.min(8, Math.ceil(r.shown.length / 30) + 1)}" aria-label="${esc(r.label)} 값">${esc(r.shown)}</textarea>`
      : `<input data-rv="${r.key}" type="text" value="${esc(r.shown)}" aria-label="${esc(r.label)} 값">`;
  return `<li class="law-item"><label class="item-head"><input type="checkbox" data-rk="${r.key}"><span class="tag ${cls}">${r.status}</span><b>${esc(r.label)}</b></label>
<div class="law-val">${input}</div>
<p class="meta">${esc(r.article)} · ${esc(r.watch)}${r.note ? ` · ${esc(r.note)}` : ""}</p></li>`;
}

export function renderLaw(m: LawModel, busy = ""): string {
  const need = m.rows.filter((r) => r.status === "확인 필요"), rest = m.rows.filter((r) => r.status !== "확인 필요");
  const borrowed = need.filter((r) => /개정 확인 필요/.test(r.note)).length;
  const changed = need.filter((r) => /조문이 바뀜/.test(r.note)).length;
  const missing = need.filter((r) => /조문에 안 보임/.test(r.note)).length;
  const why = [borrowed ? `${m.year}년 값을 따로 확인하지 않아 앞 해 값을 쓰는 것 ${borrowed}개` : "", changed ? `조문이 바뀐 것 ${changed}개` : "", missing ? `지금 값이 조문에 안 보이는 것 ${missing}개` : ""].filter(Boolean).join(", ");
  const head = m.needs
    ? `<p><b>${m.year}년 세법 기준 ${m.rows.length}개 가운데 ${m.needs}개를 확인해야 합니다.</b></p><p class="meta">까닭: ${esc(why)}.</p>`
    : `<p><b>${m.year}년 세법 기준 ${m.rows.length}개를 모두 확인했습니다.</b></p>`;
  const form = `<form class="closing-form law-form">
${need.length ? `<h4>확인 필요 ${need.length}개</h4><ul class="items">${need.map(item).join("")}</ul>` : ""}
<details class="lines" data-key="law-rest"><summary>확인된 것 ${rest.length}개</summary><ul class="items">${rest.map(item).join("")}</ul></details>
<h4>체크한 항목 확인함으로 저장</h4>
<label class="q"><span class="q-label">누구에게 확인했나요?</span><select data-law-by><option value="세무사">세무사</option><option value="자료">조문·고시 같은 자료</option></select></label>
<label class="q"><span class="q-label">확인한 곳</span><input data-law-src type="text" placeholder="예: ○○세무회계, 국세청 고시"></label>
<label class="q"><span class="q-label">확인한 사람</span><input data-law-who type="text"></label>
<label class="q"><span class="q-label">시행일(아는 경우만)</span><input data-law-eff type="date"></label>
<button type="submit" class="tool-btn">체크한 항목 확인함으로 저장</button> <span class="meta" data-law-msg></span></form>`;
  return `<h3 id="c-law">세법 기준 확인</h3>
${head}
<h4>할 일과 효과</h4>
<ul class="notes"><li>「확인 필요」 값을 세무사에게 물어, 맞으면 체크만 하고 다르면 값을 고쳐 넣은 뒤 저장합니다. 저장한 값은 바로 모든 세금 계산에 쓰입니다.</li>
<li>확인하기 전에도 계산은 지금 값으로 하고, 그 값을 쓴 곳에 「확인 필요」라고 적습니다.</li>
<li>조문이 바뀌어도 값을 스스로 바꾸지 않습니다. 여기서 확인한 값만 씁니다.</li></ul>
<p><button type="button" class="tool-btn" data-law-all${busy ? " disabled" : ""}>지금 전부 확인</button> <span class="meta" data-law-all-msg>${esc(busy || m.last)}</span></p>
<p class="meta">국가법령정보센터에서 조문 ${m.articles}개를 받아 지난번 글과 견주고, 조문 속 금액·비율에 지금 값이 있는지 봅니다. 1월과 7월에 사이트를 처음 열 때, 그리고 결산하는 해의 값이 비어 있을 때 스스로 합니다. 보내는 것은 법령 이름과 조문 번호뿐입니다.</p>
${m.fails.length ? `<details class="lines" data-key="law-fails" open><summary>못 받은 조문 ${m.fails.length}개와 이유</summary><ul class="notes">${m.fails.map((f) => `<li class="meta">${esc(f)}</li>`).join("")}</ul></details>` : ""}
${form}
${m.credits.length ? `<h4>감면·공제 조문 대조</h4>
<p class="meta">법인세 감면·공제 ${m.credits.length}개는 근거 조문을 받아 계산에 쓰는 비율·금액이 조문에 그대로 있는지 견줍니다. ${m.credits.some((c) => !c.ok) ? `<b>대조하지 못한 ${m.credits.filter((c) => !c.ok).length}개는 법인세 예상에 스스로 넣지 않습니다.</b>` : "모두 대조했습니다."}</p>
<details class="lines" data-key="law-credits"${m.credits.some((c) => !c.ok) ? " open" : ""}><summary>감면·공제 ${m.credits.length}개 대조 결과</summary><ul class="items">${m.credits.map((c) =>
    `<li class="law-item"><span class="tag ${c.ok ? "is-in" : "is-check"}">${c.ok ? "대조함" : "확인 필요"}</span> <b>${esc(c.name)}</b><p class="meta">${esc(c.text)}</p></li>`).join("")}</ul></details>` : ""}
<details class="lines" data-key="law-words"><summary>쉬운 뜻 ${WORDS.length}개</summary><dl class="tax-words">${WORDS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="law-ask"><summary>세무사에게 확인할 것 ${ASK.length}개</summary><ul class="notes">${ASK.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`;
}

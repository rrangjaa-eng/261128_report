// 「정한 값」 한 장의 움직임(시안 승인 2026-12-28): 고르면 바로 저장하고 되돌리기 · 묶음 접기 · 표 안 찾기 · 값 파일(CSV) 올리기.
// 목록과 저장 규칙은 values.ts, 그리기는 valuesview.ts, 저장소와 다시 계산은 ui.ts(ValuesHost)가 한다.
import { escapeHtmlValue as esc } from "../escape";
import { cnt, wonT } from "../calc/money";
import { dropCleared, type ClosingModel } from "./build";
import { corpTaxCsvAnswers, creditSettingsAnswers, dividendSettingsAnswers, fixedAssetCsvAnswers, oldFileKind, shareholderCsvAnswers } from "./oldinput";
import { addHolder, dropHolder, findValues, isNumeric, missingAmount, setValue, valuesDiff, type ValueChange, type ValueItem, type ValueSet } from "./values";
import { toast } from "../toast";

type Answers = Record<string, unknown>;

/** 예전 프로그램 파일 → 답에 합칠 것. 주주는 기존 주주 칸을 모두 바꾼다. */
export function importAnswers(kind: string, text: string, year: number): { answers: Record<string, string | number>; note: string; clear: string[]; store?: Record<string, unknown> } {
  if (kind === "divset") return { ...dividendSettingsAnswers(text), clear: [] };
  if (kind === "creditset") return { ...creditSettingsAnswers(text), clear: [] };
  if (kind === "corptax") return { ...corpTaxCsvAnswers(text, year), clear: [] };
  if (kind === "fixedassets") return { ...fixedAssetCsvAnswers(text, year), clear: [] };
  if (kind === "shareholders") return { ...shareholderCsvAnswers(text), clear: ["sh_", "shareholders"] };
  return { answers: {}, note: "모르는 파일 종류입니다.", clear: [] };
}

// ───────── 값 파일 읽기 ─────────

export interface ReadFiles { files: { name: string; used: boolean; note: string }[]; parts: ReturnType<typeof importAnswers>[]; /** 답이 아닌 저장 값(최소 보유현금) */ store: Record<string, unknown> }
/** 고른 파일들을 읽기만 한다. 종류는 파일 이름으로 가른다. */
export function readFiles(files: { name: string; text: string }[], year: number): ReadFiles {
  const out: ReadFiles = { files: [], parts: [], store: {} };
  for (const f of files) {
    const k = oldFileKind(f.name);
    if ("why" in k) { out.files.push({ name: f.name, used: false, note: `${k.why}.` }); continue; }
    const r = importAnswers(k.kind, f.text, year), used = !!Object.keys(r.answers).length || !!Object.keys(r.store ?? {}).length;
    out.files.push({ name: f.name, used, note: r.note });
    if (used) { out.parts.push(r); Object.assign(out.store, r.store ?? {}); }
  }
  return out;
}
export const applyPlan = (got: ReadFiles, answers: Answers): void => { for (const r of got.parts) { dropCleared(answers, r.clear); Object.assign(answers, r.answers); } };
const STORE_NAMES: Record<string, string> = { minCash: "최소 보유현금" };
/** 넣으면 바뀌는 값만(지금 → 파일). store = 답이 아닌 저장 값의 지금 값. */
export function valuesPlan(got: ReadFiles, answers: Answers, store: Record<string, unknown>, vs: ValueItem[]): ValueChange[] {
  const next = { ...answers }, show = (x: unknown) => (typeof x === "number" ? cnt(x) : x == null ? "—" : String(x));
  applyPlan(got, next);
  return [...valuesDiff(answers, next, vs), ...Object.entries(got.store).filter(([k, x]) => x !== store[k]).map(([k, x]) => ({ key: k, name: STORE_NAMES[k] ?? k, now: show(store[k]), next: show(x) }))];
}
/** 바뀐 열쇠만 앞 값으로. */
export function revert(answers: Answers, before: Answers, keys: string[]): void {
  for (const k of keys) { if (before[k] === undefined) delete answers[k]; else answers[k] = before[k]; }
}

/** 저장한 뒤 한 줄: 달라진 결과가 먼저, 없으면 정한 값. miss = 아직 빈 금액 칸의 이름. */
export function savedText(before: Pick<ClosingModel, "advice" | "yearEnd">, after: Pick<ClosingModel, "advice" | "yearEnd">, name: string, now: string, miss: string | null): string {
  if (miss) return `저장했습니다. ${miss}을 적으면 다시 계산합니다.`;
  const changed = ([["권장 배당이", before.advice?.amount, after.advice?.amount], ["더 낼 법인세가", before.yearEnd.payable, after.yearEnd.payable]] as const).find(([, a, b]) => a !== b);
  return changed ? `저장했습니다. ${changed[0]} ${wonT(changed[1] ?? null, "모름")}에서 ${wonT(changed[2] ?? null, "모름")}으로 바뀌었습니다.` : `저장했습니다. ${name}: ${now || "비움"}`;
}

// ───────── 움직임 ─────────

export interface ValuesHost {
  /** 다시 그리는 중인가. 적던 칸을 떼면 브라우저가 고침(change)을 알리는데, 다 적은 것이 아니므로 저장하지 않는다. */
  drawing(): boolean;
  /** 지금 화면의 해·모델·그해 답·정한 값 목록. 아직 못 그렸으면 null. */
  now(): { year: number; model: ClosingModel; answers: Answers; values: ValueItem[] } | null;
  /** year 해의 답을 고쳐 저장하고 다시 계산해 그린다. done = 저장을 끝낸 칸(그 칸의 적던 글은 버린다). */
  save(year: number, change: (a: Answers) => void, done?: Element | "all"): Promise<void>;
  getStore(k: string): Promise<unknown>;
  setStore(k: string, v: unknown): Promise<void>;
}

const CSV_FILES: readonly (readonly [string, string])[] = [
  ["법인세신고.csv", "작년 법인세 신고서, 중간예납"], ["고정자산.csv", "한 해 감가상각비, 그중 차량"], ["주주.csv", "주주 이름, 지분율, 다른 소득"],
  ["배당설정.csv", "배당 계획, 임원 규정"], ["신용평가.csv", "작년 평가서 값, 대표 신용점수"],
];

export function wireValues(el: HTMLElement, host: ValuesHost) {
  const open = new Set<string>();
  let hit: string | null = null, q = "";
  const pane = () => el.querySelector<HTMLElement>("[data-vals]");
  /** 접기와 찾기를 지금 상태대로 보인다(그린 뒤와 누를 때 모두). 찾는 중에는 맞는 줄만, 묶음은 펴서. */
  const apply = () => {
    const box = pane(), x = host.now();
    if (!box || !x) return;
    const find = q.trim() ? new Set(findValues(x.values, q).map((v) => v.key)) : null;
    const inFind = find ? new Set(x.values.filter((v) => find.has(v.key)).map((v) => v.set)) : null;
    box.querySelectorAll<HTMLElement>("tr.val").forEach((tr) => { tr.hidden = find ? !find.has(tr.dataset.v ?? "") : tr.dataset.in !== undefined && !!box.querySelector(`tr[data-fold="${tr.dataset.in}"]`) && !open.has(tr.dataset.in); });
    box.querySelectorAll<HTMLElement>("tr[data-fold]").forEach((tr) => { const s = tr.dataset.fold as ValueSet; tr.hidden = !!inFind && !inFind.has(s); tr.setAttribute("aria-expanded", String(!!find || open.has(s))); tr.classList.toggle("op", open.has(s)); });
    box.querySelectorAll<HTMLElement>("tr.gp").forEach((tr) => { let n = tr.nextElementSibling as HTMLElement | null, any = false; while (n && !n.matches("tr.gp")) { any ||= !n.hidden; n = n.nextElementSibling as HTMLElement | null; } tr.hidden = !!find && !any; });
    const none = box.querySelector<HTMLElement>("[data-values-none]");
    if (none) none.hidden = !find || find.size > 0;
    const f = box.querySelector<HTMLInputElement>("[data-values-find]");
    if (f && f.value !== q) f.value = q;
  };
  const fail = () => toast("저장하지 못했습니다. 새로고침한 뒤 다시 해 주세요.");
  /** 저장 한 길: 바꾸고, 달라진 것을 말하고, 되돌릴 수 있게 한다. 되돌리기는 그사이 결산할 해를 바꿔도 저장한 그 해에 한다. */
  const commit = async (change: (a: Answers) => void, say: (b: ClosingModel, a: ClosingModel, now: { answers: Answers; values: ValueItem[] }) => string, done?: Element | "all", store: Record<string, unknown> = {}) => {
    const b = host.now();
    if (!b) return;
    // 되돌릴 것은 이 저장이 바꾼 값뿐이다: 저장 직전 값과 견준다(화면과 견주면 그사이 다른 탭에서 고친 값·결산할 해까지 되돌린다).
    let before: Answers = {}, keys: string[] = [];
    const oldStore: Record<string, unknown> = {};
    try {
      for (const [k, v] of Object.entries(store)) { oldStore[k] = await host.getStore(k); await host.setStore(k, v); }
      await host.save(b.year, (x) => { before = { ...x }; change(x); keys = valuesDiff(before, x, b.values).map((c) => c.key); }, done);
    } catch { fail(); return; }
    const a = host.now();
    if (!a) return;
    toast(say(b.model, a.model, a), keys.length || Object.keys(store).length ? async () => {
      try { for (const [k, v] of Object.entries(oldStore)) await host.setStore(k, v ?? null); await host.save(b.year, (x) => revert(x, before, keys)); toast("되돌렸습니다."); } catch { fail(); }
    } : undefined);
  };
  const set = async (key: string, raw: string, field: Element) => {
    const x = host.now(), item = x?.values.find((v) => v.key === key);
    if (!x || !item) return;
    if (!setValue({ ...x.answers }, x.values, key, raw)) { toast(`${item.name}은(는) 숫자로 적어 주세요.`); (field as HTMLInputElement).setAttribute("aria-invalid", "true"); return; }
    let miss: string | null = null;
    await commit((a) => { setValue(a, x.values, key, raw); }, (b, a, now) => {
      const m = missingAmount(now.answers), it = now.values.find((v) => v.key === key);
      miss = m && isNumeric(m) && now.values.some((v) => v.key === m) && (key === m || m.startsWith(key)) ? m : null;
      return savedText(b, a, item.name, it?.text ?? "", miss ? now.values.find((v) => v.key === miss)!.name : null);
    }, field);
    if (miss) pane()?.querySelector<HTMLInputElement>(`input[data-set-value="${CSS.escape(miss)}"]`)?.focus({ preventScroll: true });
  };
  const fold = (s: string) => { if (open.has(s)) open.delete(s); else open.add(s); apply(); };

  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest("[data-vals]")) return;
    const b = t.closest<HTMLElement>("button[data-set-value]"), row = t.closest<HTMLElement>("tr[data-fold]"), del = t.closest<HTMLElement>("[data-holder-del]"), x = host.now();
    if (b) void set(b.dataset.setValue!, b.dataset.to ?? "", b);
    else if (t.closest("[data-holder-add]") && x) { open.add("shareholders"); void commit((a) => addHolder(a, x.values), () => "주주 한 명을 더했습니다. 이름과 지분율을 적어 주세요."); }
    else if (del && x) void commit((a) => dropHolder(a, x.values, del.dataset.holderDel!), () => "주주를 뺐습니다.");
    else if (t.closest("[data-csv-open]")) openCsv();
    else if (row && !t.closest("a, input, select")) fold(row.dataset.fold!);
  });
  el.addEventListener("keydown", (e) => { const t = e.target as HTMLElement; if ((e.key === "Enter" || e.key === " ") && t.matches("tr[data-fold]")) { e.preventDefault(); fold(t.dataset.fold!); } });
  el.addEventListener("change", (e) => { const t = e.target as HTMLInputElement; if (!host.drawing() && t.matches("input[data-set-value], select[data-set-value]")) void set(t.dataset.setValue!, t.value, t); });
  el.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.matches("[data-values-find]")) { q = t.value; hit = null; apply(); } });

  /** 값 파일 창: 고르면 읽어서 바뀌는 값만 보이고, 「넣기」를 눌러야 저장한다. */
  function openCsv() {
    const dlg = document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "csv-dialog" }));
    let got: ReadFiles | null = null;
    dlg.setAttribute("aria-label", "값 파일(CSV) 올리기");
    dlg.innerHTML = `<header><h2>값 파일(CSV) 올리기</h2><button type="button" class="tool-btn" data-csv-close>닫기</button></header>
<p>파일 이름으로 종류를 가립니다. 여러 개를 함께 고를 수 있고, 파일은 이 브라우저에서만 읽습니다.</p>
<table class="fs"><thead><tr><th>파일 이름</th><th>들어가는 값</th></tr></thead><tbody>${CSV_FILES.map(([f, t]) => `<tr><td>${f}</td><td>${t}</td></tr>`).join("")}</tbody></table>
<p><label class="tool-btn">파일 고르기<input type="file" accept=".csv,text/csv" multiple data-csv-file hidden></label></p><div data-csv-plan role="status"></div>`;
    dlg.addEventListener("close", () => dlg.remove());
    const plan = dlg.querySelector<HTMLElement>("[data-csv-plan]")!;
    dlg.addEventListener("change", async (e) => {
      const input = e.target as HTMLInputElement, x = host.now();
      if (!x || !input.files?.length) return;
      try {
        got = readFiles(await Promise.all(Array.from(input.files).map(async (f) => ({ name: f.name, text: await f.text() }))), x.year);
        const store: Record<string, unknown> = {};
        for (const k of Object.keys(got.store)) store[k] = await host.getStore(k);
        const xs = valuesPlan(got, x.answers, store, x.values), n = got.files.filter((f) => f.used).length;
        plan.innerHTML = `<p><b>파일 ${cnt(n)}개를 읽었습니다. ${xs.length ? `지금과 다른 값 ${cnt(xs.length)}개만 바뀝니다.` : "지금과 다른 값이 없습니다."}</b></p>
<ul class="notes">${got.files.map((f) => `<li>${esc(f.name)}: ${f.used ? "" : "넣지 않음. "}${esc(f.note)}</li>`).join("")}</ul>
${xs.length ? `<table class="fs"><thead><tr><th>정한 값</th><th class="n">지금</th><th class="n">파일</th></tr></thead><tbody>${xs.map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${esc(c.now)}</td><td class="n end">${esc(c.next)}</td></tr>`).join("")}</tbody></table>
<p class="csv-go"><button type="button" class="tool-btn" data-csv-close>그만두기</button><button type="button" class="tool-btn primary" data-csv-apply>${cnt(xs.length)}개 넣기</button></p>` : ""}`;
      } catch { got = null; plan.innerHTML = `<p class="tool-warn">파일을 읽지 못했습니다.</p>`; }
      input.value = "";
    });
    dlg.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("[data-csv-close]")) dlg.close();
      else if (t.closest("[data-csv-apply]") && got) { const g = got, n = t.textContent!.replace(/ 넣기$/, ""); dlg.close(); void commit((a) => applyPlan(g, a), () => `값 ${n}를 넣고 다시 계산했습니다.`, "all", g.store); }
    });
    dlg.showModal();
  }

  return {
    /** 그릴 때 쓸 상태. */
    view: () => ({ hit, open }),
    apply,
    /** #closing/vals/<값 또는 묶음> 으로 온 줄을 펴고 표시한다. 없으면 null. */
    goto(key: string | null): HTMLElement | null {
      const box = pane(), x = host.now();
      if (!box || !x) return null;
      hit = key; q = "";
      const s = x.values.find((v) => v.key === key)?.set ?? key;
      if (s && box.querySelector(`tr[data-fold="${CSS.escape(s)}"]`)) open.add(s);
      apply();
      box.querySelectorAll("tr.hit").forEach((r) => r.classList.remove("hit"));
      const rows = key ? Array.from(box.querySelectorAll<HTMLElement>(`tr[data-v="${CSS.escape(key)}"], tr[data-fold="${CSS.escape(key)}"], tr[data-in="${CSS.escape(key)}"]`)) : [];
      const at = rows.filter((r) => r.matches("[data-fold]") || r.dataset.v === key);
      (at.length ? at : rows).forEach((r) => r.classList.add("hit"));
      return rows[0] ?? null;
    },
  };
}

// 「정한 값」 한 장의 움직임(시안 승인 2026-12-28): 고르면 바로 저장하고 되돌리기 · 묶음 접기 · 표 안 찾기 · 값 파일(CSV) 올리기.
// 목록과 저장 규칙은 values.ts, 그리기는 valuesview.ts, 저장소와 다시 계산은 ui.ts(ValuesHost)가 한다.
import { sayHtml } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { cnt, wonT } from "../calc/money";
import { dropCleared, type ClosingModel } from "./build";
import { corpTaxCsvAnswers, creditSettingsAnswers, dividendSettingsAnswers, fixedAssetCsvAnswers, oldFileKind, shareholderCsvAnswers } from "./oldinput";
import { addHolder, dropHolder, findValues, isNumeric, missingAmount, setValue, valuesDiff, type ValueChange, type ValueItem, type ValueSet } from "./values";
import { isEdited, markSaved, sentFields } from "../report/sheet";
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
export function valuesPlan(got: ReadFiles, answers: Answers, store: Record<string, unknown>, vs: ValueItem[], year?: number): ValueChange[] {
  const next = { ...answers }, show = (x: unknown) => (typeof x === "number" ? cnt(x) : x == null ? "—" : String(x));
  applyPlan(got, next);
  return [...valuesDiff(answers, next, vs, year), ...Object.entries(got.store).filter(([k, x]) => x !== store[k]).map(([k, x]) => ({ key: k, name: STORE_NAMES[k] ?? k, now: show(store[k]), next: show(x) }))];
}
/** 바뀐 열쇠만 앞 값으로. 그사이 다른 창에서 다시 고친 칸(saved 와 다름)은 그대로 둔다. 돌린 칸 수. */
export function revert(answers: Answers, before: Answers, keys: string[], saved: Answers): number {
  let n = 0;
  for (const k of keys) {
    if (answers[k] !== saved[k]) continue;
    if (before[k] === undefined) delete answers[k]; else answers[k] = before[k];
    n++;
  }
  return n;
}

/** 저장한 뒤 한 줄: 달라진 결과가 먼저, 없으면 정한 값. miss = 아직 빈 금액 칸의 이름. */
export function savedText(before: Pick<ClosingModel, "advice" | "yearEnd">, after: Pick<ClosingModel, "advice" | "yearEnd">, name: string, now: string, miss: string | null): string {
  if (miss) return `저장했습니다. ${miss}을 적으면 다시 계산합니다.`;
  const changed = ([["권장 배당이", before.advice?.amount, after.advice?.amount], ["더 낼 법인세가", before.yearEnd.payable, after.yearEnd.payable]] as const).find(([, a, b]) => a !== b);
  return changed ? `저장했습니다. ${changed[0]} ${wonT(changed[1] ?? null, "모름")}에서 ${wonT(changed[2] ?? null, "모름")}으로 바뀌었습니다.` : `저장했습니다. ${name}: ${now || "비움"}`;
}

/** 이 날짜를 저장하면 안 되는 까닭(없으면 null). bad = 덜 적음(브라우저가 빈 글로 읽는다). 비운 것은 괜찮다. */
export function dateProblem(value: string, bad: boolean): string | null {
  if (bad) return "날짜를 끝까지 적어 주세요. 저장된 날짜는 그대로입니다.";
  const y = Number(value.slice(0, 4));
  return value && (y < 1900 || y > 2100) ? "연도를 네 자리로 적어 주세요. 저장된 날짜는 그대로입니다." : null;
}

/** 저장을 차례대로: 앞 저장과 다시 그리기가 끝난 뒤 다음 것을 한다(하나가 실패해도 이어 간다). */
export function inTurn(): (job: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (job) => (tail = tail.then(job, job));
}

/** 되돌릴 저장 값(답이 아닌 것, 예: 최소 보유현금). 지금 값이 내가 저장한 값과 같은 것만: 그사이 다른 창에서 다시 고친 값은 두어야 한다(revert 와 같은 규칙). */
export async function storeBack(get: (k: string) => Promise<unknown>, saved: Record<string, unknown>, before: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(saved)) if (JSON.stringify((await get(k)) ?? null) === JSON.stringify(saved[k] ?? null)) out[k] = before[k];
  return out;
}

// ───────── 움직임 ─────────

export interface ValuesHost {
  /** 다시 그리는 중인가. 적던 칸을 떼면 브라우저가 고침(change)을 알리는데, 다 적은 것이 아니므로 저장하지 않는다. */
  drawing(): boolean;
  /** 지금 화면의 해·모델·그해 답·정한 값 목록. 아직 못 그렸으면 null. */
  now(): { year: number; model: ClosingModel; answers: Answers; values: ValueItem[] } | null;
  /** year 해의 답을 고쳐 저장한다. */
  save(year: number, change: (a: Answers) => void): Promise<void>;
  /** 저장된 답으로 다시 계산해 그린다. 저장하지 않은 칸의 글은 남긴다. sent = 보낸 값(sentFields). */
  redraw(sent?: () => void): Promise<void>;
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
    box.querySelectorAll<HTMLElement>("tr.val").forEach((tr) => { tr.classList.toggle("ft-off", !!find && !find.has(tr.dataset.v ?? "")); tr.hidden = find ? !find.has(tr.dataset.v ?? "") : tr.dataset.in !== undefined && !!box.querySelector(`tr[data-fold="${tr.dataset.in}"]`) && !open.has(tr.dataset.in); });
    box.querySelectorAll<HTMLElement>("tr[data-fold]").forEach((tr) => { const s = tr.dataset.fold as ValueSet; tr.hidden = !!inFind && !inFind.has(s); tr.querySelector("button")!.setAttribute("aria-expanded", String(!!find || open.has(s))); tr.classList.toggle("op", open.has(s)); });
    box.querySelectorAll<HTMLElement>("tr.gp").forEach((tr) => { let n = tr.nextElementSibling as HTMLElement | null, any = false; while (n && !n.matches("tr.gp")) { any ||= !n.hidden; n = n.nextElementSibling as HTMLElement | null; } tr.hidden = !!find && !any; });
    const none = box.querySelector<HTMLElement>("[data-values-none]");
    if (none) none.hidden = !find || find.size > 0;
    const f = box.querySelector<HTMLInputElement>("[data-values-find]");
    if (f && f.value !== q) f.value = q;
  };
  const inOrder = inTurn();
  // 누르고 있는 단추를 다시 그려 바꾸면 누른 것이 사라진다: 손을 뗀 뒤(길어도 0.5초)에 그린다.
  let down = false;
  const up = () => { down = false; };
  document.addEventListener("pointerdown", () => { down = true; }, true);
  for (const k of ["pointerup", "pointercancel"]) document.addEventListener(k, up, true);
  const released = async () => { for (let i = 0; down && i < 25; i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 0)); };
  /** 저장하고 다시 그린다. 저장에 실패하면 답이 아닌 저장 값도 앞 값으로 돌리고 false. */
  const write = async (year: number, change: (a: Answers) => void, store: Record<string, unknown>, sent?: () => void): Promise<boolean> => {
    const old: [string, unknown][] = [];
    try {
      for (const [k, v] of Object.entries(store)) { old.push([k, await host.getStore(k)]); await host.setStore(k, v ?? null); }
      await host.save(year, change);
    } catch {
      let half = false;   // 앞 값으로 돌리지도 못함: 일부만 저장된 채다
      for (const [k, v] of old) { try { await host.setStore(k, v ?? null); } catch { half = true; } }
      toast(half ? "일부만 저장됐습니다. 새로고침한 뒤 정한 값을 확인해 주세요." : "저장하지 못했습니다. 새로고침한 뒤 다시 해 주세요.");
      return false;
    }
    await released();
    try { await host.redraw(sent); } catch { toast("저장했지만 화면을 다시 계산하지 못했습니다. 새로고침해 주세요."); return false; }
    return true;
  };
  /** 저장 한 길: 바꾸고, 달라진 것을 말하고, 되돌릴 수 있게 한다. 해는 고친 그 순간의 해, 목록은 차례가 왔을 때의 것. 되돌리기도 그 해에 한다. 저장했으면 true. */
  const commit = (change: (a: Answers, vs: ValueItem[]) => void, words: (b: ClosingModel, a: ClosingModel, now: { answers: Answers; values: ValueItem[] }) => string, store: Record<string, unknown> = {}, sent?: () => void) => {
    const at = host.now();
    let ok = false;
    return inOrder(async () => {
      if (!at) return;
      const now = host.now(), b = now?.year === at.year ? now : at, oldStore: Record<string, unknown> = {};
      // 되돌릴 것은 이 저장이 바꾼 값뿐이다: 저장 직전 값과 견준다(화면과 견주면 그사이 다른 탭에서 고친 값·결산할 해까지 되돌린다).
      let before: Answers = {}, saved: Answers = {}, keys: string[] = [];
      for (const k of Object.keys(store)) oldStore[k] = await host.getStore(k);
      ok = await write(at.year, (x) => { before = { ...x }; change(x, b.values); saved = { ...x }; keys = valuesDiff(before, x, b.values).map((c) => c.key); }, store, sent);
      const a = host.now();
      if (!ok || !a) return;
      toast(a.year === at.year ? words(b.model, a.model, a) : `${at.year}년 결산에 저장했습니다.`, keys.length || Object.keys(store).length
        ? () => void inOrder(async () => {
          let back: Record<string, unknown>, n = 0;
          try { back = await storeBack(host.getStore, store, oldStore); } catch { toast("되돌리지 못했습니다. 새로고침한 뒤 다시 확인해 주세요."); return; }
          if (await write(at.year, (x) => { n = revert(x, before, keys, saved) + Object.keys(back).length; }, back)) toast(n ? "되돌렸습니다." : "그사이 다른 창에서 고친 값이라 되돌리지 않았습니다.");
        }) : undefined);
    }).then(() => ok);
  };
  type Field = HTMLInputElement | HTMLSelectElement;
  const set = async (key: string, raw: string, field?: Field) => {
    const x = host.now(), item = x?.values.find((v) => v.key === key);
    if (!x || !item) return;
    if (!setValue({ ...x.answers }, x.values, key, raw)) { toast(`${item.name}은(는) 숫자로 적어 주세요.`); field?.setAttribute("aria-invalid", "true"); return; }
    // 이제 이 글은 적던 글이 아니라 저장한 글이다: 다시 그릴 때 옮기지 않는다(되돌린 뒤에도 남지 않게).
    const was = field instanceof HTMLInputElement ? field.defaultValue : null;
    if (field) { markSaved(field); field.removeAttribute("aria-invalid"); }
    let miss: string | null = null;
    const ok = await commit((a, vs) => { setValue(a, vs, key, raw); }, (b, a, now) => {
      const m = missingAmount(now.answers), it = now.values.find((v) => v.key === key);
      miss = m && isNumeric(m) && now.values.some((v) => v.key === m) && (key === m || m.startsWith(key)) ? m : null;
      return it?.odd ? `저장했습니다. ${it.odd}` : savedText(b, a, item.name, it?.text ?? "", miss ? now.values.find((v) => v.key === miss)!.name : null);
    });
    if (!ok && was !== null && field instanceof HTMLInputElement) field.defaultValue = was;   // 저장하지 못한 글은 다시 「적던 글」
    // 비어 있는 금액 칸으로 데려간다. 이미 다른 칸을 적고 있으면 그대로 둔다.
    const act = document.activeElement as HTMLElement | null, busy = !!act?.matches("input[data-set-value], select[data-set-value]") && act.dataset.setValue !== key;
    if (miss && !busy) pane()?.querySelector<HTMLInputElement>(`input[data-set-value="${CSS.escape(miss)}"]`)?.focus({ preventScroll: true });
  };
  const fold = (s: string) => { if (open.has(s)) open.delete(s); else open.add(s); apply(); };

  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest("[data-vals]")) return;
    const b = t.closest<HTMLElement>("button[data-set-value]"), row = t.closest<HTMLElement>("tr[data-fold]"), del = t.closest<HTMLElement>("[data-holder-del]"), x = host.now();
    if (b) void set(b.dataset.setValue!, b.dataset.to ?? "");
    else if (t.closest("[data-holder-add]") && x) { open.add("shareholders"); void commit((a, vs) => addHolder(a, vs), () => "주주 한 명을 더했습니다. 이름과 지분율을 적어 주세요."); }
    else if (del && x) void commit((a, vs) => dropHolder(a, vs, del.dataset.holderDel!), () => "주주를 뺐습니다.");
    else if (t.closest("[data-csv-open]")) openCsv();
    else if (row && !t.closest("a, input, select")) fold(row.dataset.fold!);
  });
  // 적는 칸은 칸을 떠나거나 Enter 를 누를 때 저장한다. 브라우저의 change 는 쓰지 않는다: 다시 그리며 옮겨 준 글에는 오지 않고,
  // 날짜는 연도를 한 글자 적을 때마다(0002년) 온다. 달력에서 고른 날짜(키를 누르지 않음)와 고르는 목록만 change 로 바로 저장한다.
  let keyed = false;   // 지금 날짜 칸을 키보드로 적는 중
  const leave = (t: HTMLInputElement) => {
    keyed = false;
    const why = t.type === "date" ? dateProblem(t.value, t.validity.badInput) : null;
    if (why) { toast(why); t.setAttribute("aria-invalid", "true"); } else if (isEdited(t)) void set(t.dataset.setValue!, t.value, t);
  };
  const typing = (e: Event) => { const t = e.target as HTMLInputElement; return !host.drawing() && t.matches("input[data-set-value]") ? t : null; };
  el.addEventListener("keydown", (e) => { const t = typing(e); if (!t || e.isComposing) return; if (e.key === "Enter") leave(t); else if (e.key !== "Tab") keyed = true; });
  el.addEventListener("focusout", (e) => { const t = typing(e); if (t && document.activeElement !== t) leave(t); });   // 다른 창으로 간 것은 떠난 것이 아니다
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (host.drawing() || !t.matches("select[data-set-value], input[type=date][data-set-value]")) return;
    if (t instanceof HTMLSelectElement) void set(t.dataset.setValue!, t.value, t); else if (!keyed) leave(t);
  });
  el.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.matches("[data-values-find]")) { q = t.value; hit = null; apply(); } });

  /** 값 파일 창: 고르면 읽어서 바뀌는 값만 보이고, 「넣기」를 눌러야 저장한다. */
  function openCsv() {
    const dlg = document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "csv-dialog" }));
    let got: ReadFiles | null = null;
    dlg.setAttribute("aria-label", "값 파일(CSV) 올리기");
    dlg.innerHTML = `<header><h2>값 파일(CSV) 올리기</h2><button type="button" class="tool-btn" data-csv-close>닫기</button></header>
<p>${sayHtml(`파일 이름으로 종류를 가립니다. 여러 개를 함께 고를 수 있고, 파일은 이 브라우저에서만 읽습니다.`)}</p>
<table class="fs"><thead><tr><th>파일 이름</th><th>들어가는 값</th></tr></thead><tbody>${CSV_FILES.map(([f, t]) => `<tr><td>${f}</td><td>${t}</td></tr>`).join("")}</tbody></table>
<p><label class="tool-btn">파일 고르기<input type="file" accept=".csv,text/csv" multiple data-csv-file></label></p><div data-csv-plan role="status"></div>`;
    dlg.addEventListener("close", () => dlg.remove());
    const plan = dlg.querySelector<HTMLElement>("[data-csv-plan]")!;
    dlg.addEventListener("change", async (e) => {
      const input = e.target as HTMLInputElement, x = host.now();
      if (!x || !input.files?.length) return;
      try {
        got = readFiles(await Promise.all(Array.from(input.files).map(async (f) => ({ name: f.name, text: await f.text() }))), x.year);
        const store: Record<string, unknown> = {};
        for (const k of Object.keys(got.store)) store[k] = await host.getStore(k);
        const xs = valuesPlan(got, x.answers, store, x.values, x.year), n = got.files.filter((f) => f.used).length;
        plan.innerHTML = `<p>${sayHtml(`<b>파일 ${cnt(n)}개를 읽었습니다. ${xs.length ? `지금과 다른 값 ${cnt(xs.length)}개만 바뀝니다.` : "지금과 다른 값이 없습니다."}</b>`)}</p>
<ul class="notes">${got.files.map((f) => `<li>${esc(f.name)}: ${f.used ? "" : "넣지 않음. "}${esc(f.note)}</li>`).join("")}</ul>
${xs.length ? `<table class="fs"><thead><tr><th>정한 값</th><th class="n">지금</th><th class="n">파일</th></tr></thead><tbody>${xs.map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${esc(c.now)}</td><td class="n end">${esc(c.next)}${c.odd ? `<div class="wr">${sayHtml(esc(c.odd))}</div>` : ""}</td></tr>`).join("")}</tbody></table>
<p class="csv-go"><button type="button" class="tool-btn" data-csv-close>그만두기</button><button type="button" class="tool-btn primary" data-csv-apply>${cnt(xs.length)}개 넣기</button></p>` : ""}`;
      } catch { got = null; plan.innerHTML = `<p class="tool-warn">파일을 읽지 못했습니다.</p>`; }
      input.value = "";
    });
    dlg.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("[data-csv-close]")) dlg.close();
      else if (t.closest("[data-csv-apply]") && got) { const g = got, n = t.textContent!.replace(/ 넣기$/, ""); dlg.close(); void commit((a) => applyPlan(g, a), () => `값 ${n}를 넣고 다시 계산했습니다.`, g.store, sentFields(el, el)); }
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

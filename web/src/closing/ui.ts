// 결산 칸을 화면에 붙인다. 답과 받은 조문 기록은 이 브라우저 저장소에만 둔다(서버로 보내지 않음).
// 조문 확인 단추만 밖으로 나간다: 서버(/api/law-oc)에서 OC 를 받고, 확장이 이 PC 에서 법령 이름·조문 번호만 보내 받는다.
import type { Backend, Captures } from "../localstore";
import { buildClosing, type ClosingAnswers } from "./build";
import { renderClosing, type Part } from "./view";
import type { ClosingModel } from "./build";
import { compareArticle, fetchArticle, type ArticleResult, type Ask } from "./lawcheck";

const ANSWERS = "closing-answers", ARTICLES = "closing-articles";
const NUMERIC = new Set(["closingYear", "carryLoss", "headcountNow", "headcountPrev", "cr_exp", "prevRevenue", "bg_growth", "bg_raise", "bg_inflation", "cashDividend"]);

/** 칸 값 → 답. 빈 칸·못 읽는 숫자는 모름(넣지 않음). */
export function parseAnswers(entries: [string, string][]): ClosingAnswers {
  const out: Record<string, string | number> = {};
  for (const [k, raw] of entries) {
    const v = raw.trim();
    if (!v) continue;
    if (NUMERIC.has(k)) {
      const n = Number(v.replace(/,/g, ""));
      if (Number.isFinite(n)) out[k] = n;
    } else out[k] = v;
  }
  return out as ClosingAnswers;
}

export const loadAnswers = async (b: Backend) => ((await b.get(ANSWERS)) as ClosingAnswers | undefined) ?? {};
export const saveAnswers = (b: Backend, a: ClosingAnswers) => b.set(ANSWERS, a);

const day = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : "시행일 모름");

export function lawStateText(r: ArticleResult, cmp?: ReturnType<typeof compareArticle>): string {
  if (!r.ok) return `조문을 못 받음: ${r.reason}`;
  const c = cmp === "바뀜" ? "바뀜 — 계산 기준을 세무사와 다시 확인하세요" : cmp ?? "";
  return `${day(r.effective)} 시행${c ? ` · ${c}` : ""}`;
}

type Saved = Record<string, { hash: string; effective: string }>;
const keyOf = (r: { law: string; jo: number; sub: number }) => `${r.law}|${r.jo}|${r.sub}`;

/**
 * 받은 조문을 '기준 글'과 비교한다. 기준은 처음 받은 글이고, 사용자가 확인(confirmArticle)할 때만 바뀐다.
 * 그래서 한번 바뀌면 확인할 때까지 계속 '바뀜'으로 보인다.
 */
export async function recordArticle(b: Backend, r: ArticleResult): Promise<{ text: string; changed: boolean }> {
  if (!r.ok) return { text: lawStateText(r), changed: false };
  const all = ((await b.get(ARTICLES)) as Saved | undefined) ?? {};
  const cmp = compareArticle(all[keyOf(r)], r);
  if (cmp === "처음 받음") {
    all[keyOf(r)] = { hash: r.hash, effective: r.effective };
    await b.set(ARTICLES, all);
    return { text: `${day(r.effective)} 시행 · 처음 받음(이 글을 기준으로 둠)`, changed: false };
  }
  return { text: lawStateText(r, cmp), changed: cmp === "바뀜" };
}

/** 바뀐 조문을 세무사와 확인한 뒤 새 글을 기준으로 둔다. */
export async function confirmArticle(b: Backend, r: { law: string; jo: number; sub: number; hash: string; effective: string }) {
  const all = ((await b.get(ARTICLES)) as Saved | undefined) ?? {};
  all[keyOf(r)] = { hash: r.hash, effective: r.effective };
  await b.set(ARTICLES, all);
}

/** 오늘(서울) YYYYMMDD. */
const todaySeoul = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()).replace(/-/g, "");

/** 칸 하나를 만든다(이벤트는 한 번만 붙임). show(자료) 로 다시 그린다. */
/** onModel: 결산 답을 저장해 다시 계산한 뒤 새 결산 모델을 넘긴다(현황 「법인세 더 낼 돈」을 같이 바꾸려고). */
export function makeClosing(el: HTMLElement, backend: Backend, ask: Ask, onModel: (m: ClosingModel | null) => void = () => {}) {
  let captures: Captures = {};
  let today = todaySeoul();
  let part: Part = "tax";
  let model: ClosingModel | null = null;
  type F = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const fieldsIn = (root: ParentNode) => Array.from(root.querySelectorAll<F>("[data-q]"));

  /** keep: 저장하지 않은 칸의 글(제출한 폼 밖). 펼친 칸(details)은 순서로 기억해 다시 펼친다. */
  const draw = async (keep: Record<string, string> = {}) => {
    // 펼친 칸 기억: data-key 가 있는 것은 이름으로, 없는 것은 그들끼리의 순서로(앞에 칸이 생겨도 밀리지 않게).
    const all = () => Array.from(el.querySelectorAll<HTMLDetailsElement>("details"));
    const openKeys = new Set(all().filter((d) => d.dataset.key && d.open).map((d) => d.dataset.key!));
    const opened = all().filter((d) => !d.dataset.key).map((d) => d.open);
    const answers = await loadAnswers(backend);
    let m;
    try { m = buildClosing(captures, answers, today); }
    catch (e) { model = null; el.innerHTML = `<section class="closing"><h2>결산·세금 준비</h2><p class="meta">계산하다 멈췄습니다: ${String((e as Error).message ?? e).replace(/[<>&]/g, "")}</p></section>`; return; }
    model = m;
    if (!m) { el.innerHTML = `<section class="closing"><h2>결산·세금 준비</h2><p class="meta">분개장을 모으면 계산합니다.</p></section>`; return; }
    el.innerHTML = renderClosing(m, part);
    all().filter((d) => d.dataset.key).forEach((d) => { if (openKeys.has(d.dataset.key!)) d.open = true; });
    all().filter((d) => !d.dataset.key).forEach((d, i) => { if (opened[i]) d.open = true; });
    for (const f of fieldsIn(el)) {
      const k = f.dataset.q!;
      const v = k in keep ? keep[k] : (answers as Record<string, unknown>)[k];
      if (v !== undefined) f.value = String(v);
    }
  };
  el.addEventListener("submit", async (ev) => {
    const formEl = ev.target as HTMLElement;
    if (!formEl.matches("form.closing-form")) return;
    ev.preventDefault();
    const fields = fieldsIn(formEl);
    const keep: Record<string, string> = {};
    for (const f of fieldsIn(el)) if (!formEl.contains(f)) keep[f.dataset.q!] = f.value;
    const next = { ...(await loadAnswers(backend)) } as Record<string, unknown>;
    for (const f of fields) delete next[f.dataset.q!];
    try { await saveAnswers(backend, { ...next, ...parseAnswers(fields.map((f) => [f.dataset.q!, f.value])) } as ClosingAnswers); }
    catch { formEl.insertAdjacentHTML("beforeend", `<p class="tool-warn">이 브라우저에 저장하지 못했습니다(사생활 보호 창이거나 저장 공간 부족).</p>`); return; }
    await draw(keep);
    onModel(model);
  });
  el.addEventListener("click", async (ev) => {
    const t = ev.target as HTMLElement;
    const seg = t.closest<HTMLButtonElement>("button[data-part]");
    if (seg) {
      part = seg.dataset.part as Part;
      el.querySelectorAll<HTMLElement>(".cpart").forEach((d) => { d.hidden = d.dataset.part !== part; });
      el.querySelectorAll<HTMLButtonElement>("button[data-part]").forEach((b) => b.setAttribute("aria-pressed", String(b === seg)));
      return;
    }
    const ok = t.closest<HTMLButtonElement>("button.law-ok");
    if (ok) {
      ok.disabled = true;
      try { await confirmArticle(backend, JSON.parse(ok.dataset.article!)); ok.replaceWith(" · 새 글을 기준으로 둠"); }
      catch { ok.disabled = false; }
      return;
    }
    const btn = t.closest<HTMLButtonElement>("button.law");
    if (!btn) return;
    const state = btn.nextElementSibling as HTMLElement | null;
    btn.disabled = true;
    if (state) state.textContent = " 받는 중…";
    try {
      const r = await fetchArticle({ law: btn.dataset.law!, jo: Number(btn.dataset.jo), sub: Number(btn.dataset.sub) }, { ask });
      const rec = await recordArticle(backend, r);
      if (state) {
        state.textContent = ` ${rec.text}`;
        if (rec.changed && r.ok) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "law-ok"; b.textContent = "세무사와 확인함";
          b.dataset.article = JSON.stringify({ law: r.law, jo: r.jo, sub: r.sub, hash: r.hash, effective: r.effective });
          state.append(" ", b);
        }
      }
    } catch {
      if (state) state.textContent = " 조문 기록을 이 브라우저에 저장하지 못했습니다.";
    } finally { btn.disabled = false; }
  });
  /** 그린 뒤 결산 모델(없으면 null)을 돌려준다 — 현황 화면 요약 숫자에 씀. */
  return { show: async (c: Captures, day = todaySeoul()) => { captures = c; today = day; await draw(); return model; } };
}

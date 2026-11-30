// 결산 칸을 화면에 붙인다. 답과 받은 조문 기록은 이 브라우저 저장소에만 둔다(서버로 보내지 않음).
// 조문 확인 단추만 우리 서버(/api/law)에 법령 이름·조문 번호를 보낸다.
import type { Backend, Captures } from "../localstore";
import { buildClosing, type ClosingAnswers } from "./build";
import { renderClosing } from "./view";
import { compareArticle, fetchArticle, type ArticleResult } from "./lawcheck";

const ANSWERS = "closing-answers", ARTICLES = "closing-articles";
const NUMERIC = new Set(["carryLoss", "headcountNow", "headcountPrev", "cr_exp", "prevRevenue", "bg_growth", "bg_raise", "bg_inflation", "cashDividend"]);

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

/** 받은 조문을 지난 기록과 비교해 남기고, 보일 글을 돌려준다. */
export async function recordArticle(b: Backend, r: ArticleResult): Promise<string> {
  if (!r.ok) return lawStateText(r);
  const all = ((await b.get(ARTICLES)) as Record<string, { hash: string; effective: string }> | undefined) ?? {};
  const key = `${r.law}|${r.jo}|${r.sub}`;
  const cmp = compareArticle(all[key], r);
  all[key] = { hash: r.hash, effective: r.effective };
  await b.set(ARTICLES, all);
  return lawStateText(r, cmp);
}

/** 오늘(서울) YYYYMMDD. */
const todaySeoul = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()).replace(/-/g, "");

/** 칸 하나를 만든다(이벤트는 한 번만 붙임). show(자료) 로 다시 그린다. */
export function makeClosing(el: HTMLElement, backend: Backend) {
  let open = false;
  let captures: Captures = {};
  let asOf = todaySeoul();
  const draw = async () => {
    const answers = await loadAnswers(backend);
    let m;
    try { m = buildClosing(captures, answers, asOf); }
    catch (e) { el.innerHTML = `<section class="closing"><h2>결산·세금 준비</h2><p class="meta">계산하다 멈췄습니다: ${String((e as Error).message ?? e).replace(/[<>&]/g, "")}</p></section>`; return; }
    if (!m) { el.innerHTML = ""; return; }
    el.innerHTML = renderClosing(m);
    const det = el.querySelector("details");
    if (det && open) det.open = true;
    det?.addEventListener("toggle", () => { open = det.open; });
    for (const f of Array.from(el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-q]"))) {
      const v = (answers as Record<string, unknown>)[f.dataset.q!];
      if (v !== undefined) f.value = String(v);
    }
  };
  el.addEventListener("submit", async (ev) => {
    const formEl = ev.target as HTMLElement;
    if (!formEl.matches("form.closing-form")) return;
    ev.preventDefault();
    const fields = Array.from(formEl.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-q]"));
    const prev = await loadAnswers(backend);
    const next = { ...prev } as Record<string, unknown>;
    for (const f of fields) delete next[f.dataset.q!];
    await saveAnswers(backend, { ...next, ...parseAnswers(fields.map((f) => [f.dataset.q!, f.value])) } as ClosingAnswers);
    await draw();
  });
  el.addEventListener("click", async (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>("button.law");
    if (!btn) return;
    const state = btn.nextElementSibling as HTMLElement | null;
    btn.disabled = true;
    if (state) state.textContent = " 받는 중…";
    const r = await fetchArticle({ law: btn.dataset.law!, jo: Number(btn.dataset.jo), sub: Number(btn.dataset.sub) });
    if (state) state.textContent = ` ${await recordArticle(backend, r)}`;
    btn.disabled = false;
  });
  return { show: async (c: Captures, day = todaySeoul()) => { captures = c; asOf = day; await draw(); } };
}

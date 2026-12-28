// 「경영 살핌」(#watch)의 움직임: 줄 펴기·까닭 볼 줄 고르기·견주는 달·직접 적는 값 저장·주소(#watch/<항목>). 그리기는 sheet.ts, 계산은 calc/watch.ts.
import type { NoteKind, Watch, WatchNotes } from "../calc/watch";
import { refuseInput } from "../failNote";
import { ftMount } from "../report/filterTable";
import { mountSheet, revealInSheet } from "../report/sheet";
import { partTabs, secTabs } from "../secTabs";
import { formKind, idNotesFields, markNoteIds, markNotesSaved, notesFromFields, notesProblems, readNotesFields, saveNotes, shownNotes } from "./notesForm";
import { renderWatch, SHEET_ID, watchPanel, type WatchCtx } from "./sheet";

/** save: 직접 적은 값 저장(저장소 쓰기·다시 계산은 main.ts 한 곳). 실패하면 던진다. */
export function mountWatch(root: HTMLElement, save: { write: <K extends NoteKind>(kind: K, list: WatchNotes[K], was: readonly object[]) => Promise<void>; refresh: () => Promise<unknown> }) {
  let c: WatchCtx | null = null, pick: { x: string; k: string } | null = null, chosen: { year: string; to: number } | null = null, waiting: string | null = null;
  const pickOf = (x: string) => (pick?.x === x ? pick.k : null);
  const sheet = mountSheet(root, SHEET_ID, "watchSpan", () => (c ? renderWatch(c) : ""), (x) => (c ? watchPanel(c, x, pickOf(x)) : null), (xr) => {
    // 달 칸이 많아 칸보다 넓으면 묶음 탭으로, 거래처·팀·프로젝트별 까닭은 작은 탭 하나씩.
    xr.querySelectorAll<HTMLTableElement>("table.w-detail").forEach((t) => partTabs(t, "w-part", "합계·작년"));
    const why = xr.querySelector<HTMLElement>(".w-why");
    secTabs(why, "w-why", Array.from(why?.querySelectorAll<HTMLElement>("[data-by]") ?? []).map((s) => ({ title: `${s.dataset.by}별`, start: `[data-by="${CSS.escape(s.dataset.by!)}"]` })));
  });
  const ft = ftMount(root, new Map());
  const box = () => root.querySelector<HTMLElement>(`#${SHEET_ID}`);
  const draw = () => {
    if (box() && c?.w?.rows.length) sheet.redraw();
    else { const back = sheet.hold(); root.innerHTML = sheet.fresh(); back(); }
    ft.applyAll();
    if (waiting) goRow(waiting);
  };
  /** 항목의 줄을 편다. 지금 보기에 있으면 거기서, 없으면 「모두」에서. 계산 전이면 그린 뒤에 다시 한다. */
  const goRow = (key: string) => {
    const q = (id: string) => box()?.querySelector<HTMLElement>(`tr[data-x="${CSS.escape(`${id}-${key}`)}"]`) ?? null, now = q("c");
    const tr = now && !now.closest<HTMLElement>("[data-span-pane]")!.hidden ? now : q("a");
    waiting = c?.w ? null : key;
    if (!tr) return;
    revealInSheet(tr);
    sheet.keep();
    ft.reveal(tr);
    tr.scrollIntoView({ block: "nearest" });
  };
  const choose = (tr: HTMLElement) => {
    const x = tr.closest<HTMLElement>("tr.xr")!.id.slice(2), k = tr.dataset.pick!;
    pick = pickOf(x) === k ? null : { x, k };
    sheet.keep();
    root.querySelector<HTMLElement>(`#${CSS.escape(`x-${x}`)} tr[data-pick="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  };
  const formOf = (e: Event) => (e.target as HTMLElement).closest<HTMLFormElement>("form[data-wn-form]");
  const msgOf = (f: HTMLFormElement) => f.querySelector<HTMLElement>("[data-wn-msg]")!;
  /** 고쳤음을 남긴다(다시 그려도 적던 묶음을 통째로 지킴, mountSheet data-hold). 앞서 저장했다는 알림은 이제 맞지 않으므로 지운다. */
  const touched = (f: HTMLFormElement) => { f.dataset.dirty = ""; if (c) c.saved = null; msgOf(f).textContent = ""; };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, f = formOf(e);
    if (f && t.closest("[data-wn-add]")) { f.querySelector("tbody")!.insertAdjacentHTML("beforeend", f.querySelector<HTMLTemplateElement>("template[data-wn-template]")!.innerHTML); touched(f); f.querySelector<HTMLElement>("tbody tr:last-child :is(input, select)")?.focus(); return; }
    if (f && t.closest("[data-wn-del]")) { t.closest("tr")!.remove(); touched(f); return; }
    const won = t.closest<HTMLElement>("[data-won]");
    if (won && c) { c.won = !c.won; const x = won.closest("tr.xr")!.id; sheet.keep(); root.querySelector<HTMLElement>(`#${CSS.escape(x)} [data-won]`)?.focus({ preventScroll: true }); return; }
    const to = t.closest<HTMLElement>("[data-wnote]"), tr = t.closest<HTMLElement>("tr[data-pick]");
    if (to) { const form = root.querySelector<HTMLElement>(`#x-n-${to.dataset.wnote}`)!; revealInSheet(form); sheet.keep(); form.querySelector<HTMLElement>("input, select")?.focus(); }
    else if (tr) choose(tr);
  });
  root.addEventListener("keydown", (e) => {
    const tr = e.target as HTMLElement;
    if (tr.matches("tr[data-pick]") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(tr); }
  });
  root.addEventListener("input", (e) => { const f = formOf(e); if (f) touched(f); });
  root.addEventListener("change", (e) => {
    const s = e.target as HTMLSelectElement;
    if (!c || s.dataset.k !== "to") return;
    chosen = { year: c.year, to: +s.value };
    void save.refresh();
  });
  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = formOf(e), kind = f && formKind(f);
    if (!f || !kind || !c?.notes || f.dataset.saving !== undefined) return;
    // 못 읽는 칸은 버리지 않고 그 칸에 까닭을 띄운다(공용 refuseInput).
    const read = readNotesFields(f), bad = notesProblems(kind, read)[0];
    if (bad) { refuseInput(f.querySelectorAll("tbody tr[data-wn-row]")[bad.row]?.querySelector<HTMLInputElement>(`[name="${bad.field}"]`) ?? null, bad.why); return; }
    const fields = idNotesFields(kind, read), list = notesFromFields(kind, fields);
    markNoteIds(f, fields);
    f.dataset.saving = ""; f.dataset.dirty = ""; msgOf(f).textContent = "저장하는 중…";
    // 이 종류의 고친 줄만 바꿔 쓴다: 나머지는 저장 직전 값 그대로(notesForm.ts writeNotesKind). 쓰는 동안 다시 그려져도 고치던 폼은 그대로 옮겨진다.
    await saveNotes(kind, list, shownNotes(f, kind), {
      ...save,
      done: () => {
        markNotesSaved(f, list);
        delete f.dataset.saving;
        const same = JSON.stringify(readNotesFields(f)) === JSON.stringify(fields), msg = same ? "저장했습니다." : "앞서 적은 것은 저장했습니다. 그 뒤에 고친 것은 다시 저장해 주세요.";
        if (same) { delete f.dataset.dirty; c!.saved = { kind, msg }; }
        msgOf(f).textContent = msg;
      },
      fail: () => { delete f.dataset.saving; msgOf(f).textContent = "저장하지 못했습니다. 넣은 값은 그대로 있습니다."; },
    });
  });
  return {
    /** 견주는 기간: 화면에서 고른 끝 달. 고르지 않았거나 해가 바뀌었으면 기본(마감한 달까지). */
    period(year: string, def: { from: number; to: number }) { return chosen?.year === year && chosen.to < def.to ? { ...def, to: chosen.to } : def; },
    show(next: Omit<WatchCtx, "saved" | "won">) { c = { ...next, saved: c?.saved ?? null, won: c?.won ?? false }; draw(); },
    /** 주소가 가리키는 항목을 편다. 화면 틀(shell)이 쪽을 보인 뒤에 부른다. */
    toPlace() { const k = /^#watch\/([^/]+)/.exec(location.hash)?.[1]; if (k) goRow(decodeURIComponent(k)); },
  };
}

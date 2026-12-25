// 적던 글 지키기. 저장·자료 받기로 화면을 다시 그려도, 다른 줄·다른 탭에 다녀와도 form[data-keep] 에 적던 글·초점이 남는다.
// 저장하거나 닫은 폼은 그리기 전에 drop 으로 보관을 지운다.
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Found = { form: string; name: string; x: Field };
const fields = (root: HTMLElement): Found[] => Array.from(root.querySelectorAll<HTMLFormElement>("form[data-keep]")).flatMap((f) =>
  (Array.from(f.elements) as Field[]).filter((x) => (x.name || x.id) && !["button", "submit", "checkbox", "radio", "fieldset"].includes(x.type)).map((x) => ({ form: f.dataset.keep!, name: x.name || x.id, x })));

export function formKeeper() {
  const kept = new Map<string, Map<string, string>>();   // 폼 → 칸 → 적던 값
  const drawn = new WeakMap<Field, string>();            // 그릴 때의 값(숨은 칸은 defaultValue 가 값을 따라 바뀌어 따로 기억)
  const typed = (x: Field) => (x.type === "hidden" ? x.value !== (drawn.get(x) ?? "") : "defaultValue" in x && x.value !== x.defaultValue);
  return {
    /** 지금 적던 값을 떠 두고, 다시 그린 뒤 부를 되살리기를 준다. */
    keep(root: HTMLElement): (root: HTMLElement) => void {
      const xs = fields(root);
      for (const f of new Set(xs.map((x) => x.form))) kept.delete(f);
      for (const { form, name, x } of xs) if (typed(x)) kept.set(form, (kept.get(form) ?? new Map<string, string>()).set(name, x.value));
      const act = typeof document === "undefined" || !root.contains(document.activeElement) ? null : xs.find(({ x }) => x === document.activeElement) ?? null;
      const pos = act && "selectionStart" in act.x ? act.x.selectionStart : null;
      return (to) => {
        const now = fields(to);
        for (const { form, name, x } of now) { drawn.set(x, x.value); const v = kept.get(form)?.get(name); if (v !== undefined) x.value = v; }
        const x = act && now.find((y) => y.form === act.form && y.name === act.name)?.x;
        if (x) { x.focus({ preventScroll: true }); if (pos !== null && "setSelectionRange" in x) x.setSelectionRange(pos, pos); }
      };
    },
    drop(f: HTMLFormElement) { if (f.dataset.keep !== undefined) kept.delete(f.dataset.keep); f.removeAttribute("data-keep"); },
  };
}

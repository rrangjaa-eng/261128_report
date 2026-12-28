// 적던 글 지키기. 저장·자료 받기로 화면을 다시 그려도, 다른 줄·다른 탭에 다녀와도 form[data-keep] 에 적던 값(글·고르기·체크)과 초점이 남는다.
// 저장하거나 닫은 폼은 그리기 전에 drop 으로 보관을 지운다.
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Found = { form: string; name: string; x: Field };
const fields = (root: HTMLElement): Found[] => Array.from(root.querySelectorAll<HTMLFormElement>("form[data-keep]")).flatMap((f) =>
  (Array.from(f.elements) as Field[]).filter((x) => (x.name || x.id) && !["button", "submit", "radio", "fieldset"].includes(x.type)).map((x) => ({ form: f.dataset.keep!, name: x.name || x.id, x })));

const isCheck = (x: Field): x is HTMLInputElement => x.type === "checkbox";
const now = (x: Field) => (isCheck(x) ? String(x.checked) : x.value);
const put = (x: Field, v: string) => { if (isCheck(x)) x.checked = v === "true"; else x.value = v; };
/** 화면에 그렸을 때의 값. */
const first = (x: Field) => (isCheck(x) ? String(x.defaultChecked) : "options" in x ? (Array.from(x.options).find((o) => o.defaultSelected) ?? x.options[0])?.value ?? "" : x.defaultValue);

export function formKeeper() {
  const kept = new Map<string, Map<string, string>>();   // 폼 → 칸 → 적던 값
  const drawn = new WeakMap<Field, string>();            // 그릴 때의 값(숨은 칸은 defaultValue 가 값을 따라 바뀌어 따로 기억)
  const typed = (x: Field) => (x.type === "hidden" ? x.value !== (drawn.get(x) ?? "") : now(x) !== first(x));
  return {
    /** 지금 적던 값을 떠 두고, 다시 그린 뒤 부를 되살리기를 준다. */
    keep(root: HTMLElement): (root: HTMLElement) => void {
      const xs = fields(root);
      for (const f of new Set(xs.map((x) => x.form))) kept.delete(f);
      for (const { form, name, x } of xs) if (typed(x)) kept.set(form, (kept.get(form) ?? new Map<string, string>()).set(name, now(x)));
      const act = typeof document === "undefined" || !root.contains(document.activeElement) ? null : xs.find(({ x }) => x === document.activeElement) ?? null;
      const pos = act && "selectionStart" in act.x ? act.x.selectionStart : null;
      return (to) => {
        const next = fields(to);
        for (const { form, name, x } of next) { drawn.set(x, x.value); const v = kept.get(form)?.get(name); if (v !== undefined) put(x, v); }
        const x = act && next.find((y) => y.form === act.form && y.name === act.name)?.x;
        if (x) { x.focus({ preventScroll: true }); if (pos !== null && "setSelectionRange" in x) x.setSelectionRange(pos, pos); }
      };
    },
    /** 저장하지 않은 글이 있는 폼인가. 화면에 있으면 화면의 값, 없으면 보관한 값으로 본다. */
    has(root: HTMLElement, form: string): boolean { const xs = fields(root).filter((x) => x.form === form); return xs.length ? xs.some(({ x }) => typed(x)) : kept.has(form); },
    drop(f: HTMLFormElement) { if (f.dataset.keep !== undefined) kept.delete(f.dataset.keep); f.removeAttribute("data-keep"); },
  };
}

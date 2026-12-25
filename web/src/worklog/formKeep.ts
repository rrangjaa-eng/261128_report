// 다시 그릴 때 적던 글 지키기. 저장·자료 받기·다른 단추로 화면을 다시 그려도 form[data-keep] 에 적던 글·초점이 남는다.
// 저장한 폼은 그리기 전에 data-keep 을 떼면 새로 비어 그려진다.
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const fields = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLFormElement>("form[data-keep]")).flatMap((f) =>
  (Array.from(f.elements) as Field[]).filter((x) => (x.name || x.id) && !["button", "submit", "checkbox", "radio", "fieldset"].includes(x.type)).map((x) => ({ key: `${f.dataset.keep}|${x.name || x.id}`, x })));

/** 지금 적던 값을 떠 두고, 다시 그린 뒤 부를 되살리기를 준다. */
export function keepForms(root: HTMLElement): (root: HTMLElement) => void {
  const seen = fields(root).filter(({ x }) => x.type === "hidden" || ("defaultValue" in x && x.value !== x.defaultValue)).map(({ key, x }) => [key, x.value] as const);
  const act = typeof document === "undefined" || !root.contains(document.activeElement) ? null : fields(root).find(({ x }) => x === document.activeElement) ?? null;
  const focus = act?.key, pos = act && "selectionStart" in act.x ? act.x.selectionStart : null;
  return (to) => {
    const now = new Map(fields(to).map(({ key, x }) => [key, x]));
    for (const [k, v] of seen) { const x = now.get(k); if (x) x.value = v; }
    const x = focus ? now.get(focus) : undefined;
    if (x) { x.focus({ preventScroll: true }); if (pos !== null && "setSelectionRange" in x) x.setSelectionRange(pos, pos); }
  };
}

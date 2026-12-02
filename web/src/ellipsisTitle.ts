// 말줄임(…)으로 잘린 글은 마우스를 올리면 전체 글이 보이게 title 을 단다(2026-12-02 점검 18).
// 화면마다 따로 달지 않고 한곳에서: 올린 칸이 실제로 잘렸을 때만, 이미 title 이 있으면 그대로.
export function mountEllipsisTitle(root: Document | HTMLElement = document): void {
  root.addEventListener("mouseover", (e) => {
    for (let el = e.target as HTMLElement | null, i = 0; el && i < 4; el = el.parentElement, i++) {
      if (!(el instanceof HTMLElement) || el.title) return;
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === "ellipsis") {
        const t = el.innerText.trim().replace(/\s+/g, " ");
        if (t) el.title = t;
        return;
      }
    }
  }, { passive: true });
}

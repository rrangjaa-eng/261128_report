// 화면 높이 고정(2026-12-01 사용자: 계속 스크롤해서 볼 일이 없게).
// 각 화면에서 요약·부분 고르기(.seg)까지는 위에 고정하고, 그 아래 내용만 한 칸(.fit-scroll) 안에서 스크롤한다.
// 각 화면 모듈은 그대로 두고, 그려진 뒤 자식 순서만 감싼다(모듈이 다시 그리면 다시 감싼다).

/** 이 요소 다음부터를 스크롤 칸에 넣는다(처음 만나는 것). 없으면 요약류 뒤부터. */
const SPLIT = ".seg, .report-nav, .wl-wide-head, nav.wl-parts, .rv-bar, .rv-state";
const TOP = ".block-head, .paper-head, .paper-meta, .figs, .collect, #figures, #wl-alert, #run, .page-head";

/** 한 자식만 감싸는 껍데기는 건너 내려가 실제 내용이 나란한 곳을 찾는다. */
function flowOf(page: HTMLElement): HTMLElement {
  // 부분(.pane)이 여럿이면 지금 보이는 부분 안에서만 감싼다(위 제목·부분 단추는 그대로 위에).
  let el = page.querySelector<HTMLElement>(":scope > .pane:not([hidden])") ?? page;
  for (let i = 0; i < 4; i++) {
    const kids = Array.from(el.children).filter((c) => !(c as HTMLElement).hidden && !c.classList.contains("fit-scroll")) as HTMLElement[];
    const scroll = el.querySelector(":scope > .fit-scroll");
    if (scroll || kids.length !== 1 || kids[0].matches("table, form, ul, ol, [data-fit-root], " + SPLIT)) break;
    el = kids[0];
  }
  return el;
}

export function fitPage(page: HTMLElement): void {
  const flow = flowOf(page);
  const kids = Array.from(flow.children) as HTMLElement[];
  let box = flow.querySelector<HTMLElement>(":scope > .fit-scroll");
  // 감쌀 위치: 첫 부분 고르기 다음, 없으면 위쪽 요약류가 끝난 다음
  let at = kids.findIndex((c) => c.matches(SPLIT) && !c.classList.contains("fit-scroll"));
  if (at >= 0) at += 1;
  else { at = 0; while (at < kids.length && (kids[at].matches(TOP) || kids[at].hidden)) at++; }
  // 높이를 이어받는 표시는 감쌀 것이 없어도 단다: 이미 감싼 칸을 가진 상자(본인 확인표)가 다른 화면의 자리로 옮겨 오면 그 자리의 껍데기에는 아직 없다.
  page.classList.add("fit");
  flow.classList.add("fit-flow");
  if (flow !== page) for (let p = flow.parentElement; p && p !== page; p = p.parentElement) p.classList.add("fit-flow");   // 감싼 사이에 끼인 껍데기(page→flow 사이)도
  const rest = kids.slice(at).filter((c) => c !== box);
  if (!rest.length) return;   // 감쌀 것이 없으면 칸도 만들지 않는다: 상자가 다른 화면으로 떠난 빈 자리에 칸을 두면, 돌아온 상자의 칸과 두 겹이 되어 안쪽 칸이 휠을 붙잡는다
  if (!box) {
    box = document.createElement("div");
    box.className = "fit-scroll";
    box.addEventListener("scroll", () => { box!.dataset.y = String(box!.scrollTop); }, { passive: true });
  }
  const y = Number(box.dataset.y ?? 0);
  // 칸을 옮기면 브라우저가 그 안의 커서를 놓는다. 적는 중 다시 그려져도 이어 칠 수 있게 옮긴 뒤 커서를 되돌린다.
  const was = document.activeElement as HTMLInputElement | null;
  const from = was?.selectionStart ?? null, to = was?.selectionEnd ?? null;
  if (at < kids.length && kids[at] !== box) kids[at].before(box); else if (!box.isConnected) flow.append(box);
  rest.forEach((c) => box!.append(c));
  if (was && was !== document.activeElement && box.contains(was)) {
    was.focus({ preventScroll: true });
    if (from !== null) was.setSelectionRange(from, to);
  }
  if (y) box.scrollTop = y;
}

/** root 안을 통째로 다시 그리면 스크롤 칸도 새로 생긴다. 그리기 전에 부르고, 그린 뒤 돌려받은 함수를 부르면 바로 다시 감싸 보던 자리로 돌린다
 *  (감싸기 전에 줄로 스크롤하면 그 뒤 감쌀 때 자리가 풀린다). */
export function keepFit(root: HTMLElement): () => void {
  const old = root.querySelector<HTMLElement>(".fit-scroll"), y = old?.scrollTop ?? 0;
  return () => {
    const page = root.closest<HTMLElement>(".page.fit:not([hidden])");
    if (!page || old?.isConnected) return;
    fitPage(page);
    const now = root.querySelector<HTMLElement>(".fit-scroll");
    if (now && y) { now.scrollTop = y; now.dataset.y = String(y); }
  };
}

/** 화면마다 그려질 때마다 다시 감싼다. 부분 고르기를 누르면 스크롤 칸을 맨 위로. */
export function watchFit(pages: HTMLElement[]): void {
  for (const page of pages) {
    let busy = false, queued = false;
    const run = () => {
      queued = false;
      busy = true;
      try { fitPage(page); } finally { obs.takeRecords(); busy = false; }
    };
    const obs = new MutationObserver(() => { if (!busy && !queued) { queued = true; queueMicrotask(run); } });
    obs.observe(page, { childList: true, subtree: true });
    page.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".seg button, .report-nav a, nav.wl-parts a")) {
        resetFit(page);
        pageToTop((e.target as HTMLElement).closest(".seg, .report-nav, nav.wl-parts"));
      }
    });
    run();
  }
}

/** 화면을 바꾸면 그 화면의 스크롤 칸을 맨 위로. */
export function resetFit(page: HTMLElement): void {
  const box = page.querySelector<HTMLElement>(".fit-scroll");
  if (box) { box.scrollTop = 0; box.dataset.y = "0"; }
}

/** 휴대폰처럼 상자 대신 쪽 전체가 구를 때: el 머리가 화면 위로 지나가 있으면 쪽을 el 맨 위로 올린다. */
export function pageToTop(el: Element | null | undefined): void {
  const t = el?.getBoundingClientRect().top;
  if (typeof t === "number" && t < 0) window.scrollBy(0, t - 4);
}

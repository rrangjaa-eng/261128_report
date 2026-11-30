// 「지금 모으기」 작업 탭에서만 켠다: 창이 가려지거나 내려가 크롬이 탭을 '숨음'으로 봐도
// 위하고 화면이 표·단추를 그리게 한다. 화면이 묻는 보임 상태는 늘 '보임'으로 답하고,
// 실제로 숨은 동안에는 그리기 요청(requestAnimationFrame)을 타이머로 돌린다(숨은 탭에서는 그리기 요청이 멈추기 때문).
// 화면 코드나 서버로 보내는 요청은 바꾸지 않는다.
export function installKeepVisible(win, doc) {
  if (win.__r261128KeepVisible) return;
  win.__r261128KeepVisible = true;
  // 바꾸기 전에 진짜 '숨음' 값을 읽는 방법을 잡아 둔다
  const d = Object.getOwnPropertyDescriptor(doc, "hidden") || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(doc), "hidden");
  const isHidden = () => !!(d && d.get && d.get.call(doc));
  Object.defineProperty(doc, "hidden", { get: () => false, configurable: true });
  Object.defineProperty(doc, "visibilityState", { get: () => "visible", configurable: true });
  doc.addEventListener("visibilitychange", (e) => e.stopImmediatePropagation(), true);

  const raf = win.requestAnimationFrame.bind(win);
  const caf = win.cancelAnimationFrame.bind(win);
  const live = new Map();   // 우리 번호 -> ["raf"|"timer", 실제 번호]
  let n = 0;
  win.requestAnimationFrame = (cb) => {
    const id = ++n;
    if (isHidden()) {
      live.set(id, ["timer", win.setTimeout(() => { live.delete(id); cb(win.performance.now()); }, 16)]);
    } else {
      live.set(id, ["raf", raf((t) => { live.delete(id); cb(t); })]);
    }
    return id;
  };
  win.cancelAnimationFrame = (id) => {
    const x = live.get(id);
    if (!x) return;
    live.delete(id);
    if (x[0] === "timer") win.clearTimeout(x[1]); else caf(x[1]);
  };
}

// 화면 아래 한 줄 알림(잠깐 보이고 사라짐). undo 를 주면 「되돌리기」 단추가 함께 나오고 조금 더 오래 보인다.
export function toast(msg: string, undo?: () => void): void {
  const t = document.getElementById("toast") ?? document.body.appendChild(Object.assign(document.createElement("p"), { id: "toast", className: "toast" }));
  const hide = () => { t.classList.remove("on"); const b = t.querySelector("button"); if (b) b.disabled = true; };   // 흐려지는 동안에도, 사라진 뒤에도 눌리지 않게
  t.setAttribute("role", "status"); t.textContent = msg; t.classList.add("on");
  if (undo) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: "되돌리기" });
    b.addEventListener("mousedown", (e) => e.preventDefault());   // 적던 칸을 떠나지 않게(떠나면 그 칸이 저장되며 알림이 바뀌어 엉뚱한 것을 되돌린다)
    b.addEventListener("click", () => { hide(); undo(); });
    t.append(" ", b);
  }
  clearTimeout(Number(t.dataset.timer)); t.dataset.timer = String(setTimeout(hide, undo ? 6000 : 4000));
}

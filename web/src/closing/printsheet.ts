// 화면은 그대로 두고 종이 한 장만 인쇄한다: 문서 끝에 인쇄용 판(#print-sheet)을 붙이고, 인쇄하는 동안만 다른 것을 숨긴다(styles/18-print-sheet.css).
import "../styles/18-print-sheet.css";
/** 종이 판을 깔고 돌려준다. 인쇄가 끝나면 스스로 치운다(브라우저의 인쇄는 beforeprint 에서 이것만 부른다: printpick.ts layScreen). */
export function laySheet(html: string, doc: Document = document): HTMLElement { return lay(html, doc).box; }
function lay(html: string, doc: Document) {
  doc.getElementById("print-sheet")?.remove();
  const box = doc.createElement("div");
  box.id = "print-sheet";
  box.innerHTML = html;
  doc.body.appendChild(box);
  doc.body.classList.add("print-sheet-on");
  const done = () => { doc.body.classList.remove("print-sheet-on"); box.remove(); };
  doc.defaultView?.addEventListener("afterprint", done, { once: true });
  return { box, done };
}
export function printSheet(html: string, doc: Document = document, print: () => void = () => window.print()) {
  // afterprint 가 오지 않는 브라우저도 있어, 인쇄 창이 닫힌 뒤(print 는 창이 닫힐 때까지 멈춤) 한 번 더 치운다.
  const { done } = lay(html, doc);
  print();
  setTimeout(done, 0);
}

import { SOURCES } from "./lib.js";
import { cnt } from "../../web/src/calc/money.ts";

const list = document.getElementById("list");
async function draw() {
  const sum = await chrome.runtime.sendMessage({ type: "summary" });
  list.innerHTML = "";
  for (const [k, s] of Object.entries(SOURCES)) {
    const got = sum[k];
    const tr = document.createElement("tr");
    tr.innerHTML = `<td></td><td class="n"></td>`;
    tr.children[0].textContent = s.label;
    tr.children[1].textContent = got ? `${cnt(got.rows)}줄` : "아직 없음";
    list.appendChild(tr);
  }
}
// 위하고 회사 확인(0.11.3): 이 확장이 모으는 위하고 회사 번호. 지우면 다음 「지금 모으기」 때 그때 열린 회사를 새로 기억한다.
async function drawCompany() {
  const { cno, error } = await chrome.runtime.sendMessage({ type: "company" });
  document.getElementById("company").textContent = error ? `모으는 회사: 기억한 회사 번호를 읽지 못했습니다(${error}). 확장을 다시 열어 주세요` : cno ? `모으는 회사: 위하고 회사 번호 ${cno} (다른 회사 화면의 자료는 받지 않음)` : "모으는 회사: 아직 없음(처음 「지금 모으기」 때 열린 위하고 회사를 기억함)";
  document.getElementById("forget").hidden = !cno || !!error;
}
document.getElementById("forget").addEventListener("click", async () => {
  if (!confirm("기억한 회사를 지우면 다음 「지금 모으기」 때 위하고에 열린 회사를 새로 기억합니다. 지울까요?")) return;
  await chrome.runtime.sendMessage({ type: "forgetCompany" });
  drawCompany();
});
drawCompany();
document.getElementById("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear" });
  draw();
});
draw();

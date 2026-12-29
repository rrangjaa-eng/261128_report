import { listRows, missed } from "./popupview.js";

const list = document.getElementById("list");
async function draw() {
  const [sum, run] = await Promise.all([chrome.runtime.sendMessage({ type: "summary" }), chrome.runtime.sendMessage({ type: "lastRun" })]);
  list.replaceChildren(...listRows(sum).map((r) => {
    const tr = document.createElement("tr");
    for (const [text, cls] of [[r.label, ""], [r.at, "n"], [r.rows, "n"]]) { const td = document.createElement("td"); td.className = cls; td.textContent = text; tr.appendChild(td); }
    return tr;
  }));
  const bad = missed(run?.last);
  document.getElementById("missed-box").hidden = !bad.length;
  document.getElementById("missed").replaceChildren(...bad.map((x) => { const li = document.createElement("li"); li.textContent = x; return li; }));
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
  if (!confirm("이 PC에 모은 자료와 수집 기록을 모두 지웁니다. 다시 쓰려면 자료를 처음부터 받아야 합니다. 지울까요?")) return;
  const r = await chrome.runtime.sendMessage({ type: "clear" });
  if (!r?.ok) alert(`지우지 못했습니다(${r?.error || "응답 없음"}).`);
  draw();
});
draw();

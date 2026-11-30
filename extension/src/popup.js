import { SOURCES } from "./lib.js";

const list = document.getElementById("list");
async function draw() {
  const sum = await chrome.runtime.sendMessage({ type: "summary" });
  list.innerHTML = "";
  for (const [k, s] of Object.entries(SOURCES)) {
    const got = sum[k];
    const tr = document.createElement("tr");
    tr.innerHTML = `<td></td><td class="n"></td>`;
    tr.children[0].textContent = s.label;
    tr.children[1].textContent = got ? `${got.rows.toLocaleString()}줄` : "아직 없음";
    list.appendChild(tr);
  }
}
document.getElementById("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear" });
  draw();
});
draw();

// 자료 › 서류(#data/docs): 목록 읽기, 올리기 창, 끌어다 놓기. 표는 docs/sheet.ts, 서버와 주고받기는 docs/store.ts.
// 파일은 본인 버킷에만 저장하므로 확장이 없는 기기(휴대폰)에서도 올릴 수 있다.
import { DOC_KINDS, type DocKind } from "../../../server/doc-kinds.mjs";
import { whyFailed } from "../askServer";
import { failed } from "../failNote";
import { esc } from "../report/format";
import { ftMount } from "../report/filterTable";
import { mountSheet } from "../report/sheet";
import { takeDrop } from "../upload/ui";
import { DOC_LINES, DOCS_SHEET, MASK_NOTE, renderDocs, type DocFile } from "./sheet";
import { checkFile, listDocs, maybeSent, MAX_TEXT, sendDoc } from "./store";

const HERE = "#data/docs";
/** today: 오늘 날짜(YYYY-MM-DD, 서울). */
export function mountDocsPage(root: HTMLElement, today: () => string): void {
  root.innerHTML = '<div class="up-say" role="status"><p class="tool-msg"></p></div><div class="doc-slot"></div>';
  const slot = root.querySelector<HTMLElement>(".doc-slot")!, msg = root.querySelector<HTMLElement>(".tool-msg")!;
  let docs: DocFile[] | null = null, error: string | undefined, turn = 0;
  const say = (t: string) => { msg.textContent = t; };
  const sheet = mountSheet(slot, DOCS_SHEET, "docsSpan", () => renderDocs({ docs, error, today: today() })), ft = ftMount(slot, new Map());
  const draw = () => {
    if (slot.firstElementChild) sheet.redraw();
    else { const settle = sheet.hold(); slot.innerHTML = sheet.fresh(); settle(); }
    ft.applyAll();
  };
  async function load() {
    const mine = ++turn;   // 늦게 온 앞 답이 새 목록을 덮지 않게
    error = undefined; draw();
    try { const got = await listDocs(); if (mine === turn) docs = got; }
    catch (e) {
      if (mine !== turn) return;
      error = whyFailed(e);
      if (docs) failed("서류 목록")(e);   // 앞서 읽은 목록은 그대로 둔다
    }
    draw();
  }

  // 올리기 창: 화면 안에 두면 다시 그릴 때 창이 풀리므로 body 바로 아래 하나
  const dlg = document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "ed-dialog", id: "doc-dialog" }));
  let sending = false;   // 올리는 동안은 창을 닫아도(Esc) 새로 열지 않는다: 결과가 어느 파일 것인지 섞이지 않게
  const put = (file: File) => { const dt = new DataTransfer(); dt.items.add(file); dlg.querySelector<HTMLInputElement>("#doc-file")!.files = dt.files; };
  function ask(kind: DocKind | "") {
    if (sending) { say("앞서 고른 파일을 올리는 중입니다. 끝난 뒤에 다시 눌러 주세요."); return; }
    dlg.innerHTML = `<form class="ed-form"><h2>서류 올리기</h2>
<div class="ed-field"><label for="doc-kind">서류</label><select id="doc-kind" name="kind" required><option value="">고르세요</option>${DOC_LINES.map((l) => `<option value="${l.k}"${l.k === kind ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div>
<div class="ed-field"><label for="doc-file">파일</label><input type="file" id="doc-file" name="file" required accept=".pdf,.png,.jpg,.jpeg"><span class="sub">PDF, PNG, JPG. ${MAX_TEXT}까지.</span></div>
<div class="ed-field"><label for="doc-date"></label><input type="date" id="doc-date" name="date" required max="2099-12-31"><span class="sub">서류에 적힌 날짜를 넣으세요.</span></div>
<div class="ed-field" data-mask><label class="ed-check"><input type="checkbox" name="mask"> 주민번호 뒷자리를 가렸습니다</label><span class="sub">${MASK_NOTE}</span></div>
<p class="meta doc-err" role="alert"></p>
<div class="ed-btns"><button type="submit" class="tool-btn primary">올리기</button><button type="button" value="cancel" class="tool-btn">취소</button></div></form>`;
    const f = dlg.querySelector("form")!, el = <T extends HTMLElement>(s: string) => f.querySelector<T>(s)!;
    const sel = el<HTMLSelectElement>("#doc-kind"), pick = el<HTMLInputElement>("#doc-file"), date = el<HTMLInputElement>("#doc-date"), mask = el<HTMLInputElement>("[name=mask]"), err = el(".doc-err");
    const follow = () => {
      el("label[for=doc-date]").textContent = DOC_LINES.find((l) => l.k === sel.value)?.ask ?? "날짜";
      el("[data-mask]").hidden = !(mask.required = sel.value === "shareholders");
    };
    follow();
    sel.addEventListener("change", () => { follow(); date.value = ""; mask.checked = false; });   // 날짜의 뜻이 서류마다 다르다
    el("button[value=cancel]").addEventListener("click", () => dlg.close());
    dlg.oncancel = (e) => { if (sending) e.preventDefault(); };
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const x = pick.files?.[0], k = DOC_KINDS.find((v) => v === sel.value);
      if (sending || !x || !k) return;
      const bad = checkFile(x);
      if (bad) { err.textContent = bad; return; }
      const btns = f.querySelectorAll<HTMLButtonElement>("button");
      sending = true; btns.forEach((b) => { b.disabled = true; }); err.textContent = "올리는 중…";
      sendDoc({ kind: k, date: date.value, file: x }).then(() => {
        sending = false; dlg.close();
        say(`${DOC_LINES.find((l) => l.k === k)!.name} 파일을 올렸습니다: ${x.name}`);
        void load();
      }, (e2: Error) => {
        sending = false; btns.forEach((b) => { b.disabled = false; });
        const unsure = maybeSent(e2);
        if (unsure) void load();   // 올라갔으면 뒤의 목록에 보인다
        const why = unsure ? `올렸는지 답을 받지 못했습니다(${whyFailed(e2)}). 서류 목록에 있는지 본 뒤, 없으면 다시 올리세요.` : `올리지 못했습니다: ${whyFailed(e2)}`;
        err.textContent = why;
        if (!dlg.open) say(`${x.name}: ${why}`);
      });
    });
    dlg.showModal();
  }

  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (b?.dataset.docReload !== undefined) void load();
    else if (b?.dataset.upPick !== undefined) ask(b.dataset.upPick as DocKind | "");
  });
  takeDrop(root, (fs) => {
    const tell = (t: string) => { if (dlg.open) dlg.querySelector(".doc-err")!.textContent = t; else say(t); };
    if (sending) tell("올리는 중입니다. 끝난 뒤에 놓아 주세요.");
    else if (fs.length > 1) tell("서류마다 날짜를 적어야 해서 한 번에 한 파일씩 올립니다.");
    else if (fs[0]) { if (!dlg.open) ask(""); put(fs[0]); }   // 창이 떠 있으면 고른 서류·날짜는 그대로 두고 파일만
  }, document.body);
  // 이 칸을 열 때마다 읽는다(다른 기기에서 올린 것도 보이게)
  const enter = () => { if (location.hash.startsWith(HERE)) void load(); };
  addEventListener("hashchange", enter);
  enter();
  draw();
}

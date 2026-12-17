// 엑셀 올리기(비상용): 확장 없이 손으로 내려받은 엑셀과 예전 인트라넷 CSV 를 읽어 저장한다.
// 올린 자료는 확장 자료와 함께 본인 버킷 백업에 들어간다(main.ts saveToCloud).
import { indexedDbBackend, makeStore } from "../localstore";
import { KINDS, mergeUpload, parseSheets, UploadError, type Grid } from "./parse";
import { readWorkbook } from "./xlsx";
import { readCsv } from "./csv";
import { cnt } from "../calc/money";

export interface FileLike { name: string; arrayBuffer(): Promise<ArrayBuffer> }
type Store = ReturnType<typeof makeStore>;
type Reader = (buf: ArrayBuffer, name: string) => Promise<Grid[]>;

/** 파일마다 읽어 그 자료에 한 칸(파일 이름)으로 저장하고, 파일마다 결과 한 줄을 돌려준다. 금액은 담지 않는다. */
/** .csv 는 글자 표로, 나머지는 엑셀로 읽는다. */
const readAny: Reader = (buf, name) => (/\.csv$/i.test(name) ? readCsv(buf) : readWorkbook(buf, name));

export async function uploadFiles(files: FileLike[], store: Store, read: Reader = readAny,
  now: () => string = () => new Date().toISOString()): Promise<string[]> {
  const lines: string[] = [];
  for (const f of files) {
    try {
      const { kind, rows } = parseSheets(await read(await f.arrayBuffer(), f.name), f.name);
      const prev = (await store.loadUploads())[kind];
      await store.saveUpload(kind, mergeUpload(prev, kind, f.name, rows, now()));
      lines.push(`${f.name}: ${KINDS[kind].short} ${cnt(rows.length)}행 저장`);
    } catch (e) {
      lines.push(e instanceof UploadError ? e.message : `${f.name}: 읽지 못했습니다 (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return lines;
}

/** "엑셀 업로드(비상용)" 칸을 그린다. 저장이 끝나면 onChange 를 부른다. */
export function mountUpload(el: HTMLElement, onChange: () => void, store: Store = makeStore(indexedDbBackend())): void {
  el.innerHTML = `<section class="tool">
    <h2>엑셀·CSV 업로드</h2>
    <p class="tool-hint">위하고에서 내려받은 분개장·매입매출장·전자세금계산서·자금계획서 엑셀(.xlsx)을 선택하세요. 예전 인트라넷(2026년 3월 이전) 프로젝트는 PC의 수집\\예전인트라넷\\old_projects_2025.csv·old_projects_2026.csv 를 한 번 올리면 3월 이전 프로젝트에 계획 숫자가 붙습니다.</p>
    <div class="tool-row"><label class="tool-btn">파일 선택<input type="file" multiple accept=".xlsx,.xls,.csv"></label></div>
    <ul class="tool-list"></ul>
  </section>`;
  const input = el.querySelector("input")!;
  const list = el.querySelector(".tool-list")!;
  input.addEventListener("change", async () => {
    const files = Array.from(input.files ?? []);
    if (!files.length) return;
    input.disabled = true;
    list.replaceChildren(Object.assign(document.createElement("li"), { textContent: "읽는 중…" }));
    const lines = await uploadFiles(files, store);
    list.replaceChildren(...lines.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    input.value = "";
    input.disabled = false;
    onChange();
  });
}

/** 받은 자료 맨 위 끌어 놓기 칸(2026-12-01 시안): 엑셀 올리기와 같은 길(uploadFiles)로 저장한다. */
export function mountDrop(el: HTMLElement, onChange: () => void, store: Store = makeStore(indexedDbBackend())): void {
  const input = el.querySelector<HTMLInputElement>("input[type=file]"), msg = el.querySelector<HTMLElement>(".drop-msg");
  async function take(files: File[]) {
    if (!files.length) return;
    if (msg) msg.textContent = " · 읽는 중…";
    const lines = await uploadFiles(files, store);
    if (msg) msg.textContent = ` · ${lines.join(" / ")}`;
    onChange();
  }
  input?.addEventListener("change", () => { void take(Array.from(input.files ?? [])).then(() => { input.value = ""; }); });
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("is-over"); });
  el.addEventListener("dragleave", () => el.classList.remove("is-over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("is-over"); void take(Array.from(e.dataTransfer?.files ?? [])); });
}

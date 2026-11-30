// 엑셀 올리기(비상용): 확장 없이 손으로 내려받은 엑셀을 이 브라우저 안에서만 읽어 저장한다. 서버로 보내지 않는다.
import { indexedDbBackend, makeStore } from "../localstore";
import { KINDS, mergeUpload, parseSheets, UploadError, type Grid } from "./parse";
import { readWorkbook } from "./xlsx";

export interface FileLike { name: string; arrayBuffer(): Promise<ArrayBuffer> }
type Store = ReturnType<typeof makeStore>;
type Reader = (buf: ArrayBuffer, name: string) => Promise<Grid[]>;

/** 파일마다 읽어 그 자료에 한 칸(파일 이름)으로 저장하고, 파일마다 결과 한 줄을 돌려준다. 금액은 담지 않는다. */
export async function uploadFiles(files: FileLike[], store: Store, read: Reader = readWorkbook,
  now: () => string = () => new Date().toISOString()): Promise<string[]> {
  const lines: string[] = [];
  for (const f of files) {
    try {
      const { kind, rows } = parseSheets(await read(await f.arrayBuffer(), f.name), f.name);
      const prev = (await store.loadUploads())[kind];
      await store.saveUpload(kind, mergeUpload(prev, kind, f.name, rows, now()));
      lines.push(`${f.name}: ${KINDS[kind].short} ${rows.length.toLocaleString("ko-KR")}줄 저장`);
    } catch (e) {
      lines.push(e instanceof UploadError ? e.message : `${f.name}: 읽지 못했습니다 (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return lines;
}

/** "엑셀 올리기(비상용)" 칸을 그린다. 저장이 끝나면 onChange 를 부른다. */
export function mountUpload(el: HTMLElement, onChange: () => void, store: Store = makeStore(indexedDbBackend())): void {
  el.innerHTML = `<section class="tool">
    <h2>엑셀 올리기(비상용)</h2>
    <p class="tool-hint">위하고에서 내려받은 분개장·매입매출장·전자세금계산서·자금계획서 엑셀(.xlsx)을 고르세요. 이 PC 브라우저 안에만 저장되고 밖으로 보내지 않습니다.</p>
    <div class="tool-row"><label class="tool-btn">엑셀 파일 고르기<input type="file" multiple accept=".xlsx,.xls"></label></div>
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

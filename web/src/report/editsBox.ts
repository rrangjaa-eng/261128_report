// 대표 보고 옆 「고친 곳」(승인 시안 2026-12-27): 보고서를 덮던 서랍 대신 옆 칸 표. 칸마다 원래 | 고친 값 | 되돌리기.
// 이름을 누르면 보고서의 그 줄을 노랗게 하고 화면 안으로 옮긴다(reportPage.ts showEdit). 그 줄이 이 보고서에 없으면 이름만 적는다.
// 지난 보고에서만 뺀 줄은 아래에 따로, 자료에서 빠져 안 쓰는 줄은 맨 아래 한 줄로 접어 두고 한 번에 지울 수 있게 한다.
import { FIELDS, editRowId, editValueText, liveEdits, type EditKind, type EditStatus, type Val } from "./edits";
import { esc } from "./format";
import { cnt, wonT } from "../calc/money";
import type { ReportModel } from "./model";

const KIND_ORDER: EditKind[] = ["pay", "payg", "req", "ar", "inv", "proj"];
const plain = (html: string) => html.replace(/<[^>]+>/g, "");
const isGone = (x: EditStatus) => x.state === "자료에 없음", isPast = (x: EditStatus) => x.state === "지난 보고";

/** st = editStatus 결과, doc = 지금 그린 보고서 글(그 줄이 있는지 봄), on = 노랗게 한 줄(「종류|열쇠」), open = 안 쓰는 고침을 펴 둠. */
export function editsBox(base: ReportModel, st: EditStatus[], doc: string, on = "", open = false): string {
  const live = liveEdits(st), gone = st.filter(isGone), past = st.filter(isPast);
  const show = (x: EditStatus, v: Val) => editValueText(base, x.edit.kind, x.edit.field, v, wonT);
  const at = (x: EditStatus) => FIELDS[x.edit.kind].fields.findIndex((f) => f.field === x.edit.field);
  // 줄 순서: 종류 → 원자료가 바뀐 줄 먼저 → 이름. 한 줄의 칸들은 붙여서.
  const moved = new Set(live.filter((x) => x.state === "원자료 바뀜").map(editRowId));
  const sorted = (xs: EditStatus[]) => [...xs].sort((a, b) => KIND_ORDER.indexOf(a.edit.kind) - KIND_ORDER.indexOf(b.edit.kind) || Number(moved.has(editRowId(b))) - Number(moved.has(editRowId(a)))
    || a.label.localeCompare(b.label, "ko") || editRowId(a).localeCompare(editRowId(b)) || at(a) - at(b));
  const cell = (v: string, cls: string, sub = "") => `<td role="cell" class="n${cls}" title="${plain(v)}">${v}${sub}</td>`;
  const row = (x: EditStatus) => {
    const id = editRowId(x), f = FIELDS[x.edit.kind].fields[at(x)]?.label ?? x.edit.field, off = isGone(x) || isPast(x), here = !off && doc.includes(`data-edit="${esc(id)}"`);
    const name = here ? `<button type="button" class="ed-go" data-ed-go="${esc(id)}" aria-pressed="${id === on}" title="${esc(x.label)}">${esc(x.label)}</button>` : `<span class="ed-nm" title="${esc(x.label)}">${esc(x.label)}</span>`;
    const now = x.state === "원자료 바뀜" ? `<small class="warn">지금 ${show(x, x.now)}</small>` : "";
    return `<tr role="row"${here && id === on ? ` class="on"` : ""}><td role="cell" class="ed-what">${name}<small title="${esc(f)}">${esc(f)}</small></td>${cell(show(x, x.edit.orig), " was", now)}${cell(`<b>${show(x, x.edit.value)}</b>`, " new")}<td role="cell" class="ed-act"><button type="button" class="btn sm" data-undo="${esc(x.id)}" aria-label="${off ? "지우기" : "되돌리기"}: ${esc(x.label)} ${esc(f)}">${off ? "지우기" : "되돌리기"}</button></td></tr>`;
  };
  const kinds = KIND_ORDER.map((k) => [k, sorted(live.filter((x) => x.edit.kind === k))] as const).filter(([, xs]) => xs.length);
  const body = kinds.map(([k, xs]) => `<tbody role="rowgroup"><tr role="row" class="ed-k"><th role="rowheader" scope="colgroup" colspan="4">${esc(FIELDS[k].title)}</th></tr>${xs.map(row).join("")}</tbody>`).join("")
    + (past.length ? `<tbody role="rowgroup"><tr role="row" class="ed-k"><th role="rowheader" scope="colgroup" colspan="4">지난 보고에서만 뺀 것(이 보고에는 들어감)</th></tr>${sorted(past).map(row).join("")}</tbody>` : "");
  const table = (rows: string) => `<table class="ed-tbl" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">줄</th><th role="columnheader" class="n">원래</th><th role="columnheader" class="n">고친 값</th><th role="columnheader" class="ed-act"><span class="vh">되돌리기</span></th></tr></thead>${rows}</table>`;
  const unused = gone.length ? `<details class="ed-unused"${open ? " open" : ""}><summary>안 쓰는 고침 ${cnt(gone.length)}건</summary><p>고친 줄이 자료에서 빠져 보고서에 쓰지 않습니다. <button type="button" class="btn sm" data-undo-gone>모두 지우기</button></p>${table(`<tbody role="rowgroup">${sorted(gone).map(row).join("")}</tbody>`)}</details>` : "";
  return `<section class="ed-side" id="report-edits" aria-label="고친 곳"><h2 tabindex="-1">고친 곳${live.length ? ` ${live.length}` : ""}</h2>`
    + (body ? `<p>원래 자료는 그대로 있고 대표 보고에서만 바뀝니다.</p>${table(body)}` : `<p>이 보고서에서 고친 곳이 없습니다.</p>`) + unused
    + `</section>`;
}

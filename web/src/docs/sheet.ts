// 자료 › 서류(#data/docs) 표 한 장(승인 시안 A 2026-12-28): 서류마다 있는지·오래됐는지와 올리기·열기. 그리기만 한다. 움직임은 docs/ui.ts.
import { sayHtml, say } from "../calc/how";
import type { DocKind } from "../../../server/doc-kinds.mjs";
import { cnt } from "../calc/money";
import { seoulWhen, toYmd } from "../calc/util";
import { agmDay } from "../closing/rules";
import { esc } from "../report/format";
import { ftAttrs, ftSort, ftWrap } from "../report/filterTable";
import { caret, dTd, ghName, pair, sheetBox, tTd, th } from "../report/sheet";

export const DOCS_SHEET = "docs-sheet";
const COLS = 5;

export interface DocFile { id: string; kind: DocKind; name: string; /** 올릴 때 적은 날짜(뜻은 종류의 ask) */ date: string; /** 올린 때 */ at: string; size: number }
/** docs = null: 아직 못 읽음(읽는 중이거나 error). 새로 올린 것이 먼저. */
export interface DocsView { docs: readonly DocFile[] | null; error?: string; today: string }

interface Line { k: DocKind; name: string; use: string; /** 올릴 때 묻는 날짜 */ ask: string; /** 날짜 뒤에 붙는 말 */ tail: string }
const GROUPS: { name: string; lines: Line[] }[] = [
  { name: "회사 기본", lines: [
    { k: "articles", name: "정관", use: "결산·배당·임원 보수", ask: "시행일", tail: " 시행" },
    { k: "registry", name: "등기부등본", use: "은행 제출, 설립일 확인", ask: "발행일", tail: " 발행" },
    { k: "bizreg", name: "사업자등록증", use: "은행·거래처 제출", ask: "발행일", tail: " 발행" },
    { k: "shareholders", name: "주주명부", use: "배당, 주주총회", ask: "기준일", tail: " 기준" }] },
  { name: "확인서·인증", lines: [
    { k: "sme", name: "중소기업 확인서", use: "세액 감면, 은행 제출", ask: "유효기간 마지막 날", tail: "까지" },
    { k: "rnd", name: "전담부서 인정서", use: "연구개발 공제", ask: "발행일", tail: " 발행" },
    { k: "credit", name: "신용평가 확인서", use: "은행 제출, 작년 평가값", ask: "유효기간 마지막 날", tail: "까지" }] },
  { name: "규정·결의", lines: [
    { k: "retire", name: "임원퇴직금 지급규정", use: "퇴직금 비용 인정", ask: "시행일", tail: " 시행" },
    { k: "paycap", name: "임원 보수 한도 결의서", use: "임원 보수 비용 인정", ask: "결의일", tail: " 결의" }] },
];
export const DOC_LINES: readonly Line[] = GROUPS.flatMap((g) => g.lines);
export const MASK_NOTE = "주민번호 뒷자리를 가린 파일만 올리세요.";
/** 등기부등본을 「새로 발급」으로 알리는 때(발행 뒤 달 수). */
const REGISTRY_MONTHS = 3;

/** 다 지난 달 수(9/28 → 12/28 = 3, 9/29 → 12/28 = 2). */
function monthsSince(from: string, to: string): number {
  const [a, b] = [toYmd(from), toYmd(to)];
  return (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(4, 6) - +a.slice(4, 6) - (b.slice(6) < a.slice(6) ? 1 : 0);
}
/** need = 지금 올릴 것(제목에서 셈), nd = 노란 줄. */
export function docState(k: DocKind, d: DocFile | undefined, today: string): { text: string; need: boolean; nd: boolean } {
  const need = (text: string) => ({ text, need: true, nd: true }), ok = (text: string) => ({ text, need: false, nd: false });
  if (!d) return need(k === "shareholders" ? `아직 없음. ${MASK_NOTE}` : k === "paycap" ? "아직 없음. 해마다 한 번" : "아직 없음");
  if (k === "registry") {
    const n = monthsSince(d.date, today);
    if (n >= REGISTRY_MONTHS) return { text: `발행한 지 ${cnt(n)}개월. 은행에 낼 때 새로 발급하세요.`, need: false, nd: true };
  }
  if (k === "sme" || k === "credit") return d.date < today ? need("유효기간이 끝났습니다. 새로 받아 올리세요.") : ok("유효기간 안");
  if (k === "paycap") {
    // 기한이 지난 가장 최근 해. 올해 기한 전에는 작년 것이 있어야 한다(해가 바뀌었다고 빠진 해가 사라지지 않게).
    const now = +today.slice(0, 4), y = toYmd(today) > agmDay(now - 1) ? now : now - 1;
    if (+d.date.slice(0, 4) < y) return need(`${y}년 결의서가 없습니다. 해마다 한 번 올리세요.`);
  }
  return ok("가장 최근 것");
}

const KB = 1024, MB = KB * KB;
/** 파일 크기 글(목록과 한도 안내가 함께 쓴다). */
export const sizeText = (n: number): string => (n >= MB ? `${cnt(n / MB, n % MB ? 1 : 0)}MB` : `${cnt(Math.max(1, Math.round(n / KB)))}KB`);
const open = (d: DocFile, label: string) => `<a class="btn sm" href="/api/docs/file?id=${encodeURIComponent(d.id)}" target="_blank" rel="noopener" aria-label="${esc(label)} 열기">열기</a>`;

export function renderDocs({ docs, error, today }: DocsView): string {
  const box = (title: string, lead: string, html: string, go: string) => sheetBox(DOCS_SHEET, [{ k: "docs", name: "서류", title, lead, html }], go, "");
  if (!docs) return error ? box("서류 목록을 읽지 못했습니다", error, "", '<button type="button" class="btn pri" data-doc-reload>다시 읽기</button>') : box("서류 목록을 읽고 있습니다", "", "", "");
  const need: string[] = [];
  const line = (l: Line, group: string): string => {
    const mine = docs.filter((d) => d.kind === l.k), d = mine[0], s = docState(l.k, d, today);
    if (s.need) need.push(l.name);
    const files = mine.length ? `<table><thead><tr><th>올린 때</th><th>파일</th><th>${l.ask}</th><th class="n">크기</th><th></th></tr></thead><tbody>${mine.map((x) => `<tr><td>${esc(seoulWhen(x.at) ?? x.at)}</td><td>${esc(x.name)}</td><td>${esc(x.date)}</td><td class="n">${sizeText(x.size)}</td><td class="act" data-l="처리">${open(x, x.name)}</td></tr>`).join("")}</tbody></table><p class="meta">${sayHtml(`새로 올려도 앞의 파일은 그대로 남습니다. 맨 나중에 올린 파일을 지금 것으로 봅니다.`)}</p>`
      : '<p class="meta">올린 파일이 없습니다.</p>';
    const btn = `<button type="button" class="btn sm" data-up-pick="${l.k}" aria-label="${l.name} ${d ? "새로 올리기" : "올리기"}">${d ? "새로 올리기" : "올리기"}</button>`;
    return pair(l.k, `<td>${caret(l.name, l.k)}</td>${tTd("쓰는 곳", l.use)}${dTd("보관본", d ? `${esc(d.date)}${l.tail}` : "")}<td class="wy">${say(s.text)}</td><td class="act" data-l="처리">${d ? open(d, l.name) : ""}${btn}</td>`,
      COLS, files, ` data-up="${l.k}"${ftAttrs({ q: [l.name, l.use, ...mine.map((x) => x.name)].join(" "), s: { name: l.name, date: d?.date ?? null }, by: { group } })}`, s.nd ? "nd" : "");
  };
  const body = GROUPS.flatMap((g, i) => g.lines.map((l) => line(l, `${i}|${g.name}`))).join("");
  const html = ftWrap("docs", { find: "서류·쓰는 곳·파일 이름", ph: "서류·쓰는 곳·파일", by: { options: [{ k: "group", label: "묶음" }], shut: [], head: `<tr class="ft-gh sum">${ghName("가지")}<td colspan="${COLS - 1}"></td></tr>` } },
    `<table class="csh csh-t csh-up csh-doc"><thead><tr>${th(ftSort("서류", "name", 1))}${th("쓰는 곳", "t")}${th(ftSort("보관본", "date"), "d")}${th("상태", "wy")}${th("", "act")}</tr></thead><tbody>${body}</tbody></table>`);
  const drop = "파일을 끌어다 놓아도 됩니다.";
  return box(need.length ? `올릴 서류가 ${cnt(need.length)}가지 있습니다` : "지금 올릴 서류는 없습니다", need.length ? `${need.join(", ")}입니다. ${drop}` : drop, html,
    '<button type="button" class="btn pri" data-up-pick="">서류 올리기</button>');
}

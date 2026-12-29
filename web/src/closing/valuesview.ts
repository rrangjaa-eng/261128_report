// 「정한 값」 한 장 그리기. 목록과 저장 규칙은 values.ts, 누르고 적는 움직임은 ui.ts.
import { say, sayHtml, linesOf } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { cnt } from "../calc/money";
import { GROUPS, SETS, showNumber, type ValueItem, type ValueSet } from "./values";

/** hit = 찾아온 값이나 묶음의 열쇠 · open = 펴 둔 묶음 · warnings = 주주 지분율 합 등 알릴 것 · words = 지난 해 결산일 때 묶음 이름의 「작년」을 연도로 바꾸기. */
export interface ValuesView { hit?: string | null; open?: ReadonlySet<string>; warnings?: string[]; words?: (t: string) => string }
/** 이보다 많은 묶음은 접힌 한 줄로 시작한다. */
const FOLD = 6;

/** 고치는 칸 하나. 짧은 고르기는 나란한 단추, 나머지는 펼침 목록이나 적는 칸. */
function control(v: ValueItem): string {
  const at = `data-set-value="${esc(v.key)}" aria-label="${esc(v.name)}"`, o = v.options;
  if (o && o.length < 4 && o.map(([, t]) => t).join("").length < 14) {
    // 시스템 값과 같은 것을 고른 답은 시스템 값으로 본다.
    const now = o.some(([k]) => k === v.value) ? v.value : "", sysOn = o.some(([k]) => k === "");
    return `<span class="vl-seg" role="group" aria-label="${esc(v.name)}">${o.map(([k, t]) => { const on = now === k && (k !== "" || sysOn);
      return `<button type="button" data-set-value="${esc(v.key)}" data-to="${esc(on && !sysOn ? "" : k)}" aria-pressed="${on}"${on && !sysOn ? ` title="다시 누르면 비웁니다"` : ""}>${esc(t)}</button>`; }).join("")}</span>`;
  }
  if (o) return `<select ${at}>${o.some(([k]) => k === "") ? "" : `<option value="">${esc(v.sys || "안 고름")}</option>`}${o.map(([k, t]) => `<option value="${esc(k)}"${k === v.value ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  if (v.kind === "date") return `<input type="date" ${at} value="${esc(v.value)}">`;
  const num = v.kind === "number";
  return `<input type="text"${num ? ` inputmode="decimal"` : ""} ${at} value="${esc(num && v.value ? showNumber(v.key, v.value) : v.value)}"${v.sys ? ` placeholder="${esc(v.sys)}"` : ""}>${num && v.unit !== "원" && v.unit ? `<span class="meta">${esc(v.unit)}</span>` : ""}`;
}

const holderOf = (key: string) => /^sh_([^_]+)_name$/.exec(key)?.[1];
const row = (v: ValueItem, x: { hit: boolean; hidden: boolean }) => {
  const holder = holderOf(v.key);
  return `<tr class="val${x.hit ? " hit" : ""}${v.need || v.odd ? " nd" : ""}" data-v="${esc(v.key)}"${v.set ? ` data-in="${v.set}"` : ""}${x.hidden ? " hidden" : ""}><td>${esc(v.name)}</td><td><span class="vl-cell">${control(v)}</span></td><td class="m0">${esc(v.sys)}</td><td class="m0">${esc(v.eff)}</td><td class="wr">${v.odd ? `<b>${say(v.odd)}</b>` : ""}${say(v.q)}${holder ? `<button type="button" class="linklike" data-holder-del="${esc(holder)}">이 주주 빼기</button>` : ""}</td></tr>`;
};

export function valuesHtml(vs: ValueItem[], x: ValuesView = {}): string {
  const group = (g: (typeof GROUPS)[number]) => {
    const mine = vs.filter((v) => v.group === g[0]), seen = new Map<string, ValueItem[]>();
    // 묶음이 없는 값은 저마다 한 줄, 있는 값은 묶음끼리.
    for (const v of mine) { const k = v.set ?? v.key; seen.set(k, [...(seen.get(k) ?? []), v]); }
    if (g[0] === "fact" && !seen.has("shareholders")) seen.set("shareholders", []);
    return `<tr class="gp"><td colspan="5">${esc(g[1])} ${cnt(mine.length)}개<span class="meta">${esc(g[2])}</span></td></tr>${[...seen].map(([k, xs]) => {
      const holders = k === "shareholders", add = holders ? `<button type="button" class="tool-btn" data-holder-add>주주 더하기</button>` : "";
      const warn = holders ? linesOf(...(x.warnings ?? [])) : "";
      if (!holders && xs.length < FOLD) return xs.map((v) => row(v, { hit: x.hit === v.key || (!!v.set && x.hit === v.set), hidden: false })).join("");
      const set = k as ValueSet, open = !!x.open?.has(set) || x.hit === set || xs.some((v) => v.key === x.hit), blank = xs.filter((v) => !v.value).length, need = xs.filter((v) => v.need).length, odd = xs.filter((v) => v.odd).length;
      const state = !xs.length ? "아직 없음" : need ? `${cnt(need)}개 답 안 함` : odd ? `${cnt(odd)}개 확인해 주세요` : blank === xs.length ? (g[0] === "sys" ? `${cnt(xs.length)}개 모두 시스템 값` : `${cnt(xs.length)}개 모두 빈칸`) : blank ? `${cnt(xs.length)}개 가운데 ${cnt(xs.length - blank)}개 적음` : `${cnt(xs.length)}개 모두 적음`;
      return `<tr class="kid${open ? " op" : ""}${need || odd || warn ? " nd" : ""}${x.hit === set ? " hit" : ""}" data-fold="${set}"><td><button type="button" class="fold-b" aria-expanded="${open}">${esc(x.words?.(SETS[set]) ?? SETS[set])}</button></td><td>${state}</td><td class="m0"></td><td class="m0">${esc(xs[0]?.eff ?? "주주별 세금")}</td><td class="wr">${warn ? say(warn) : xs.length ? `${esc(xs.slice(0, 3).map((v) => v.name).join(", "))}${xs.length > 3 ? " 등" : ""}` : "주주를 넣으면 배당과 세금을 주주마다 계산합니다."}</td></tr>`
        + xs.map((v) => row(v, { hit: x.hit === v.key, hidden: !open })).join("") + (add ? `<tr class="val no-print" data-in="${set}"${open ? "" : " hidden"}><td colspan="5">${add}</td></tr>` : "");
    }).join("")}`;
  };
  return `<table class="vl"><colgroup><col class="vl-name"><col class="vl-now"><col class="vl-sys"><col class="vl-eff"><col></colgroup><thead><tr><th>정한 값</th><th>지금 값</th><th class="m0">비우면 쓰는 값</th><th class="m0">바꾸면 달라지는 것</th><th>질문</th></tr></thead><tbody>${GROUPS.map(group).join("")}</tbody></table><p class="meta" data-values-none hidden>${sayHtml(`맞는 값이 없습니다. 다른 말로 찾아 보세요.`)}</p>`;
}

/** 표 오른쪽 위: 값 파일 단추와 찾기 칸. */
export const valuesTools = () => `<button type="button" class="tool-btn" data-csv-open>값 파일(CSV) 올리기</button><input type="search" data-values-find placeholder="정한 값에서 찾기" aria-label="정한 값에서 찾기" autocomplete="off">`;

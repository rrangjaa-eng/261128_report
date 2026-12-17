// 결산·세금 화면의 입력 칸 그리기(한 곳). 칸은 모두 `<label class="q">` + data-q(또는 attr) 이고, closing/ui.ts 가 그 속성으로 읽어 저장한다.
// 고르기의 저장 값은 키 그대로, 보이는 글자만 업무 용어(termShow). 숫자 키패드: number = 소수(율·%), int = 정수 숫자 키패드(원·명).
import { termShow } from "../termShow";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type QOption = string | readonly [value: string, text: string];
export interface QSpec {
  key: string;
  label: string;
  options?: readonly QOption[];
  kind?: "text" | "number" | "int" | "date";
  hint?: string;
  /** 넣어 둔 값(고르기는 고른 값). */
  value?: string | null;
  /** 고르기 맨 앞 빈 값의 글자. null 이면 빈 값 없음. */
  empty?: string | null;
  /** data-q 대신 쓸 속성 이름(값 없음, 예: data-law-by). 이때 key 는 쓰지 않는다. */
  attr?: `data-${string}`;
  placeholder?: string;
}

const INPUT: Record<NonNullable<QSpec["kind"]>, string> = {
  text: ` type="text"`,
  number: ` type="number" inputmode="decimal"`,
  int: ` type="number" inputmode="numeric"`,
  date: ` type="date"`,
};

export function qField(s: QSpec): string {
  const name = s.attr ?? `data-q="${esc(s.key)}"`;
  const v = s.value ?? "";
  const opt = (o: QOption) => {
    const [val, text] = typeof o === "string" ? [o, termShow(o)] : o;
    return `<option value="${esc(val)}"${v !== "" && val === v ? " selected" : ""}>${esc(text)}</option>`;
  };
  const empty = s.empty === undefined ? "미확인" : s.empty;
  const input = s.options
    ? `<select ${name}>${empty === null ? "" : `<option value="">${esc(empty)}</option>`}${s.options.map(opt).join("")}</select>`
    : `<input ${name}${INPUT[s.kind ?? "text"]}${v !== "" ? ` value="${esc(v)}"` : ""}${s.placeholder ? ` placeholder="${esc(s.placeholder)}"` : ""}>`;
  return `<label class="q"><span class="q-label">${esc(s.label)}</span>${input}${s.hint ? `<span class="meta">${esc(s.hint)}</span>` : ""}</label>`;
}

/** 저장하고 다시 계산하는 결산 칸 묶음. */
export const qForm = (title: string, body: string, note = "", button = "저장하고 재계산") =>
  `<form class="closing-form"><h4>${esc(title)}</h4>${note ? `<p class="meta">${esc(note)}</p>` : ""}${body}<button type="submit" class="tool-btn">${esc(button)}</button></form>`;

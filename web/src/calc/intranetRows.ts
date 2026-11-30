// 인트라넷 목록 머리글이 화면 표기 그대로 저장된다. 실제 지급 요청 목록(2026-11-30 백업)의 거래처 칸 머리글은 '파트너(페이먼트)'라
// 계산이 읽는 '파트너'가 비어 있었다(예전 프로그램도 같은 별칭을 씀). 같은 칸의 다른 이름만 바꾼다. 값은 그대로.
import type { RawRow } from "./journal";

const PAYMENT_ALIASES: Record<string, string> = { "파트너(페이먼트)": "파트너" };

/** 지급 요청 줄: 별칭 머리글을 계산이 쓰는 이름으로(이미 그 이름 칸이 있으면 그대로 둠). */
export function paymentRow(r: RawRow): RawRow {
  let out = r;
  for (const [from, to] of Object.entries(PAYMENT_ALIASES)) {
    if (from in r && !(to in r)) out = { ...out, [to]: r[from] };
  }
  return out;
}

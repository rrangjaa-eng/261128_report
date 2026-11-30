// 백업에서 되살릴 자료의 모양을 살핀다(순수 함수, 시험 가능).
import { SOURCES } from "./lib.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** 자료 하나({label, parts:{열쇠:{at, rows:[]}}})가 맞는 모양인지. */
const goodCapture = (c) => isObj(c) && typeof c.label === "string" && isObj(c.parts)
  && Object.values(c.parts).every((p) => isObj(p) && typeof p.at === "string" && Array.isArray(p.rows));

/** 되살릴 자료 전체를 살핀다. 아는 자료 이름(SOURCES)만 받는다. */
export function checkRestore(captures) {
  if (!isObj(captures)) return { ok: false, error: "되살릴 자료가 없습니다." };
  for (const [k, c] of Object.entries(captures)) {
    if (!SOURCES[k]) return { ok: false, error: `모르는 자료 이름: ${k}` };
    if (!goodCapture(c)) return { ok: false, error: `자료 모양이 맞지 않습니다: ${k}` };
  }
  return { ok: true, captures };
}

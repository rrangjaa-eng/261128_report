// 확장 창에 적을 글(popup.js 가 그린다). 자료 값은 없고 줄 수·받은 때·못 받은 까닭만.
import { SOURCES } from "./lib.js";
import { STEPS } from "./auto-lib.js";
import { cnt } from "../../web/src/calc/money.ts";
import { seoulWhen } from "../../web/src/calc/util.ts";

const when = (iso) => (iso && seoulWhen(iso)) || "";
/** 자료마다 한 줄: 이름 · 줄 수 · 받은 때. */
export const listRows = (sum) => Object.entries(SOURCES).map(([source, s]) => {
  const got = sum?.[source];
  return { source, label: s.label, rows: got ? `${cnt(got.rows)}줄` : "아직 없음", at: got ? when(got.at) : "" };
});
/** 마지막으로 받아 봤을 때 다 받지 못한 단계(그 뒤에 받았으면 빠진다). last = 수집 기록(runlog.js). */
export const missed = (last) => STEPS.filter((s) => last?.[s.id] && last[s.id].state !== "끝").map((s) => {
  const x = last[s.id];
  return `${s.label}: ${when(x.at)}에 ${x.state === "못 함" ? "받지 못함" : "일부만 받음"}${x.note ? ` · ${x.note}` : ""}`;
});

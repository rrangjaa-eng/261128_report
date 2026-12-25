// 진행 건(칸반) 그리기(계산은 board.ts). 카드는 고르기 칸이나 끌어 옮기기로 옮긴다.
import { cnt } from "../calc/money";
import { esc } from "../report/format";
import { md } from "./aggregate";
import { boardCards, DONE_DAYS, type Card } from "./board";
import { STAGES, type Worklog } from "./model";
import { opt } from "./uiParts";

export function boardHtml(wl: Worklog, today: string): string {
  const cards = boardCards(wl, today);
  const card = (c: Card) => {
    const todo = c.todos.find((t) => !t.doneOn), wait = c.stage === "회신 기다림" ? [c.who, c.days ? `${cnt(c.days)}일째` : "오늘부터"].filter(Boolean).join(" · ") : "";
    const late = !!c.due && c.due < today && c.stage !== "끝남", sub = [wait ? esc(wait) : "", c.due && c.stage !== "끝남" ? `<span class="${late ? "bad" : ""}">${md(c.due)}까지</span>` : "", c.entries.length ? `일지 ${cnt(c.entries.length)}건` : "", `마지막 ${md(c.last)}`].filter(Boolean).join(" · ");
    return `<li class="wl-kcard" draggable="true" data-card="${esc(c.key)}"><strong>${esc(c.title)}</strong><span class="meta wl-sub">${sub}</span><span class="wl-acts"><select data-move="${esc(c.key)}" aria-label="옮기기: ${esc(c.title)}">${STAGES.map((s) => opt(s, s, s === c.stage)).join("")}</select>${todo ? `<button type="button" class="link-btn" data-tedit="${esc(todo.id)}">고치기</button>` : ""}${c.caseId && c.stage !== "끝남" ? `<button type="button" class="link-btn" data-cont="${esc(c.caseId)}">이어서 기록</button>` : ""}</span></li>`;
  };
  return `<div class="wl-kan">${STAGES.map((s) => { const xs = cards.filter((c) => c.stage === s);
    return `<section class="wl-kcol" data-stage="${s}"><h3>${s} <span class="count">${cnt(xs.length)}</span></h3>${xs.length ? `<ul data-page="k${STAGES.indexOf(s)}">${xs.map(card).join("")}</ul>` : `<p class="meta">없음</p>`}</section>`; }).join("")}</div>
<p class="note">며칠 이어지는 일만 나옵니다. 옮기면 「오늘」에 일지로 넣을 줄이 생깁니다. 끝남은 ${DONE_DAYS}일 동안 보입니다.</p>`;
}

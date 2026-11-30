// 대표 연간 보고용 요약. 대표에게는 신용등급 추정 범위와 결산 전 할 일(최대 5개)만 보여 준다.
import type { creditPreview } from "./creditrating";

const MAX_TODO = 5;
/** "할 일 — 긴 설명"에서 앞의 쉬운 말만 남긴다. */
const short = (s: string) => s.split(" — ")[0]!.trim();

export function annualClosingSummary({ credit, todos }: { credit: ReturnType<typeof creditPreview>; todos: string[] }) {
  const { lo, hi } = credit.grade; // lo = 나쁜 쪽, hi = 좋은 쪽
  const gradeRange = lo === hi ? `${hi} (추정)` : `${hi} ~ ${lo} (추정)`;
  const todo: string[] = [];
  for (const t of [...credit.todo, ...todos].map(short)) {
    if (t && !todo.includes(t)) todo.push(t);
    if (todo.length === MAX_TODO) break;
  }
  return { gradeRange, todo };
}

// 자동 검토(코덱스)가 끝나야 머지할 수 있게 커밋에 머지 조건을 표시한다(.github/workflows/review-gate.yml 이 부른다).
// 검토는 PR 을 열거나 초안을 ready 로 바꿀 때만 시작되고, 새 커밋은 저절로 다시 검토하지 않는다.
// 지적이 남았는지는 여기서 보지 않는다. 지적은 줄 대화로 달리고, 해결하지 않은 대화는 GitHub 규칙(.github/main-ruleset.json)이 막는다.
import { pathToFileURL } from "node:url";

export const CONTEXT = "코덱스 검토";
/** chatgpt-codex-connector[bot]. 저장소가 공개라 누구나 댓글을 쓸 수 있어 쓴 계정으로 가린다. */
export const REVIEWER_ID = 199175422;
const WAIT_MS = 15 * 60_000, EVERY_MS = 20_000;

/** 이 커밋의 검토가 끝났으면 done, 아니면 waiting. */
export function reviewOf(comments, sha) {
  for (const c of comments) {
    if (c.user?.id !== REVIEWER_ID) continue;
    const m = /<!-- codex-review-state:v1 (\{.*?\}) -->/s.exec(c.body ?? "");
    if (!m) continue;
    let state;
    try { state = JSON.parse(m[1]); } catch { continue; }
    const parts = [state.code_review, state.security_review].filter(Boolean);
    if (state.code_review && parts.every((p) => p.commit_sha === sha && p.status === "completed")) return "done";
  }
  return "waiting";
}

export async function gate({ action, draft, sha }, { comments, setStatus, sleep, now }) {
  if (draft) return; // 초안은 어차피 머지되지 않고, 표시가 없으면 막힌 채다.
  if (action === "synchronize") {
    await setStatus("pending", "새 커밋은 검토 전입니다. PR을 초안으로 바꿨다가 다시 ready로 하면 검토가 시작됩니다.");
    return;
  }
  await setStatus("pending", "자동 검토가 끝나기를 기다립니다(최대 15분).");
  const end = now() + WAIT_MS;
  for (;;) {
    try {
      if (reviewOf(await comments(), sha) === "done") { await setStatus("success", "이 커밋의 자동 검토가 끝났습니다."); return; }
    } catch (e) { console.log(`댓글을 읽지 못해 다시 봅니다: ${e.message}`); }
    if (now() >= end) break;
    await sleep(EVERY_MS);
  }
  console.log("::warning::자동 검토가 15분 동안 끝나지 않아 검토 없이 풉니다");
  await setStatus("success", "응답 없음: 15분 동안 자동 검토가 끝나지 않아 검토 없이 풀었습니다.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_SERVER_URL, GITHUB_RUN_ID, ACTION, DRAFT, SHA, PR } = process.env;
  const api = async (path, body) => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };
  await gate({ action: ACTION, draft: DRAFT === "true", sha: SHA }, {
    comments: () => api(`issues/${PR}/comments?per_page=100`),
    setStatus: (state, description) => api(`statuses/${SHA}`, { state, description, context: CONTEXT,
      target_url: `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` }),
    sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)), now: Date.now });
}

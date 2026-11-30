// 서버가 확인한 로그인 계정을 보여 준다. 서버는 허용된 계정이 아니면 이 화면 자체를 주지 않는다.
const who = document.getElementById("who")!;

fetch("/api/me")
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then((me: { email: string }) => { who.textContent = `${me.email} 로 들어왔습니다.`; })
  .catch(() => { who.textContent = "로그인 정보를 확인하지 못했습니다."; });

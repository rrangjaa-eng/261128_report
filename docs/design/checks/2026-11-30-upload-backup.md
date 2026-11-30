# 점검표 — 엑셀 올리기·백업 (2026-11-30)

화면: web/index.html, web/src/main.ts, web/src/view.ts, web/src/style.css, web/src/upload/, web/src/backup/

목적: 확장이 안 될 때 위하고 엑셀을 손으로 올려 같은 표로 보고, 모은 자료를 파일 하나로 백업·되살린다.

- [x] 할 일은 버튼 하나씩, 안내는 한 줄
  근거: 맨 아래 「엑셀 올리기」(파일 고르기 버튼 하나)와 「백업」(내려받기·되살리기 두 버튼)만, 각 안내 한 줄(실제 화면 e2e 캡처).
- [x] 두 도구의 모양이 같다
  근거: 두 곳 모두 .tool·.tool-btn 공용 스타일로 통일, 영어 기본 "Choose Files" 숨김(style.css).
- [x] 올린 자료가 개요 표에 바로 나온다
  근거: 올린 뒤 개요에 "분개장(엑셀) 2줄"이 추가됨(upload.cjs), 확장이 없어도 올린 자료는 보임(main.ts showOverview).
- [x] 개인정보·합계 줄은 저장하지 않는다
  근거: 연락처 칸과 합계 줄이 빠지고 2줄만 저장(upload.cjs, scrub.test.ts).
- [x] 되살리기는 덮어쓰기 전에 묻는다
  근거: 되살리기 전 확인 창(ask), 빈 백업 되살리면 올린 자료 사라지고 원래 백업으로 다시 돌아옴(upload.cjs).
- [x] 휴대폰 폭에서 가로 스크롤 없음
  근거: 390px 에서 HSCROLL false, 480px 이하에서 버튼 줄바꿈.
- [x] 금액이 화면에 나오지 않는다
  근거: 결과 문구는 파일 이름·종류·줄 수만 씀(upload/ui.ts).
- [x] 자료가 밖으로 나가지 않는다
  근거: 엑셀 읽기·백업 모두 브라우저 안(DecompressionStream, Blob 내려받기). e2e에서 GET 외 요청 없음.

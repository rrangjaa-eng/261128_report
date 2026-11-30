# 점검표 — 사이트 디자인 다시(업무 도구형 B) (2026-11-30)

화면: web/index.html, web/src/main.ts, web/src/view.ts, web/src/style.css, web/src/closing/view.ts, web/src/closing/ui.ts
기준: 사용자 선호(깔끔·AI 티 없음·휴대폰 편함) · 사용자 선택 카드 "B 업무 도구형"(2026-11-30 06:08 UTC)

계기: PR 17(메뉴 나누기) 뒤에도 "지금도 사이트 화면이 보기 불편하니까 사이트 디자인을 다시 해". 평가: 글자 크기·굵기가 거의 같아 눈 갈 곳이 없음, 첫 화면에 숫자 없음, 결산이 화면 10장 길이.
시안 A 장부형 · B 업무 도구형 · C 조밀 요약형을 실제 앱(가짜 자료)으로 찍어 카드로 물음 → B.

## 정보 구조
- [x] 현황·결산 맨 위에 숫자 줄(모은 자료 n/9 · 점검 문제 n건 · 법인세 더 낼 돈 / 더 낼 돈 · 감면 판정 수 · 신용등급)
  근거: view.ts renderHomeFigures, closing/view.ts .figs, view.test·closing/view.test.
- [x] 결산을 네 부분(법인세 / 감면·공제 / 신용·배당 / 예산·보고)으로 나눠 한 번에 하나만 보임
  근거: .cpart hidden, 버튼 aria-pressed, 답 저장 뒤에도 고른 부분 유지(Playwright "after save still credits true").
- [x] 더 낼 돈 숫자를 누르면 결산으로 이동
  근거: Playwright fig→closing true.

## 시각 계층·구성 요소
- [x] PC 1000px 이상: 왼쪽 어두운 메뉴(208px), 차가운 회색 바탕(#f2f4f6)에 흰 판(1px #d5dae0, r6). 웜톤 없음.
  근거: style.css 업무 도구형 블록, fin/x-pc-*.png.
- [x] 숫자 24px 굵게·자릿수 맞춤(tabular-nums), 이름 13px 회색 — 숫자가 먼저 보임
  근거: .fig dd.
- [x] 새 색은 회색 두 개(#f2f4f6 바탕, #d5dae0 판 선)와 메뉴 #1f2731만. 상태색은 기존 --bad·--warn.

## 휴대폰
- [x] 390에서 가로 넘침 없음(세 화면 scrollWidth 390), 위 메뉴 3칸, 숫자 줄은 판 하나에 줄 단위
  근거: fin/x-phone-*.png. 모은 자료 표는 폰에서 '모은 때' 열을 숨김(숫자 줄에 마지막 모은 때 있음).
- [x] 버튼·메뉴 터치 44px 이상(결산 네 부분 버튼 44px, 메뉴 52px).

## 확인
- [x] tsc 통과, vitest 478 통과, 실제 앱 화면 PC 1440·폰 390 촬영(가짜 자료). 실제 회사 자료로는 확인 못 함(IAP 로그인).

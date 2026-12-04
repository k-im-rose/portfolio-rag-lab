# 제출용 링크·내용 (복사해서 사용)

## 링크
- GitHub 저장소: https://github.com/k-im-rose/portfolio-rag-lab
- 배포 주소(교안용 앱, GitHub Pages): https://k-im-rose.github.io/portfolio-rag-lab/
- README: https://github.com/k-im-rose/portfolio-rag-lab/blob/main/README.md
- PRD: https://github.com/k-im-rose/portfolio-rag-lab/blob/main/PRD.md
- 대상 포트폴리오: https://k-im-rose.github.io

## 제출 본문 (그대로 붙여넣기)
```text
[과제] 04-05 메인 퀘스트 — 포트폴리오 RAG 챗봇

■ 만든 것
공개된 제 포트폴리오(https://k-im-rose.github.io)를 근거로 답하는 RAG 챗봇의 교안 실습 앱입니다.
브라우저 임베딩(embeddinggemma-300m, 768차원) → 하이브리드 검색(코사인 + BM25) → 로컬 Ollama(qwen3.5:2b) 답변,
출처 칩, 교안 판정 배지를 구현했고, 청크는 공개 사이트 원문만 15개(PF-001~015) 씁니다.

■ 링크
- 저장소: https://github.com/k-im-rose/portfolio-rag-lab
- 배포 주소: https://k-im-rose.github.io/portfolio-rag-lab/
- README(실험·시행착오·한계 기록): 저장소 README.md

■ 실험(Q1~Q9, 변수 1개: 청크 수)
청크 수 10+5 vs 3+1을 같은 질문으로 비교하고 저장한 답변·근거로 2차 채점했습니다(모델 재호출 없음, 채점은 같은 작성자(Claude)가 해 한계가 있음).
보충 자료를 추가했더니 새 질문에는 도움이 됐지만 기존 질문의 검색 재현율이 떨어진 결과도 README 18절에 기록했습니다.

■ 정직하게 밝히는 한계·미실시
- 배포 주소에서 Ollama 답변 생성: **미검증**(정적 화면·15청크 로딩·연결 실패 안내 화면까지만 확인)
- 동료 사용자 테스트: 2026-12-08 예정(미실시). 실제 채용 관계자 검증: 미실시
- 27청크 기준 Q1~Q9, 5+2 설정의 미실행 24문항: 미실시
- 배포 앱은 교안용이며, 채용 관계자용 방문자 챗봇(서버 모델, 우측 하단 위젯)은 별도로 준비 중(UI 시안·Worker 코드만 있고 미배포)
- 로컬 모델 평가 중 노트북이 약 20분 멈춘 사고와 방향 전환(README 19절)
```

## 제출 전 체크
- [ ] 위 링크 3개가 열리는지(저장소·배포 주소·README)
- [ ] 배포 주소 질문→답변 확인 결과를 본문에 반영(`docs/deployed-check.md`)
- [ ] 개인정보·비공개 자료가 저장소에 없는지: 2026-12-04 점검 완료(README 21절)

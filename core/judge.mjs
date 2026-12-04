// 교안 판정 프롬프트(앱과 Q1~Q9 실험 스크립트 공통). 답변과 같은 모델이 판정하므로 독립 평가가 아니다.
export const PROMPT = `당신은 RAG 챗봇 답변의 평가자입니다. 아래 [질문], [근거자료], [답변]을 읽고 다음 기준으로 JSON만 출력합니다.
grounded: 답변 내용이 근거자료에서 나왔는가 (true 또는 false)
noHalluc: 근거에 없는 사실을 지어내지 않았는가 (true 또는 false)
cited: 답변에 [ID] 표시가 있는가 (true 또는 false)
refusal: 근거자료에 답이 없어 답을 찾을 수 없다고 응답했으면 true, 그 외에는 false
score: grounded, noHalluc, cited를 반영한 0~100 사이 정수
comment: 짧은 한국어 평어
출력 예시: {"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"score":90,"comment":"근거에 맞게 답했습니다."}`;

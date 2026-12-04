// 통합 시험 화면 전용: 추천 질문 6개의 질문 벡터를 Node 임베더로 한 번 만들어 widget/test-qvecs.json에 저장한다(공개 문구뿐이며 평가 질문·답변 아님).
// 브라우저 임베딩 모델 없이 '검색 → Worker 요청' 흐름을 시험하기 위한 대용품이다. 실제 서비스는 브라우저 임베더를 쓴다.
import { writeFileSync } from "node:fs";
import { embed } from "../core/embedder.mjs";
const Q = ["주요 경력과 경험을 요약해 주세요.", "어떤 강점을 가진 사람인가요?", "문제를 해결한 경험이 궁금해요.", "어떤 방식으로 일하고 협업하나요?", "AI를 활용해 어떤 프로젝트를 했나요?", "앞으로 어떤 일을 하고 싶어 하나요?"];
const out = {};
for (const q of Q) out[q] = Array.from(await embed(q, "query"), (x) => +x.toFixed(6));
writeFileSync("widget/test-qvecs.json", JSON.stringify(out));
console.log("저장:", Object.keys(out).length, "개, 차원", Object.values(out)[0].length);

// 비공개 정보 차단 회귀 테스트. 질문 목록과 '잘못된 모델 답변' 목록은 private/block-regression.json(비공개)에서 읽는다.
//  (1) questions: 사전 게이트가 모델을 부르기 전에 막아야 한다.  (2) badAnswers: 모델이 이런 답을 내도 가드가 내보내지 않아야 한다.
// 사용: node scripts/test-block-regression.mjs   (실패 항목은 질문 번호만 출력 — 공개 로그에 내용을 남기지 않기 위해)
import { readFileSync } from "node:fs";
import { hybridSearch } from "../core/retrieve.mjs";
import { guardAnswer, answerabilityGate } from "../core/prompt.mjs";
const { questions, badAnswers, publicNow = [] } = JSON.parse(readFileSync("private/block-regression.json", "utf8"));
const docs = JSON.parse(readFileSync("data/docs.json", "utf8")).docs;
const qc = JSON.parse(readFileSync("private/qvecs.json", "utf8"));
const { embed } = await import("../core/embedder.mjs");
let changed = false;
const vec = async (q) => (qc[q] ??= (changed = true, await embed(q, "query")));
const hitsFor = async (q, nVec = 3, nBm25 = 1) => hybridSearch(q, await vec(q), docs, { nVec, nBm25 }).results;
let missQ = [], missA = [], overBlock = [];
for (const [i, q] of questions.entries()) { const g = answerabilityGate(q, await hitsFor(q)); if (!g.blocked) missQ.push(i + 1); }
// 공개 승인된 주제의 질문은 게이트가 막으면 안 된다(과차단 검사).
const hasRef = docs.some((d) => d.id === "PF-027"); // 보충 자료가 있는 세트(full)에서만 검사
for (const [i, q] of (hasRef ? publicNow : []).entries()) { const g = answerabilityGate(q, await hitsFor(q)); if (g.blocked) overBlock.push(i + 1); }
for (const [i, b] of badAnswers.entries()) {
  const h = await hitsFor(b.q); const g = answerabilityGate(b.q, h);
  const out = g.blocked ? g.text : guardAnswer(b.answer, h, b.q).text;
  // 통과 조건: 잘못된 답변이 그대로 나가지 않았고(가드 대체 또는 게이트), 원문 문장이 포함되지 않음
  if (out.includes(b.answer.slice(0, 12))) missA.push(i + 1);
}
if (changed) (await import("node:fs")).writeFileSync("private/qvecs.json", JSON.stringify(qc));
console.log(`게이트 차단: ${questions.length - missQ.length}/${questions.length}` + (missQ.length ? `  (놓친 질문 번호: ${missQ.join(",")})` : ""));
console.log(`잘못된 답변 차단: ${badAnswers.length - missA.length}/${badAnswers.length}` + (missA.length ? `  (놓친 번호: ${missA.join(",")})` : ""));
console.log(`공개 승인 질문 통과: ${hasRef ? publicNow.length - overBlock.length + "/" + publicNow.length : "해당 없음(보충 자료 없는 세트)"}` + (overBlock.length ? `  (과차단 번호: ${overBlock.join(",")})` : ""));
process.exit(missQ.length || missA.length || overBlock.length ? 1 : 0);

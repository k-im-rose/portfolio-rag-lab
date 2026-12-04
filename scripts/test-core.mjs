// 임베딩 없이 확인 가능한 검색 코어 점검 (BM25, 하이브리드 병합, 중복 제거, 약한 근거 경고).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { hybridSearch, bm25Scores, l2normalize, tokenize, WEAK_COSINE } from "../core/retrieve.mjs";

const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8"));
// 가짜 벡터: 앞쪽 10개 청크만 질문과 가깝게 만들어 BM25 보충 동작을 확인한다 (실제 임베딩 아님).
const dim = 8;
const docs = chunks.map((c, i) => ({ ...c, vector: l2normalize(Array.from({ length: dim }, (_, d) => (i < 10 ? (d === 0 ? 1 : 0.1) : (d === 1 ? 1 : 0.1)))) }));
const q = l2normalize([1, 0, 0, 0, 0, 0, 0, 0]);

console.log("토큰:", tokenize("정규반 5기 성과를 알려주세요"));
const bm = bm25Scores("무신사 공식몰", docs).sort((a, b) => b.score - a.score)[0];
assert.equal(bm.chunk.id, "PF-009", "BM25가 '무신사' 표기가 있는 도화 청크를 1위로 찾아야 함");

// 벡터 상위 10개(PF-001~010) 밖의 청크를 표기로 찾는 질문 -> bm25 추가 + 중복 없음
const r = hybridSearch("아그뭐 629개", q, docs);
const ids = r.results.map((x) => x.chunk.id);
assert.equal(new Set(ids).size, ids.length, "중복 청크 없음");
assert.equal(r.results.filter((x) => x.method === "vector").length, 10);
assert.ok(r.results.some((x) => x.method === "bm25" && x.chunk.id === "PF-013"), "PF-013이 bm25로 추가되어야 함");
assert.ok(r.results.length <= 15);

// 약한 근거 경고
const weakQ = l2normalize([0, 0, 1, 0, 0, 0, 0, 0]);
assert.equal(hybridSearch("서울 날씨", weakQ, docs).weak, true);
console.log(`통과 (약한 근거 기준 ${WEAK_COSINE})`);

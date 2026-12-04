// 브라우저 쪽 검색 연결: 질문 → (임베딩) → 하이브리드 검색(core/retrieve.mjs) → 청크 ID만 추려 Worker로 보낸다.
// embed(text) → Float32Array|number[]|null : 질문 벡터. 실제 서비스는 브라우저 임베더(embeddinggemma-300m), 통합 시험은 대용품(test-qvecs.json).
//   null이면 코사인 없이 BM25만으로 검색한다(weak=true로 표시되어 서버 프롬프트가 신중하게 답하게 한다).
import { hybridSearch } from "../core/retrieve.mjs";
import { searchQuery } from "../core/prompt.mjs";

export function createRetriever({ docs, embed, nVec = 5, nBm25 = 2 }) { // 방문자 기본 설정 5+2
  const zero = new Array(docs[0].vector.length).fill(0);
  return async function retrieve(question, history = []) {
    const q = searchQuery(history, question); // 후속 질문은 직전 질문과 합쳐 검색
    const v = (await embed(q)) ?? (await embed(question)) ?? zero;
    const r = hybridSearch(q, v, docs, { nVec, nBm25 });
    return { ids: r.results.map((x) => x.chunk.id), weak: r.weak || v === zero };
  };
}

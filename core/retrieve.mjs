// 공통 검색 모듈 (교안용 앱과 공개용 Worker가 함께 사용). 외부 의존성 없음.
// 교안 규칙: 벡터 코사인 상위 10개 + 겹치지 않는 양수 BM25 상위 최대 5개(보충 생략).
// BM25 점수는 코사인과 직접 비교하지 않는다(추가된 청크끼리 최고점으로 나눈 상대값만 기록).

export const WEAK_COSINE = 0.55;

const STOP = new Set([
  "은", "는", "이", "가", "을", "를", "의", "에", "에서", "도", "로", "으로", "와", "과", "및", "그", "저",
  "어떤", "무엇", "무슨", "뭐", "했나요", "있나요", "인가요", "알려", "주세요", "알려주세요", "해줘", "the", "a", "of", "and",
]);

// 한국어 조사가 붙은 표기("성과를")가 본문의 "성과"와 맞도록 흔한 1글자 조사만 떼어 낸다(어간이 2글자 이상일 때만).
const JOSA = /(?<=[\p{L}\p{N}]{2,})(을|를|은|는|이|가|의|에|도|로|와|과|만)$/u;

// josa=false로 끄면 조사 처리 이전 동작(변경 전)을 재현한다(실험 비교용).
export function tokenize(text, { josa = true } = {}) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((t) => (josa ? t.replace(JOSA, "") : t))
    .filter((t) => [...t].length >= 2 && !STOP.has(t));
}

// 벡터는 L2 정규화되어 있다고 가정하므로 내적 = 코사인 유사도
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function l2normalize(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

export function vectorSearch(qVec, docs, n = 10) {
  return docs
    .map((chunk) => ({ chunk, score: dot(qVec, chunk.vector), method: "vector" }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// BM25: 질문 토큰이 본문 토큰의 일부와 일치해도 센다(한국어 조사 붙은 표기 대응). 청크 본문만 검색한다(ID는 제외).
export function bm25Scores(question, docs, { k1 = 1.5, b = 0.75, josa = true } = {}) {
  const qTokens = [...new Set(tokenize(question, { josa }))];
  const docTokens = docs.map((d) => tokenize(d.text, { josa }));
  const avgLen = docTokens.reduce((s, t) => s + t.length, 0) / (docs.length || 1) || 1;
  const N = docs.length;
  const df = new Map();
  for (const q of qTokens) df.set(q, docTokens.filter((toks) => toks.some((t) => t.includes(q))).length);
  return docs.map((chunk, i) => {
    const toks = docTokens[i];
    let score = 0;
    for (const q of qTokens) {
      const tf = toks.filter((t) => t.includes(q)).length;
      if (!tf) continue;
      const idf = Math.log(1 + (N - df.get(q) + 0.5) / (df.get(q) + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * toks.length) / avgLen)));
    }
    return { chunk, score };
  });
}

/**
 * 하이브리드 검색.
 * @returns {{results: {chunk, score, method}[], weak: boolean, top1: number}}
 *   results: 벡터 결과 먼저(점수=코사인), 이어서 BM25 추가분(점수=추가분 중 최고점 대비 상대값 0~1).
 */
export function hybridSearch(question, qVec, docs, { nVec = 10, nBm25 = 5, josa = true } = {}) {
  const vec = vectorSearch(qVec, docs, nVec);
  const inVec = new Set(vec.map((r) => r.chunk.id));
  const bm = bm25Scores(question, docs, { josa })
    .filter((r) => r.score > 0 && !inVec.has(r.chunk.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, nBm25);
  const max = bm[0]?.score || 1;
  const added = bm.map((r) => ({ chunk: r.chunk, score: r.score / max, method: "bm25" }));
  const top1 = vec[0]?.score ?? 0;
  return { results: [...vec, ...added], weak: top1 < WEAK_COSINE, top1 };
}

// 프롬프트용 근거 블록: "[ID | section] 본문" (url 필드는 프롬프트에 넣지 않는다 — 출처 칩에서만 사용)
export function formatContext(results) {
  return results.map((r) => `[${r.chunk.id} | ${r.chunk.section}] ${r.chunk.text}`).join("\n\n");
}

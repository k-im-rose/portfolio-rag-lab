// 검색 기준선 기록: (A) BM25 조사 처리 전/후, (B) 풀링 방식(mean vs sentence_embedding)을 같은 질문 15개로 비교하고
// docs/experiments/retrieval-baseline.md 로 저장한다. 이 질문은 공개 사이트 내용 기준이라 공개해도 안전하다.
// 결과 해석은 사람이 표를 읽고 README에 적는다(이 스크립트는 수치만 기록, 개선 여부를 판정하지 않는다).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { embed } from "../core/embedder.mjs";
import { bm25Scores, vectorSearch, hybridSearch } from "../core/retrieve.mjs";

const Q = [
  ["정규반 5기 성과를 알려주세요", "PF-002"],
  ["정규반에서 실행반으로 전환율은 얼마였나요?", "PF-003"],
  ["챌린지 100% 달성자 비율이 어떻게 변했나요?", "PF-004"],
  ["실행반 모집 목표를 달성했나요?", "PF-005"],
  ["투자대회를 어떻게 개편했나요?", "PF-006"],
  ["패션 화보 일은 어떤 것을 했나요?", "PF-009"],
  ["APIIS에서는 무슨 일을 했나요?", "PF-011"],
  ["아그뭐가 뭐예요?", "PF-013"],
  ["해커톤에서 어떤 역할을 했나요?", "PF-015"],
  ["뉴스 선별 성능을 어떻게 검증했나요?", "PF-014"],
  ["코치 교육은 어떻게 했나요?", "PF-008"],
  ["무신사에 활용된 결과물은?", "PF-009"],
  ["LMS 이전에서 가입자가 얼마나 늘었나요?", "PF-008"],
  ["AI 용어를 설명하는 서비스를 만들었나요?", "PF-013"],
  ["내일 서울 날씨 알려줘", null],
];

const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const mean = load("data/docs.json"), sent = load("data/docs.sentence.json");
const rank = (arr, id) => { const i = arr.findIndex((r) => r.chunk.id === id); return i < 0 ? "-" : i + 1; };
const bmRank = (q, docs, josa) => {
  const s = bm25Scores(q, docs, { josa }).sort((a, b) => b.score - a.score);
  const pos = s.filter((r) => r.score > 0);
  return { pos: pos.length, rank: (id) => { const i = pos.findIndex((r) => r.chunk.id === id); return i < 0 ? "-" : i + 1; } };
};

const rows = [];
for (const [q, exp] of Q) {
  const qm = await embed(q, "query", { pooling: "mean" });
  const qs = await embed(q, "query", { pooling: "sentence" });
  const vm = vectorSearch(qm, mean.docs, 15), vs = vectorSearch(qs, sent.docs, 15);
  const off = bmRank(q, mean.docs, false), on = bmRank(q, mean.docs, true);
  const hy = hybridSearch(q, qm, mean.docs, { josa: true });
  rows.push({
    q, exp, vmRank: exp ? rank(vm, exp) : "-", vmTop: vm[0].score.toFixed(3), vsRank: exp ? rank(vs, exp) : "-", vsTop: vs[0].score.toFixed(3),
    offRank: exp ? off.rank(exp) : "-", offPos: off.pos, onRank: exp ? on.rank(exp) : "-", onPos: on.pos,
    inHybrid: exp ? (hy.results.some((r) => r.chunk.id === exp) ? "O" : "X") : "-", weak: hy.weak ? "경고" : "",
  });
}

const md = [];
md.push("# 검색 기준선 기록 (자동 생성)", "", `생성: ${new Date().toISOString()} · 청크 ${mean.docs.length}개 · 임베딩 ${mean.meta.model} (${mean.meta.dim}차원)`, "",
  "- 질문 15개는 공개 사이트 내용 기준(자료 밖 질문 1개 포함). 기대 청크는 사람이 정했다.",
  "- 순위 `-`는 해당 방식에서 후보에 없음(BM25는 양수 점수일 때만 후보). 이 표는 수치 기록이며 개선 여부는 README에서 해석한다.", "",
  "## A. BM25 조사 처리 전(off) / 후(on)", "",
  "| 질문 | 기대 | off 순위 | off 양수후보 수 | on 순위 | on 양수후보 수 |", "|---|---|---|---|---|---|");
for (const r of rows) md.push(`| ${r.q} | ${r.exp ?? "없음"} | ${r.offRank} | ${r.offPos} | ${r.onRank} | ${r.onPos} |`);
md.push("", "## B. 풀링 방식: mean(교안 참조 앱 방식) vs sentence_embedding(모델 카드 방식)", "",
  "| 질문 | 기대 | mean 순위 | mean top1 | sentence 순위 | sentence top1 |", "|---|---|---|---|---|---|");
for (const r of rows) md.push(`| ${r.q} | ${r.exp ?? "없음"} | ${r.vmRank} | ${r.vmTop} | ${r.vsRank} | ${r.vsTop} |`);
md.push("", "## C. 하이브리드(mean + BM25 on) 최종 후보에 기대 청크 포함 여부", "", "| 질문 | 기대 | 포함 | 약한 근거 경고(top1<0.55) |", "|---|---|---|---|");
for (const r of rows) md.push(`| ${r.q} | ${r.exp ?? "없음"} | ${r.inHybrid} | ${r.weak} |`);
mkdirSync("docs/experiments", { recursive: true });
writeFileSync("docs/experiments/retrieval-baseline.md", md.join("\n") + "\n");
console.log(md.join("\n"));

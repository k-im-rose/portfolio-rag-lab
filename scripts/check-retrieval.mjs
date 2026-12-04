// 질문 몇 개로 청크 ID와 점수를 출력한다. 사용: node scripts/check-retrieval.mjs "질문1" "질문2" [--hybrid] [--no-josa]
import { readFileSync } from "node:fs";
import { embed } from "../core/embedder.mjs";
import { hybridSearch, vectorSearch } from "../core/retrieve.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const questions = args.filter((a) => !a.startsWith("--"));
const { meta, docs } = JSON.parse(readFileSync("data/docs.json", "utf8"));
console.log(`docs: ${docs.length}개, ${meta.dim}차원, pooling=${meta.pooling}`);

for (const q of questions) {
  const qVec = await embed(q, "query", { pooling: meta.pooling });
  console.log(`\n질문: ${q}`);
  if (flags.has("--hybrid")) {
    const { results, weak, top1 } = hybridSearch(q, qVec, docs, { josa: !flags.has("--no-josa") });
    results.forEach((r, i) => console.log(`  ${String(i + 1).padStart(2)}. ${r.chunk.id} ${r.method.padEnd(6)} ${r.score.toFixed(4)}  ${r.chunk.section}`));
    console.log(`  top1 cosine ${top1.toFixed(4)}${weak ? "  → 근거 약함 경고" : ""}`);
  } else {
    vectorSearch(qVec, docs, 11).forEach((r, i) => console.log(`  ${String(i + 1).padStart(2)}. ${r.chunk.id} ${r.score.toFixed(4)}  ${r.chunk.section}`));
  }
}

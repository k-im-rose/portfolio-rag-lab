// data/chunks.json -> data/docs.json (청크 + 768차원 vector + 생성 설정 메타)
// 사용: node scripts/embed-docs.mjs [--pooling mean|sentence]
import { readFileSync, writeFileSync } from "node:fs";
import { embed, MODEL_ID, ONNX_FILE, PREFIX } from "../core/embedder.mjs";

const pi = process.argv.indexOf("--pooling");
const pooling = pi > -1 ? process.argv[pi + 1] : "mean";
const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8"));
const docs = [];
const t0 = performance.now();
for (const c of chunks) {
  const vector = await embed(c.text, "document", { pooling });
  const len = Math.sqrt(vector.reduce((s, x) => s + x * x, 0));
  if (vector.length !== 768 || !vector.every(Number.isFinite) || Math.abs(len - 1) > 1e-3)
    throw new Error(`${c.id}: 벡터 이상 (dim=${vector.length}, L2=${len})`);
  docs.push({ ...c, vector: vector.map((x) => Math.round(x * 1e6) / 1e6) });
}
const ms = Math.round(performance.now() - t0);
const out = {
  meta: { model: MODEL_ID, onnx: ONNX_FILE, dim: 768, pooling, prefix: PREFIX, chunks: docs.length, createdAt: new Date().toISOString(), embedMsTotal: ms },
  docs,
};
const path = pooling === "mean" ? "data/docs.json" : `data/docs.${pooling}.json`;
writeFileSync(path, JSON.stringify(out));
console.log(`${path}: ${docs.length}개, 768차원, L2≈1 확인, ${ms}ms (pooling=${pooling})`);

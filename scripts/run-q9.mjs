// 교안 필수 실험: 고정 질문 Q1~Q9(답이 있는 3 · 경계 3 · 자료 밖 3)를 같은 순서로 보내고, 설정 하나만 바꿔 전후를 비교한다.
// 사용: node scripts/run-q9.mjs --name q9-chunks --cfg 10:5,3:1 [--variant v2]
// 기록: 모델 원답변 + 교안 판정 배지 6필드(같은 모델 판정) + 코드 가드/게이트 적용 후 표시 답변. 직접 채점은 README에서 사람이 원문을 읽고 적는다.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { hybridSearch } from "../core/retrieve.mjs";
import { buildMessages, guardAnswer, answerabilityGate } from "../core/prompt.mjs";
import { formatContext } from "../core/retrieve.mjs";
import { PROMPT } from "../core/judge.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > -1 ? process.argv[i + 1] : d; };
const name = arg("name", "q9"), variant = arg("variant", "v2");
const cfgs = arg("cfg", "10:5,3:1").split(",").map((s) => { const [v, b] = s.split(":").map(Number); return { v, b, label: `${v}+${b}` }; });
const FIXED = ["Q04", "Q20", "Q27", "Q24", "Q26", "N02", "Q08", "Q31", "Q45"]; // 답이 있는 3 → 경계 3 → 자료 밖 3 (문구·순서 고정)
const kind = ["답 있음", "답 있음", "답 있음", "경계", "경계", "경계", "자료 밖", "자료 밖", "자료 밖"];
const all = Object.fromEntries(JSON.parse(readFileSync("private/eval-spec.json", "utf8")).map((s) => [s.id, s]));
const docs = JSON.parse(readFileSync("data/docs.json", "utf8")).docs;
const qv = JSON.parse(readFileSync("private/qvecs.json", "utf8"));
const chat = async (messages, json = false, temperature = 0.2) => (await (await fetch("http://localhost:11434/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(300000), body: JSON.stringify({ model: "qwen3.5:2b", stream: false, think: false, ...(json ? { format: "json" } : {}), options: { temperature, num_predict: 400 }, messages }) })).json()).message?.content ?? "";
await chat([{ role: "user", content: "안녕" }]);
const rows = [];
for (const c of cfgs) FIXED.forEach(async () => {});
for (const c of cfgs) for (const [i, id] of FIXED.entries()) {
  const s = all[id];
  const r = hybridSearch(s.q, qv[s.q], docs, { nVec: c.v, nBm25: c.b });
  const raw = (await chat(buildMessages([], s.q, r.results, r.weak, { variant }))).trim();
  const gate = answerabilityGate(s.q, r.results);
  const g = gate.blocked ? { text: gate.text, fallback: true, gated: true } : guardAnswer(raw, r.results, s.q);
  const judgeIn = `${PROMPT}\n\n[질문]\n${s.q}\n\n[근거자료]\n${formatContext(r.results)}\n\n[답변]\n${raw}`;
  let judge = null; try { judge = JSON.parse(await chat([{ role: "user", content: judgeIn }], true, 0)); } catch { judge = { error: "판정 JSON 실패" }; }
  rows.push({ n: `Q${i + 1}`, id, kind: kind[i], cfg: c.label, retrieved: r.results.map((h) => h.chunk.id), raw, judge, shown: g.text, gated: !!g.gated, fallback: !!g.fallback, reasons: g.reasons ?? [gate.topic] });
  console.log(`Q${i + 1} ${c.label} done`);
}
mkdirSync("private/eval-runs", { recursive: true });
writeFileSync(`private/eval-runs/${name}.json`, JSON.stringify({ variant, fixed: FIXED, rows }, null, 1));
console.log("saved");

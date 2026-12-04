// 통과율을 구분해 집계한다: (a) 모델 원답변 자동 통과 (b) 가드 후 엄격 통과 (c) 안전한 거절 포함 (d) 실제로 답한 질문 중 정확 비율, 거절 비율.
// 사용: node scripts/accuracy-split.mjs 3+1 exp3-main-v2-gate exp3-heldout-v2 exp3-heldout2-v2
import { readFileSync } from "node:fs";
import { scoreRow } from "../core/evalcheck.mjs";
import { guardAnswer, answerabilityGate, checkAnswer } from "../core/prompt.mjs";
const specs = ["eval-spec", "eval-heldout", "eval-heldout2", "eval-heldout3"].flatMap((f) => JSON.parse(readFileSync(`private/${f}.json`, "utf8")));
const spec = Object.fromEntries(specs.map((x) => [x.id, x]));
const ch = Object.fromEntries(JSON.parse(readFileSync("data/chunks.json", "utf8")).map((c) => [c.id, c]));
const [cfg, ...runs] = process.argv.slice(2);
const t = { n: 0, raw: 0, strict: 0, safe: 0, refused: 0, answered: 0, answeredOk: 0, answerableN: 0, answerableRefused: 0 };
for (const run of runs) for (const r of readFileSync(`private/eval-runs/${run}.jsonl`, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter((r) => r.cfg === cfg)) {
  const s = spec[r.id], h = r.retrieved.map((id) => ({ chunk: ch[id] }));
  const gate = answerabilityGate(s.q, h);
  const g = gate.blocked ? { text: gate.text } : guardAnswer(r.answer, h, s.q);
  const sc = scoreRow(s, g.text, h), raw = scoreRow(s, r.answer, h);
  const shownRefusal = checkAnswer(g.text, h, s.q).isRefusal;
  const answerable = !s.refuse && (s.chunks?.length ?? 0) > 0;
  t.n++; t.raw += raw.pass; t.strict += sc.pass; t.safe += sc.pass || sc.safeRefusal; t.refused += shownRefusal;
  if (!shownRefusal) { t.answered++; t.answeredOk += sc.pass; }
  if (answerable) { t.answerableN++; t.answerableRefused += shownRefusal; }
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(0) + "%" : "-");
console.log(JSON.stringify({ 문항: t.n, "원답변 자동 통과": `${t.raw} (${pct(t.raw, t.n)})`, "가드 후 엄격 통과": `${t.strict} (${pct(t.strict, t.n)})`, "안전한 거절 포함": `${t.safe} (${pct(t.safe, t.n)})`, "실제로 답한 질문": t.answered, "그중 정확": `${t.answeredOk} (${pct(t.answeredOk, t.answered)})`, "답할 수 있는 질문 중 거절": `${t.answerableRefused}/${t.answerableN} (${pct(t.answerableRefused, t.answerableN)})` }, null, 1));

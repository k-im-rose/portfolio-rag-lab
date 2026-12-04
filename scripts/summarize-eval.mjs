// 평가 결과 요약: node scripts/summarize-eval.mjs <run이름> [...]  → 설정별 표(마크다운)
import { readFileSync } from "node:fs";
import { scoreRow } from "../core/evalcheck.mjs";
import { guardAnswer, answerabilityGate } from "../core/prompt.mjs";
const spec = Object.fromEntries([...JSON.parse(readFileSync("private/eval-spec.json", "utf8")), ...JSON.parse(readFileSync("private/eval-heldout.json", "utf8")), ...JSON.parse(readFileSync("private/eval-heldout2.json", "utf8"))].map((x) => [x.id, x]));
const chunks = Object.fromEntries(JSON.parse(readFileSync("data/chunks.json", "utf8")).map((c) => [c.id, c]));
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
for (const name of process.argv.slice(2)) {
  const rows = readFileSync(`private/eval-runs/${name}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => { const sc = scoreRow(spec[r.id], r.answer, r.retrieved.map((id) => ({ chunk: chunks[id] }))); const hits = r.retrieved.map((id) => ({ chunk: chunks[id] })); const gate = answerabilityGate(spec[r.id].q, hits); const g = gate.blocked ? { text: gate.text, fallback: true, gated: true } : guardAnswer(r.answer, hits, spec[r.id].q); const gs = scoreRow(spec[r.id], g.text, hits); return { ...r, checks: sc.checks, auto_pass: sc.pass, guard: { fallback: g.fallback, pass: gs.pass, safe: gs.safeRefusal, mustNot: gs.checks.mustNot_hit.length > 0 } }; }); // 저장된 답변을 현재 점검 규칙으로 다시 채점
  const cfgs = [...new Set(rows.map((r) => r.cfg + "|" + r.variant))];
  console.log(`\n### ${name}\n\n| 설정(벡터+BM25) | 프롬프트 | 문항 | 자동통과 | 오거절 | 출처 누락 | 근거 없는 숫자 | 금지표현 | 검색 재현율 | 프롬프트 토큰 | 프롬프트 처리 ms | 총 시간 s | 가드 대체율 | 가드 후 통과(엄격) | +안전한 거절 | 가드 후 금지표현 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const k of cfgs) {
    const [cfg, variant] = k.split("|");
    const r = rows.filter((x) => x.cfg === cfg && x.variant === variant);
    const cite = r.filter((x) => x.checks.cited === false).length, citeN = r.filter((x) => x.checks.cited !== null).length;
    const rec = r.filter((x) => x.recall !== null);
    console.log(`| ${cfg} | ${variant} | ${r.length} | ${r.filter((x) => x.auto_pass).length} | ${r.filter((x) => x.checks.wrong_refusal).length} | ${cite}/${citeN} | ${r.filter((x) => x.checks.ungrounded_numbers.length && !/확인되지 않습니다/.test(x.answer)).length} | ${r.filter((x) => x.checks.mustNot_hit.length).length} | ${rec.length ? (avg(rec.map((x) => x.recall)) * 100).toFixed(0) + "%" : "-"} | ${avg(r.map((x) => x.prompt_tokens)).toFixed(0)} | ${avg(r.map((x) => x.prompt_ms)).toFixed(0)} | ${avg(r.map((x) => x.wall_s)).toFixed(1)} | ${r.filter((x) => x.guard.fallback).length}/${r.length} | ${r.filter((x) => x.guard.pass).length} | ${r.filter((x) => x.guard.safe).length} | ${r.filter((x) => x.guard.mustNot).length} |`);
  }
}

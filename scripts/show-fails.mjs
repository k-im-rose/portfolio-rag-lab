// 가드·게이트 적용 후에도 실패한 문항을 원답변·표시 답변과 함께 출력한다(사람이 원문과 대조하는 용도). 사용: node scripts/show-fails.mjs <run이름> <설정>
import { readFileSync } from "node:fs";
import { scoreRow } from "../core/evalcheck.mjs";
import { guardAnswer, answerabilityGate } from "../core/prompt.mjs";
const specs = ["eval-spec", "eval-heldout", "eval-heldout2", "eval-heldout3"].flatMap((f) => JSON.parse(readFileSync(`private/${f}.json`, "utf8")));
const spec = Object.fromEntries(specs.map((x) => [x.id, x]));
const ch = Object.fromEntries(JSON.parse(readFileSync("data/chunks.json", "utf8")).map((c) => [c.id, c]));
const [name, cfg] = process.argv.slice(2);
for (const r of readFileSync(`private/eval-runs/${name}.jsonl`, "utf8").split("\n").filter(Boolean).map(JSON.parse).filter((r) => r.cfg === cfg)) {
  const h = r.retrieved.map((id) => ({ chunk: ch[id] })); const gate = answerabilityGate(spec[r.id].q, h);
  const g = gate.blocked ? { text: gate.text, fallback: true, reasons: [gate.topic] } : guardAnswer(r.answer, h, spec[r.id].q);
  const sc = scoreRow(spec[r.id], g.text, h);
  if (!sc.pass) console.log(`${r.id} ${sc.safeRefusal ? "(안전한 거절)" : ""} gate=${!!gate.blocked} fb=${g.fallback} [${(g.reasons ?? []).join(";")}] must=${sc.checks.must_ok} mustNot=${sc.checks.mustNot_hit} cited=${sc.checks.cited}\n   Q: ${spec[r.id].q}\n   RAW: ${r.answer.replace(/\n/g, " ").slice(0, 200)}\n   SHOWN: ${g.text.replace(/\n/g, " ").slice(0, 110)}`);
}

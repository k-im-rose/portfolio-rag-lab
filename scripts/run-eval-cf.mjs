// 방문자용 모델 후보(Cloudflare Workers AI) 한국어 답변 품질 평가. 로컬 모델 평가(run-eval.mjs)와 같은 질문·같은 프롬프트·같은 채점을 쓴다.
// 안전장치: 기본은 '전송 예정 내용 확인(dry run)'이며 네트워크를 쓰지 않는다. 실제 전송은 --send 와 환경변수(CF_ACCOUNT_ID, CF_API_TOKEN)가 모두 있을 때만 한다.
// 전송 범위: 질문 문장 + 검색된 공개 청크 원문(data/chunks.json) + 시스템 프롬프트(core/prompt.mjs). 비공개 파일(private/*)의 기대 답·금지어·비공개 회귀 데이터는 보내지 않는다.
// 사용: node scripts/run-eval-cf.mjs --model @cf/zai-org/glm-4.7-flash --spec private/eval-heldout3.json --name cf-glm-h3 [--send] [--limit 5]
import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { hybridSearch } from "../core/retrieve.mjs";
import { buildMessages, searchQuery, guardAnswer, answerabilityGate } from "../core/prompt.mjs";
import { scoreRow } from "../core/evalcheck.mjs";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > -1 ? process.argv[i + 1] : d; };
const model = arg("model", "@cf/zai-org/glm-4.7-flash"), name = arg("name", "cf-run"), variant = arg("variant", "v2");
const send = process.argv.includes("--send"), limit = Number(arg("limit", "999"));
const [nVec, nBm25] = arg("cfg", "3:1").split(":").map(Number);
const spec = JSON.parse(readFileSync(arg("spec", "private/eval-heldout3.json"), "utf8")).slice(0, limit);
const docs = JSON.parse(readFileSync("data/docs.json", "utf8")).docs;
const ch = Object.fromEntries(docs.map((d) => [d.id, d]));
const qc = JSON.parse(readFileSync("private/qvecs.json", "utf8"));
const { embed } = await import("../core/embedder.mjs");
const ACCT = process.env.CF_ACCOUNT_ID, TOKEN = process.env.CF_API_TOKEN;
if (send && (!ACCT || !TOKEN)) { console.error("--send 에는 CF_ACCOUNT_ID, CF_API_TOKEN 환경변수가 필요합니다. 전송하지 않고 종료합니다."); process.exit(2); }
mkdirSync("private/eval-runs", { recursive: true });
const out = `private/eval-runs/${name}.jsonl`;
let chars = 0;
for (const s of spec) {
  const q = searchQuery([], s.q);
  const qv = qc[q] ?? (qc[q] = await embed(q, "query"));
  const r = hybridSearch(q, qv, docs, { nVec, nBm25 });
  const gate = answerabilityGate(s.q, r.results);
  const msgs = buildMessages([], s.q, r.results, r.weak, { variant });
  chars += msgs.reduce((n, m) => n + m.content.length, 0);
  if (!send) { console.log(`[dry] ${s.id} 게이트=${gate.blocked ? "차단(전송 안 함)" : "통과(전송)"} 메시지 ${msgs.length}개 ${msgs.reduce((n, m) => n + m.content.length, 0)}자 청크 ${r.results.map((h) => h.chunk.id).join(",")}`); continue; }
  if (gate.blocked) { appendFileSync(out, JSON.stringify({ id: s.id, model, gated: true, answer: gate.text, retrieved: r.results.map((h) => h.chunk.id) }) + "\n"); continue; }
  const t0 = Date.now();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCT}/ai/run/${model}`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ messages: msgs, max_tokens: 400, temperature: 0.2 }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
  const wall = (Date.now() - t0) / 1000;
  const raw = await res.text();
  let ans = "", usage = null;
  try { const j = JSON.parse(raw); const R = j.result ?? {}; ans = (R.response ?? R.choices?.[0]?.message?.content ?? "").trim(); usage = R.usage ?? null; if (!res.ok) ans = ""; } catch { /* 본문이 JSON이 아님 */ }
  const hits = r.results;
  const g = ans ? guardAnswer(ans, hits, s.q) : { text: "", fallback: true };
  const raw_sc = ans ? scoreRow(s, ans, hits) : { pass: false, safeRefusal: false, checks: {} };
  const gs = ans ? scoreRow(s, g.text, hits) : { pass: false, safeRefusal: false };
  appendFileSync(out, JSON.stringify({ id: s.id, model, status: res.status, wall_s: +wall.toFixed(1), usage, retrieved: hits.map((h) => h.chunk.id), answer: ans, raw_pass: raw_sc.pass, guard_text: g.text, guard_pass: gs.pass, guard_safe: gs.safeRefusal, checks: raw_sc.checks }) + "\n");
  console.log(`${s.id} http=${res.status} ${wall.toFixed(1)}s raw=${raw_sc.pass ? "PASS" : "FAIL"} guarded=${gs.pass ? "PASS" : gs.safeRefusal ? "SAFE" : "FAIL"}`);
}
console.log(send ? `저장: ${out}` : `전송 예정 총 ${chars.toLocaleString()}자 (dry run — 아무것도 전송하지 않았습니다)`);

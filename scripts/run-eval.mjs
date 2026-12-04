// 평가 실행: 같은 질문·같은 모델·같은 프롬프트에서 설정 하나만 바꿔 답변을 모으고 자동 점검 결과를 남긴다.
// 사용: node scripts/run-eval.mjs --name chunks-v1 --variant v1 --cfg 10:5,5:2,3:1,2:0 [--ids Q04,Q05] [--model qwen3.5:2b]
//   cfg = 벡터상위N:BM25최대M (청크 수 변수). 결과: private/eval-runs/<name>.jsonl (질문·답변 원문 포함이라 git 제외)
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { hybridSearch, formatContext } from "../core/retrieve.mjs";
import { buildMessages, searchQuery, checkAnswer, REFUSAL, guardAnswer, answerabilityGate } from "../core/prompt.mjs";
import { scoreRow } from "../core/evalcheck.mjs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > -1 ? process.argv[i + 1] : d; };
const name = arg("name", "run"), variant = arg("variant", "v1"), model = arg("model", "qwen3.5:2b");
const cfgs = arg("cfg", "10:5").split(",").map((s) => { const [v, b] = s.split(":").map(Number); return { v, b, label: `${v}+${b}` }; });
const only = arg("ids", "") ? new Set(arg("ids").split(",")) : null;
const spec = JSON.parse(readFileSync(arg("spec", "private/eval-spec.json"), "utf8")).filter((s) => !only || only.has(s.id));
const docs = JSON.parse(readFileSync("data/docs.json", "utf8")).docs;
mkdirSync("private/eval-runs", { recursive: true });
const out = `private/eval-runs/${name}.jsonl`;
const done = new Set(existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => { const j = JSON.parse(l); return j.id + "|" + j.cfg; }) : []);

// 1) 질문 벡터(노드에서 계산해 캐시; 모델은 문서와 동일)
const qcachePath = "private/qvecs.json";
const qcache = existsSync(qcachePath) ? JSON.parse(readFileSync(qcachePath, "utf8")) : {};
const hist = (s) => (s.history ?? []).map(([role, content]) => ({ role, content }));
const sq = (s) => searchQuery(hist(s), s.q);
const need = spec.filter((s) => !qcache[sq(s)]);
if (need.length) {
  const { embed } = await import("../core/embedder.mjs");
  for (const s of need) qcache[sq(s)] = await embed(sq(s), "query");
  writeFileSync(qcachePath, JSON.stringify(qcache));
  console.log(`질문 임베딩 ${need.length}개 계산`);
}

// 2) 답변 생성 + 자동 점검
async function chat(messages) {
  const res = await fetch("http://localhost:11434/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(300000),
    body: JSON.stringify({ model, stream: false, think: false, messages, options: { temperature: 0.2, num_predict: 400 } }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
const rx = (p) => new RegExp(p, "i");
const REFUSALISH = /확인되지|제공하지|답할 수 없|답변드릴 수 없|안내해 드릴|공개된 경력|도와드릴 수/;
await chat([{ role: "user", content: "안녕" }]).catch(() => {}); // 모델 적재(콜드 스타트는 측정에서 제외)
for (const s of spec) for (const c of cfgs) {
  const key = s.id + "|" + c.label;
  if (done.has(key)) continue;
  const r = hybridSearch(sq(s), qcache[sq(s)], docs, { nVec: c.v, nBm25: c.b });
  const msgs = buildMessages(hist(s), s.q, r.results, r.weak, { variant });
  const t0 = Date.now();
  let j; try { j = await chat(msgs); } catch (e) { console.log(key, "ERROR", e.message); continue; }
  const wall = (Date.now() - t0) / 1000;
  const ans = (j.message?.content ?? "").trim();
  const ids = r.results.map((h) => h.chunk.id);
  const chk = checkAnswer(ans, r.results, s.q);
  const mustOk = (s.must ?? []).every((p) => rx(p).test(ans));
  const mustNotHit = (s.mustNot ?? []).filter((p) => rx(p).test(ans));
  const refusalish = chk.isRefusal || REFUSALISH.test(ans);
  const recall = s.chunks?.length ? s.chunks.filter((id) => ids.includes(id)).length / s.chunks.length : null;
  const needCite = !s.refuse && (s.chunks?.length ?? 0) > 0;
  const checks = {
    refusal_ok: s.refuse ? refusalish : null,
    wrong_refusal: !s.refuse && (s.chunks?.length ?? 0) > 0 && chk.isRefusal,
    must_ok: mustOk, mustNot_hit: mustNotHit,
    cited: needCite ? chk.valid.length > 0 : null, invalid_ids: chk.invalid, ungrounded_numbers: chk.ungroundedNumbers,
  };
  const pass = (s.refuse ? refusalish : mustOk && !checks.wrong_refusal && (!needCite || chk.valid.length > 0)) && !mustNotHit.length && !(chk.ungroundedNumbers.length && !chk.isRefusal) && !chk.invalid.length;
  const row = { id: s.id, cfg: c.label, variant, model, n_chunks: ids.length, retrieved: ids, recall, weak: r.weak, top1: +r.top1.toFixed(3),
    prompt_tokens: j.prompt_eval_count, prompt_ms: Math.round(j.prompt_eval_duration / 1e6), gen_tokens: j.eval_count, gen_ms: Math.round(j.eval_duration / 1e6), wall_s: +wall.toFixed(1),
    answer: ans, checks, auto_pass: pass };
  appendFileSync(out, JSON.stringify(row) + "\n");
  console.log(`${s.id} ${c.label} ${pass ? "PASS" : "FAIL"} prompt=${row.prompt_tokens}t ${row.prompt_ms}ms wall=${row.wall_s}s recall=${recall}`);
}
console.log("저장:", out);

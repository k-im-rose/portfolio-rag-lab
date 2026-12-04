// 방문자용 중계 Worker (MVP). 클라이언트(브라우저)는 '질문 + 대화 내역 + 근거 청크 ID'만 보낼 수 있다.
// 서버가 직접 하는 일: 입력 검증 → 승인된 자료(corpus.json)에서 청크 원문 조회 → 사전 게이트 → 한도 확인(원자적) → 고정 시스템 프롬프트로 모델 호출 → 답변 검증 가드 → 최종 답변만 반환.
// 클라이언트가 못 하는 일: 시스템 프롬프트·답변 정책 변경, 임의 텍스트를 근거로 주입(ID가 corpus에 없으면 거부), 모델 원문 답변 받기.
// 저장·로그: 질문·답변을 저장하지 않고 console 출력도 없다. IP는 날짜와 함께 해시한 앞 8바이트만 카운터 키로 쓴다.
import corpus from "../corpus.json" with { type: "json" };
import { buildMessages, answerabilityGate, guardAnswer } from "../../core/prompt.mjs";

const BY_ID = new Map(corpus.map((c) => [c.id, c]));
const MAX_Q = 300, MAX_HIST = 8, MAX_HIST_CHARS = 600, MAX_IDS = 7;
const MSG = {
  daily_limit: "오늘 준비한 답변 횟수를 모두 사용했어요. 내일 다시 질문해 주세요. 그동안은 포트폴리오 본문(https://k-im-rose.github.io)에서 직접 확인하실 수 있어요.",
  ip_limit: "짧은 시간에 질문이 많았어요. 내일 다시 이용해 주세요.",
  busy: "지금은 답변을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.",
  bad_request: "질문을 처리하지 못했어요. 내용을 확인하고 다시 시도해 주세요.",
};
const reply = (o, status, origin) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": origin, Vary: "Origin" } });
const fail = (code, status, origin) => reply({ error: code, message: MSG[code] ?? MSG.busy }, status, origin);

// 하루 단위 Durable Object. 한 객체는 요청을 한 번에 하나씩 처리하고, 확인과 증가를 await 없이 한 번에 하므로 동시 요청에서도 한도를 넘지 않는다.
export class Counter {
  constructor(state) { this.sql = state.storage.sql; this.sql.exec("CREATE TABLE IF NOT EXISTS c (k TEXT PRIMARY KEY, n INTEGER)"); }
  async fetch(req) {
    const { ipKey, ipLimit, dayLimit } = await req.json();
    const get = (k) => (this.sql.exec("SELECT n FROM c WHERE k=?", k).toArray()[0]?.n ?? 0);
    if (get(ipKey) >= ipLimit) return Response.json({ ok: false, reason: "ip_limit" });
    if (get("day") >= dayLimit) return Response.json({ ok: false, reason: "daily_limit" });
    for (const k of [ipKey, "day"]) this.sql.exec("INSERT INTO c(k,n) VALUES(?,1) ON CONFLICT(k) DO UPDATE SET n=n+1", k);
    return Response.json({ ok: true });
  }
}

function parse(body) {
  if (!body || typeof body.question !== "string") return null;
  const question = body.question.trim();
  if (!question || [...question].length > MAX_Q) return null;
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || new Set(ids).size !== ids.length || !ids.every((i) => BY_ID.has(i))) return null;
  const rawH = Array.isArray(body.history) ? body.history.slice(-MAX_HIST) : [];
  // 대화 내역은 user/assistant 텍스트만 받는다. system 등 다른 역할은 버린다.
  const history = rawH.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HIST_CHARS) }));
  return { question, ids, history, weak: body.weak === true };
}

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN;
    if (req.method === "OPTIONS") return new Response(null, { headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
    if (req.method !== "POST" || req.headers.get("Origin") !== origin) return reply({ error: "forbidden" }, 403, origin); // 브라우저 요청 걸러내기(보안 경계 아님)
    if (Number(req.headers.get("Content-Length") ?? 0) > 20000) return fail("bad_request", 413, origin);
    let body; try { body = await req.json(); } catch { return fail("bad_request", 400, origin); }
    const p = parse(body); if (!p) return fail("bad_request", 400, origin);
    const hits = p.ids.map((id) => ({ chunk: BY_ID.get(id), method: p.weak ? "vector" : "client", score: p.weak ? 0 : 1 }));

    // 사전 게이트: 비공개 주제는 모델을 부르지 않고(한도도 쓰지 않고) 바로 안내한다.
    const gate = answerabilityGate(p.question, hits);
    if (gate.blocked) return reply({ text: gate.text, sources: [], gated: true }, 200, origin);

    const day = new Date().toISOString().slice(0, 10);
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    const ipKey = "ip:" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(day + ip)))].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
    const stub = env.COUNTER.get(env.COUNTER.idFromName(day));
    const c = await (await stub.fetch("https://c/", { method: "POST", body: JSON.stringify({ ipKey, ipLimit: Number(env.IP_LIMIT), dayLimit: Number(env.DAILY_LIMIT) }) })).json();
    if (!c.ok) return fail(c.reason, 429, origin);

    try {
      // 고정 시스템 프롬프트(core/prompt.mjs v2). 클라이언트 입력은 history(user/assistant)·question·근거 ID뿐이다.
      const msgs = buildMessages(p.history, p.question, hits, p.weak);
      const r = await env.AI.run(env.MODEL, { messages: msgs, max_tokens: Number(env.MAX_OUTPUT_TOKENS), temperature: 0.2 });
      const ans = (r.response ?? r.choices?.[0]?.message?.content ?? "").trim();
      if (!ans) return fail("busy", 502, origin);
      const g = guardAnswer(ans, hits, p.question); // 모델 원문은 내보내지 않는다. 검증을 통과한 문장만 반환.
      const sources = g.sourceIds.map((id) => { const ch = BY_ID.get(id); return { id, label: ch.section, url: ch.url }; });
      return reply({ text: g.text, sources, fallback: g.fallback }, 200, origin);
    } catch { return fail("busy", 502, origin); }
  },
};

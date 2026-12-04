// 통합 시험용 로컬 서버(127.0.0.1 전용). 실제 worker/src/index.js 코드를 그대로 쓰되 모델(AI)과 저장소(Durable Object)만 가짜로 바꾼다.
//  - 가짜 모델: 근거 첫 청크의 첫 문장 + [ID]를 돌려준다(실제 모델 답변이 아님). 질문에 "오류시험"이 있으면 모델 오류를 낸다.
//  - 정적 파일은 widget/, core/, data/docs.json만 제공한다(private/ 등은 제공하지 않음). Cloudflare·외부 네트워크 호출 없음.
// 사용: node worker/test/fake-worker-server.mjs [--daily 3] [--ip 10] [--port 8767]
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import worker, { Counter } from "../src/index.js";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > -1 ? process.argv[i + 1] : d; };
const PORT = Number(arg("port", "8767")), ROOT = resolve(new URL("../..", import.meta.url).pathname);
const makeObj = () => { const t = new Map(); return new Counter({ storage: { sql: { exec(q, ...a) { if (q.startsWith("SELECT")) return { toArray: () => (t.has(a[0]) ? [{ n: t.get(a[0]) }] : []) }; if (q.startsWith("INSERT")) t.set(a[0], (t.get(a[0]) ?? 0) + 1); return { toArray: () => [] }; } } } }); };
const objs = {};
export const env = {
  ALLOWED_ORIGIN: `http://127.0.0.1:${PORT}`, MODEL: "fake", DAILY_LIMIT: arg("daily", "80"), IP_LIMIT: arg("ip", "10"), MAX_OUTPUT_TOKENS: "400",
  COUNTER: { idFromName: (n) => n, get: (id) => { const o = (objs[id] ??= makeObj()); return { fetch: (u, init) => o.fetch(new Request(u, init)) }; } },
  AI: { async run(_m, { messages }) {
    const last = messages.at(-1).content;
    if (last.includes("오류시험")) throw new Error("fake model error");
    const m = last.match(/\[(PF-\d{3}) \|[^\]]*\] ([^\n]+)/); // 근거 첫 청크
    const first = m[2].split(/(?<=[.다])\s/)[0];
    return { response: `${first} [${m[1]}]` };
  } },
};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json" };
const ALLOW = [/^\/widget\/[\w.-]+$/, /^\/core\/[\w.-]+\.mjs$/, /^\/data\/docs\.json$/];
export function start() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/api/chat") {
      const body = await new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });
      const out = await worker.fetch(new Request("https://w/", { method: req.method, headers: { Origin: req.headers.origin ?? env.ALLOWED_ORIGIN, "CF-Connecting-IP": "127.0.0.1", "Content-Type": "application/json" }, body: req.method === "POST" ? body : undefined }), env);
      res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(await out.text()); return;
    }
    const f = resolve(ROOT + url.pathname);
    if (!ALLOW.some((a) => a.test(url.pathname)) || !f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[extname(f)] ?? "application/octet-stream" }); res.end(readFileSync(f));
  }).listen(PORT, "127.0.0.1", () => console.log(`통합 시험 서버 http://127.0.0.1:${PORT}/widget/integration.html (한도: 하루 ${env.DAILY_LIMIT}, IP ${env.IP_LIMIT}) — 가짜 모델`));
}
if (process.argv[1] === new URL(import.meta.url).pathname) start();

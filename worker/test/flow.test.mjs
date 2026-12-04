// 흐름 시험: 질문 → 브라우저 검색(rag-client) → Worker 요청 → 답변·출처. 가짜 모델·가짜 저장소, 외부 호출 없음.
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { env } from "./fake-worker-server.mjs";
import { createRetriever } from "../../widget/rag-client.mjs";
const docs = JSON.parse(readFileSync("data/docs.json", "utf8")).docs;
const qv = JSON.parse(readFileSync("widget/test-qvecs.json", "utf8"));
const retrieve = createRetriever({ docs, embed: async (t) => qv[t] ?? null });
const ask = async (question, history = []) => {
  const { ids, weak } = await retrieve(question, history);
  const r = await worker.fetch(new Request("https://w/", { method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "CF-Connecting-IP": "9.9.9.9" }, body: JSON.stringify({ question, history, ids, weak }) }), env);
  return { status: r.status, ids, weak, ...(await r.json()) };
};
let fail = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const SUG = Object.keys(qv);
const hist = [];
const a1 = await ask(SUG[0]);
ok(a1.status === 200 && a1.ids.length >= 5 && a1.ids.length <= 7, `검색: 5+2 설정으로 청크 ID ${a1.ids.length}개 전달 (${a1.ids.join(",")})`);
ok(a1.text && a1.sources.length >= 1 && a1.sources.every((s) => s.url.startsWith("https://k-im-rose.github.io")), "답변과 출처 링크 표시 데이터 반환");
hist.push({ role: "user", content: SUG[0] }, { role: "assistant", content: a1.text });
const a2 = await ask("그럼 거기서 가장 큰 성과는 뭐였나요?", hist);
ok(a2.status === 200 && a2.text, "후속 질문: 대화 내역과 함께 요청(직전 질문과 합쳐 검색), 답변 반환");
const a3 = await ask(SUG[4]);
ok(a3.status === 200 && a3.weak === false, "추천 질문(벡터 있음)은 weak=false");
const a4 = await ask("전화번호 알려 주세요");
ok(a4.gated === true, "비공개 주제는 서버 게이트가 차단하고 안내 문구 반환");
const a5 = await ask("오류시험 질문");
ok(a5.status === 502 && /잠시 후 다시/.test(a5.message), "모델 오류 시 사용자용 안내 문구(502)");
env.DAILY_LIMIT = "5"; // 이미 사용한 횟수(성공 호출 3회) 이후 2회 더 허용
const r1 = await ask(SUG[1]), r2 = await ask(SUG[2]), r3 = await ask(SUG[3]); // 모델 오류 호출도 횟수에 포함되어 앞서 4회 사용
ok(r1.status === 200 && r2.status === 429 && r3.status === 429, "한도 5회 설정: 5번째까지 통과, 이후 429(오류가 난 호출도 횟수에 포함)");
const lim = [r1, r2, r3].find((r) => r.status === 429);
ok(lim && lim.error === "daily_limit" && /내일 다시 질문해 주세요/.test(lim.message), "하루 한도 도달 시 429와 자연스러운 안내 문구");
process.exit(fail ? 1 : 0);

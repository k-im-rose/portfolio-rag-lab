// 청크 검증: (1) 형식 요건 (2) 공개 URL이 로그인 없이 열리는지 (3) provenance 토큰이 원문에 있는지.
// 사용: node scripts/verify-sources.mjs [--write]   (--write: 통과한 청크의 checked_at 기록)
import { readFileSync, writeFileSync } from "node:fs";

const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8"));
const prov = JSON.parse(readFileSync("data/provenance.json", "utf8"));
const write = process.argv.includes("--write");
let failed = 0;
const fail = (id, msg) => { failed++; console.log(`  FAIL ${id}: ${msg}`); };

// (1) 형식
const ids = new Set();
for (const c of chunks) {
  for (const k of ["id", "text", "url", "section"]) if (!c[k]) fail(c.id, `필드 누락: ${k}`);
  if (ids.has(c.id)) fail(c.id, "중복 ID");
  ids.add(c.id);
  if ([...c.text].length < 120) fail(c.id, `120자 미만 (${[...c.text].length})`);
  if (!prov[c.id]) fail(c.id, "provenance 항목 없음");
}
console.log(`청크 ${chunks.length}개 (권장 11~15), 고유 ID ${ids.size}개`);

// (2)(3) 원문 확인
const pageCache = new Map();
// --local <사이트 저장소 경로>: 아직 배포 전인 수정 사항을 로컬 원문(_includes/cv-body.html)으로 대조한다.
// 메인 페이지(/)만 로컬 원문으로 바꾸고, AI 작업실 글은 계속 공개 URL로 확인한다. 배포 후에는 --local 없이 다시 실행한다.
const localIdx = process.argv.indexOf("--local");
const localDir = localIdx > -1 ? process.argv[localIdx + 1] : null;
async function pageText(url) {
  const base = url.split("#")[0];
  if (!pageCache.has(base)) {
    let html, status = 200;
    if (localDir && base === "https://k-im-rose.github.io/chatbot-reference/") {
      html = readFileSync(`${localDir}/chatbot-reference.html`, "utf8").replace(/\{[%{][\s\S]*?[%}]\}/g, " ").replace(/^---[\s\S]*?---/, " ");
    } else if (localDir && base === "https://k-im-rose.github.io/") {
      html = readFileSync(`${localDir}/_includes/cv-body.html`, "utf8").replace(/\{[%{][\s\S]*?[%}]\}/g, " ");
    } else {
      const res = await fetch(base, { redirect: "follow" });
      if (!res.ok) return { status: res.status, text: "" };
      status = res.status;
      html = await res.text();
    }
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
      .replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ");
    pageCache.set(base, { status, text });
  }
  return pageCache.get(base);
}
const norm = (s) => s.replace(/\s+/g, " ");

for (const c of chunks) {
  const { status, text } = await pageText(c.url);
  if (status !== 200) { fail(c.id, `URL 응답 ${status}: ${c.url}`); continue; }
  if (c.url.includes("/chatbot-reference/") && !norm(text).includes(norm(c.text).replace(/&/g, "&")))
    { fail(c.id, "청크 본문이 참고 자료 페이지 문장과 그대로 일치하지 않음"); continue; }
  const missing = (prov[c.id]?.tokens ?? []).filter((t) => !norm(text).includes(norm(t)));
  if (missing.length) fail(c.id, `원문에서 못 찾은 토큰: ${missing.join(" | ")}`);
  else {
    console.log(`  ok   ${c.id} ${c.url}`);
    if (write) prov[c.id].checked_at = new Date().toISOString().slice(0, 10);
  }
}
if (write) writeFileSync("data/provenance.json", JSON.stringify(prov, null, 2) + "\n");
console.log(failed ? `\n실패 ${failed}건` : "\n모두 통과");
process.exit(failed ? 1 : 0);

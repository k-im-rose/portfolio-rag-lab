// Worker가 서버에서 근거 원문을 직접 찾도록, 현재 데이터 세트(data/chunks.json)에서 id·section·url·text만 worker/corpus.json으로 복사한다.
// 교안용 세트(lecture)와 전체 세트(full) 중 지금 data/ 에 있는 것이 들어간다. 릴리스 B 배포 때는 use-dataset full 후 다시 실행한다.
import { readFileSync, writeFileSync } from "node:fs";
const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8"));
const out = chunks.map(({ id, section, url, text }) => ({ id, section, url, text }));
writeFileSync("worker/corpus.json", JSON.stringify(out, null, 1));
console.log(`worker/corpus.json: ${out.length}개 (${out[0].id}~${out.at(-1).id})`);

// 홈페이지 원문·이력서 PDF 텍스트·청크가 같은 공개 기준을 지키는지 점검한다.
// 사용: node scripts/check-consistency.mjs <사이트저장소> [PDF에서 뽑은 텍스트 파일]
import { readFileSync, existsSync } from "node:fs";
const site = process.argv[2], pdfTxt = process.argv[3];
const targets = { "홈(cv-body)": readFileSync(`${site}/_includes/cv-body.html`, "utf8"), "공개 시안(/draft/book/)": readFileSync(`${site}/draft-book.html`, "utf8"), "청크": readFileSync("data/chunks.json", "utf8") };
if (pdfTxt && existsSync(pdfTxt)) targets["이력서 PDF"] = readFileSync(pdfTxt, "utf8");
// 금지 표현은 비공개 목록(private/banned-terms.json, 정규식 문자열 배열)에서 읽는다. 공개 코드에는 구체 값을 두지 않는다.
const banned = JSON.parse(readFileSync("private/banned-terms.json", "utf8")).map((p) => new RegExp(p));
const required = ["약 238%", "약 67%", "110%"];
let bad = 0;
for (const [name, text] of Object.entries(targets)) {
  for (const re of banned) if (re.test(text)) { bad++; console.log(`FAIL ${name}: 금지 표현 ${re}`); }
  if (name !== "공개 시안(/draft/book/)") for (const t of required) if (!text.includes(t) && !(name === "청크" && false)) { if (t === "약 238%" && name.startsWith("홈") === false && name !== "청크" && name !== "이력서 PDF") continue; if (!text.includes(t)) { bad++; console.log(`FAIL ${name}: '${t}' 없음`); } }
}
console.log(bad ? `불일치 ${bad}건` : `일치: ${Object.keys(targets).join(", ")}`);
process.exit(bad ? 1 : 0);

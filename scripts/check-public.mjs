// 공개 저장소 안전 점검: 커밋 대상 파일에 개인정보나 비공개 자료가 섞였는지 검사한다.
// 사용: node scripts/check-public.mjs        (git이 추적하거나 추적 후보인 모든 파일 검사)
// 추가 금지어는 private/denylist.txt(한 줄에 하나, gitignore 대상)에 둔다.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" })
  .split("\n").filter(Boolean).filter((f) => existsSync(f));

const patterns = [
  ["이메일 주소", /[\w.+-]+@[\w-]+\.[\w.-]+/],
  ["전화번호", /\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/],
  ["API 키/토큰 형태", /(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|cf[a-z]*_[A-Za-z0-9]{20,})/],
  ["비공개 자료 파일명", /(Career_Knowledge|Test_Dataset|Claude_Code_Handoff|대화원문|사실정리표|ALL_34)/],
  ["연봉·주소 언급", /(연봉|집 주소|주민등록)/],
];
if (existsSync("private/denylist.txt")) {
  for (const w of readFileSync("private/denylist.txt", "utf8").split("\n").map((s) => s.trim()).filter(Boolean))
    patterns.push([`금지어 '${w}'`, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]);
}

let hits = 0;
for (const f of files) {
  if (f.endsWith("package-lock.json") || /\.(png|jpg|ico|woff2?)$/.test(f)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const [name, re] of patterns) if (re.test(line)) {
      // check-public.mjs 자신의 패턴 정의는 제외
      if (f === "scripts/check-public.mjs") continue;
      hits++; console.log(`${f}:${i + 1}  [${name}]  ${line.trim().slice(0, 100)}`);
    }
  });
}
// private/ 가 추적되고 있지 않은지
const tracked = execSync("git ls-files private", { encoding: "utf8" }).trim();
if (tracked) { hits++; console.log("private/ 파일이 추적되고 있음:\n" + tracked); }
console.log(`검사 파일 ${files.length}개, 의심 ${hits}건`);
process.exit(hits ? 1 : 0);

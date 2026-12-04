// 데이터 세트를 전환한다: data/ 와 app/public/docs.json 을 선택한 세트로 덮어쓴다.
//   lecture = PF-001~015 (공개 사이트 원문만, 교안용 앱·공개 저장소 기본)
//   full    = lecture + 보충 경력 참고 자료(PF-016~027, 릴리스 B 배포 전까지 비공개 보관: private/datasets/full)
// 사용: node scripts/use-dataset.mjs lecture|full
import { copyFileSync, existsSync } from "node:fs";
const set = process.argv[2];
if (!["lecture", "full"].includes(set)) { console.error("사용: node scripts/use-dataset.mjs lecture|full"); process.exit(1); }
const dir = `private/datasets/${set}`;
if (!existsSync(dir)) { console.error(`${dir} 없음. 이 세트는 이 저장소에 포함되어 있지 않습니다.`); process.exit(1); }
for (const f of ["chunks", "provenance", "docs", "docs.sentence"]) copyFileSync(`${dir}/${f}.json`, `data/${f}.json`);
copyFileSync(`${dir}/docs.json`, "app/public/docs.json");
console.log(`데이터 세트 '${set}' 적용 완료`);

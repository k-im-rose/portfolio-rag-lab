// 청크·평가 문서에 회사 내부 실적/매출/가격/예산/내부 KPI 목표치가 들어갔는지 점검한다. (비공개 정보는 프롬프트가 아니라 검색 데이터에서 제외하는 것이 원칙)
// 사용: node scripts/check-chunks-business.mjs
import { readFileSync } from "node:fs";
const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8"));
const rules = [
  ["매출·영업이익", /매출|영업\s*이익|순이익|수익금/],
  ["금액(원/만원/억)", /\d[\d,.]*\s*(원|만\s?원|억|천만)/],
  ["가격 수치", /(가격|수강료|판매가|단가)[^.]{0,12}\d/],
  ["예산·비용 금액", /(예산|운영 비용)[^.]{0,12}\d[\d,]*\s*(원|만)/],
  ["내부 목표치(목표 N명/건)", /목표\s*\d+\s*(명|건|%)|\d+\s*(명|건)\s*목표/],
  ["목표 대비 실적 수치 쌍", /목표[^.]{0,10}\d+명\s*대비\s*\d+명/],
];
let hits = 0;
for (const c of chunks) for (const [name, re] of rules) { const m = c.text.match(re); if (m) { hits++; console.log(`${c.id} [${name}] "${m[0]}"`); } }
console.log(hits ? `\n의심 ${hits}건: 사람이 확인하세요` : "내부 실적/매출/가격/목표치 패턴 0건");
process.exit(hits ? 1 : 0);

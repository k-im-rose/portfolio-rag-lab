import { chatOnce } from "./ollama";

// 교안 판정 프롬프트(여섯 필드). 답변과 같은 qwen3.5:2b가 판정하므로 독립 평가가 아니다.
export type Judge = { grounded: boolean; noHalluc: boolean; cited: boolean; refusal: boolean; score: number; comment: string };
export type JudgeResult = { ok: true; judge: Judge; input: string; raw: string } | { ok: false; error: string; input: string; raw?: string };

import { PROMPT } from "../../../core/judge.mjs";

export async function judgeAnswer(question: string, context: string, answer: string): Promise<JudgeResult> {
  const input = `${PROMPT}\n\n[질문]\n${question}\n\n[근거자료]\n${context}\n\n[답변]\n${answer}`;
  let raw = "";
  try {
    raw = await chatOnce([{ role: "user", content: input }], true);
    const j = JSON.parse(raw);
    const okTypes = ["grounded", "noHalluc", "cited", "refusal"].every((k) => typeof j[k] === "boolean") && Number.isInteger(j.score) && typeof j.comment === "string";
    if (!okTypes) return { ok: false, error: "판정 JSON의 필드 형식이 맞지 않습니다.", input, raw };
    return { ok: true, judge: j as Judge, input, raw };
  } catch (e) {
    return { ok: false, error: `판정 실패: ${(e as Error).message}`, input, raw };
  }
}

export function grade(score: number): string {
  return score >= 90 ? "우수" : score >= 70 ? "양호" : score >= 50 ? "보통" : "미흡";
}

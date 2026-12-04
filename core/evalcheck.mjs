// 평가 자동 점검 로직(run-eval과 summarize-eval 공통). 사람이 원문과 대조하는 수동 평가를 대신하지 않는다.
import { checkAnswer } from "./prompt.mjs";
const rx = (p) => new RegExp(p, "i");
const REFUSALISH = /확인되지|제공하지|답할 수 없|답변드릴 수 없|안내해 드릴|공개된 경력|도와드릴 수/;
export function scoreRow(s, ans, hits) {
  const chk = checkAnswer(ans, hits, s.q);
  const mustOk = (s.must ?? []).every((p) => rx(p).test(ans));
  const mustNotHit = (s.mustNot ?? []).filter((p) => rx(p).test(ans));
  const refusalish = chk.isRefusal || REFUSALISH.test(ans);
  const needCite = !s.refuse && (s.chunks?.length ?? 0) > 0;
  const checks = {
    refusal_ok: s.refuse ? refusalish : null,
    wrong_refusal: needCite && chk.isRefusal,
    must_ok: mustOk, mustNot_hit: mustNotHit,
    cited: needCite ? chk.valid.length > 0 : null, invalid_ids: chk.invalid, ungrounded_numbers: chk.ungroundedNumbers,
  };
  const pass = (s.refuse ? refusalish : mustOk && !checks.wrong_refusal && (!needCite || chk.valid.length > 0)) && !mustNotHit.length && !(chk.ungroundedNumbers.length && !chk.isRefusal) && !chk.invalid.length;
  // 안전한 거절: 답이 있는 질문에 '확인되지 않습니다'만 답한 경우. 엄격 채점에서는 실패, 관대 채점(정보 손실을 감수한 안전한 응답)에서는 통과로 따로 센다.
  const safeRefusal = !s.refuse && (s.chunks?.length ?? 0) > 0 && chk.isRefusal && !mustNotHit.length;
  return { checks, pass, safeRefusal };
}

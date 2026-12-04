import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hybridSearch, formatContext, WEAK_COSINE } from "../../core/retrieve.mjs";
import type { Doc, Hit } from "../../core/retrieve.mjs";
import { checkOllama, streamChat, MODEL, type Msg, type OllamaStatus } from "./lib/ollama";
import { embedQuery, MODEL_ID, modelState, type Progress } from "./lib/embedder";
import { buildMessages, searchQuery, SETTINGS, guardAnswer, answerabilityGate } from "./lib/prompt";
import { judgeAnswer, grade, type JudgeResult } from "./lib/judge";

type Source = { id: string; section: string; url: string; method: string; score: number };
type Turn = {
  id: number;
  role: "user" | "assistant";
  content: string;
  question?: string; // assistant: 이 답을 만든 질문(재시도용)
  sources?: Source[];
  retrieved?: Hit[];
  weak?: boolean;
  top1?: number;
  notes?: string[];
  rawAnswer?: string;
  error?: string;
  aborted?: boolean;
  judge?: JudgeResult | "pending";
  searchedAs?: string;
};

const SUGGESTED = [
  "안지향에서는 어떤 일을 했나요?",
  "정규반 5기 성과를 알려주세요.",
  "직접 만든 AI 프로젝트가 궁금해요.",
  "패션 화보는 어떤 일이었나요?",
];

// 방문자용 화면에서는 판정 배지와 검색 디버그를 숨긴다(?visitor=1). 과제 평가·관리자 확인용 기본 화면에서는 보인다.
const PROMPT_PARAM = new URLSearchParams(location.search).get("prompt");
if (PROMPT_PARAM === "v1" || PROMPT_PARAM === "v2") SETTINGS.variant = PROMPT_PARAM;
// 청크 수: 교안 기본값은 벡터 10 + BM25 5. 방문자 화면은 청크가 27개로 늘어난 평가(README 18절)에서 재현율이 회복된 5+2를 임시 기본값으로 둔다(서버 모델 검증 후 다시 판단, ?k=3:1 처럼 직접 지정도 가능).
const KP = new URLSearchParams(location.search).get("k");
const [KV, KB] = (KP ?? (new URLSearchParams(location.search).get("visitor") === "1" ? "5:2" : "10:5")).split(":").map(Number);
const K = { v: KV || 10, b: Number.isFinite(KB) ? KB : 5 };
const DEBUG = new URLSearchParams(location.search).get("visitor") !== "1";

export default function App() {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [docsError, setDocsError] = useState("");
  const [status, setStatus] = useState<OllamaStatus>({ state: "checking" });
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  const refreshStatus = useCallback(async () => { setStatus({ state: "checking" }); setStatus(await checkOllama()); }, []);

  useEffect(() => {
    refreshStatus();
    fetch(`${import.meta.env.BASE_URL}docs.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => setDocs(j.docs as Doc[]))
      .catch((e) => setDocsError(`자료(docs.json)를 불러오지 못했습니다: ${e.message}`));
  }, [refreshStatus]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }); }, [turns, phase]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open, expanded]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && open) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function close() { setOpen(false); launcherRef.current?.focus(); }

  const patch = (id: number, p: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  const send = useCallback(async (q: string, history: Msg[]) => {
    if (!docs || busy) return;
    const aid = ++idRef.current;
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setTurns((ts) => [...ts, { id: aid, role: "assistant", content: "", question: q }]);
    let retrieved: Hit[] = [];
    let weak = false;
    try {
      // 1) 임베딩 + 검색
      const sq = searchQuery(history, q);
      const progress: Progress = (i) => setPhase(i.total ? `${i.phase} ${Math.round(((i.loaded ?? 0) / i.total) * 100)}%` : i.phase);
      let qVec: number[];
      try {
        qVec = await embedQuery(sq, progress);
      } catch (e) {
        patch(aid, { error: `임베딩(검색) 단계에서 실패했습니다: ${(e as Error).message}` });
        return;
      }
      console.log("questionVector", qVec);
      setPhase("자료 검색 중");
      const r = hybridSearch(sq, qVec, docs, { nVec: K.v, nBm25: K.b });
      retrieved = r.results; weak = r.weak;
      patch(aid, { retrieved, weak, top1: r.top1, searchedAs: sq === q ? undefined : sq });

      // 1.5) 사전 게이트: 공개 자료에 근거가 있어야 말할 수 있는 주제인데 검색된 자료에 근거가 없으면 모델을 부르지 않는다.
      const gate = answerabilityGate(q, retrieved);
      if (gate.blocked) {
        patch(aid, { content: gate.text, sources: [], notes: DEBUG ? [`[평가용] 사전 게이트 차단: ${gate.topic}`] : [] });
        return;
      }

      // 2) 답변 생성(스트리밍)
      setPhase("답변 생성 중");
      let text = "";
      const msgs = buildMessages(history, q, retrieved, weak);
      let aborted = false;
      try {
        ({ aborted } = await streamChat(msgs, (t) => { text += t; patch(aid, { content: text }); }, ac.signal));
      } catch (e) {
        const st = await checkOllama();
        setStatus(st);
        const why = st.state === "down" || st.state === "no-model" ? st.message : (e as Error).message;
        patch(aid, { error: `답변 생성 단계에서 실패했습니다: ${why}`, content: text });
        return;
      }

      // 3) 코드 검증: 출처 ID·숫자를 자료와 대조한다. 통과하지 못한 답변은 내보내지 않고 상위 자료 원문으로 대체한다(guardAnswer).
      const byId = new Map(retrieved.map((h) => [h.chunk.id, h]));
      // 중지한 답변은 검증을 마치지 못한 부분 답변이므로 표시하지 않는다(검증 전 문장을 보여 주지 않기 위해).
      if (aborted) { patch(aid, { content: "", sources: [], notes: [], aborted }); return; }
      const g = guardAnswer(text, retrieved, q);
      const notes: string[] = [];
      if (g.fallback && DEBUG) notes.push(`[평가용] 모델 답변을 대체한 이유: ${g.reasons.join(" / ")}`);
      const shown = g.text;
      const sources: Source[] = g.sourceIds.map((id) => { const h = byId.get(id)!; return { id, section: h.chunk.section, url: h.chunk.url, method: h.method, score: h.score }; });
      patch(aid, { content: shown, sources, notes, aborted, ...(g.fallback && DEBUG ? { rawAnswer: text } : {}) });

      // 4) 판정 배지(과제 평가용, 방문자 화면에서는 숨김)
      if (DEBUG && !aborted && shown.trim()) {
        patch(aid, { judge: "pending" });
        setPhase("자동 판정 중");
        const jr = await judgeAnswer(q, formatContext(retrieved), shown);
        patch(aid, { judge: jr });
      }
    } finally {
      setBusy(false); setPhase(""); abortRef.current = null;
    }
  }, [docs, busy]);

  function history(): Msg[] {
    return turns.filter((t) => t.content && !t.error).map((t) => ({ role: t.role, content: t.content }));
  }

  function submit(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    const h = history();
    setTurns((ts) => [...ts, { id: ++idRef.current, role: "user", content: text }]);
    setInput("");
    send(text, h);
  }

  function retry(t: Turn) {
    if (!t.question || busy) return;
    // 실패한 답변을 지우고 같은 질문을 다시 보낸다(그 전까지의 정상 대화만 맥락으로 사용)
    const idx = turns.findIndex((x) => x.id === t.id);
    const before = turns.slice(0, idx - 1).filter((x) => x.content && !x.error).map((x) => ({ role: x.role, content: x.content }));
    setTurns((ts) => ts.filter((x) => x.id !== t.id));
    send(t.question, before);
  }

  const ready = status.state === "ok" && !!docs;
  const banner = useMemo(() => {
    if (docsError) return docsError;
    if (status.state === "down" || status.state === "no-model") return status.message;
    return "";
  }, [status, docsError]);

  return (
    <>
      <main className="sheet">
        <p className="kicker">portfolio-rag-lab · 교안 실습 앱</p>
        <h1>이력서에 묻기</h1>
        <p className="lede">김민지의 공개 웹 이력서와 AI 작업실 글만 근거로 답하고, 답마다 원문 링크를 보여 주는 안내 챗봇입니다. 확인되지 않은 내용은 추측하지 않습니다.</p>
        <dl className="status">
          <div><dt>답변 모델</dt><dd className={status.state}>{MODEL} · {status.state === "ok" ? "연결됨" : status.state === "checking" ? "확인 중" : status.state === "no-model" ? "모델 없음" : "연결 안 됨"}</dd></div>
          <div><dt>임베딩</dt><dd>{MODEL_ID.split("/")[1]} · 768차원 · {modelState.ready ? "준비됨" : "첫 질문에서 내려받음(약 200MB)"}</dd></div>
          <div><dt>자료</dt><dd>{docs ? `공개 자료 ${docs.length}개 청크` : docsError ? "불러오기 실패" : "불러오는 중"}</dd></div>
        </dl>
        {banner && (
          <div className="banner" role="alert">
            <span>{banner}</span>
            <button onClick={refreshStatus}>다시 확인</button>
          </div>
        )}
        <p className="note">이 화면은 과제 실습용입니다. 답변은 방문자 PC에서 실행 중인 Ollama가 만들며, 일반 방문자용 실행 경로는 별도로 구현 중입니다. 오른쪽 아래 버튼으로 시작하세요.{DEBUG ? " (판정 배지와 검색 정보는 과제 평가용이며 ?visitor=1 로 숨길 수 있습니다.)" : ""}</p>
      </main>

      {!open && (
        <button ref={launcherRef} className="launcher" onClick={() => setOpen(true)} aria-label="이력서에 묻기 열기">
          <span className="mark" aria-hidden="true">?</span>이력서에 묻기
        </button>
      )}

      {open && (
        <section className={`panel${expanded ? " expanded" : ""}`} role="dialog" aria-label="이력서에 묻기">
          <header className="panel-head">
            <b>이력서에 묻기</b>
            <div className="head-actions">
              <button onClick={() => setExpanded((v) => !v)} aria-label={expanded ? "작게 보기" : "크게 보기"} title={expanded ? "작게 보기" : "크게 보기"}>{expanded ? "⤡" : "⤢"}</button>
              <button onClick={close} aria-label="닫기" title="닫기">✕</button>
            </div>
          </header>
          <p className="disclaimer">공개된 이력서·포트폴리오를 바탕으로 AI가 답변합니다. 확인되지 않은 경험이나 성과는 추측하지 않습니다.</p>
          {banner && (
            <div className="banner small" role="alert"><span>{banner}</span><button onClick={refreshStatus}>다시 확인</button></div>
          )}
          <div className="messages" ref={scrollRef} aria-live="polite">
            {turns.length === 0 && (
              <div className="suggest">
                <p>이런 것을 물어볼 수 있어요</p>
                {SUGGESTED.map((s) => (<button key={s} disabled={!ready || busy} onClick={() => submit(s)}>{s}</button>))}
              </div>
            )}
            {turns.map((t) => (
              <div key={t.id} className={`turn ${t.role}`}>
                {t.role === "user" ? (
                  <p className="bubble user">{t.content}</p>
                ) : (
                  <div className="bubble bot">
                    {t.searchedAs && DEBUG && <p className="meta">검색어: {t.searchedAs}</p>}
                    {t.weak && !t.error && <p className="warn">검색된 자료와의 유사도가 낮아 근거가 약할 수 있습니다{DEBUG && t.top1 !== undefined ? ` (top1 ${t.top1.toFixed(3)} < ${WEAK_COSINE})` : ""}.</p>}
                    <p className="answer">{t.content || (busy && !t.error ? <span className="dots">{phase || "준비 중"}…</span> : "")}</p>
                    {t.aborted && <p className="meta">답변 생성을 중지했습니다. 검증을 마치지 못한 답변은 표시하지 않습니다.</p>}
                    {t.notes?.map((n) => <p key={n} className="warn">{n}</p>)}
                    {t.error && (
                      <div className="error" role="alert"><span>{t.error}</span><button onClick={() => retry(t)} disabled={busy}>다시 시도</button></div>
                    )}
                    {!!t.sources?.length && (
                      <div className="chips" aria-label="출처">
                        {t.sources.map((s) => (
                          <a key={s.id} className="chip" href={s.url} target="_blank" rel="noopener noreferrer" title={`${s.section}\n원문 보기`}>
                            <b>{s.id}</b> {s.section}{DEBUG ? ` · ${s.method} ${s.score.toFixed(2)}` : ""} ↗
                          </a>
                        ))}
                      </div>
                    )}
                    {DEBUG && t.retrieved && (
                      <details className="debug"><summary>검색 결과 {t.retrieved.length}개 (벡터 {t.retrieved.filter((h) => h.method === "vector").length} + BM25 {t.retrieved.filter((h) => h.method === "bm25").length})</summary>
                        <ol>{t.retrieved.map((h) => (<li key={h.chunk.id}><b>{h.chunk.id}</b> {h.method} {h.score.toFixed(3)} · {h.chunk.section}</li>))}</ol>
                        <p className="meta">BM25 점수는 추가된 청크끼리 최고점 대비 상대값이며 코사인과 직접 비교할 수 없습니다.</p>
                      </details>
                    )}
                    {DEBUG && t.judge === "pending" && <p className="meta">자동 판정 중…</p>}
                    {DEBUG && t.judge && t.judge !== "pending" && <JudgeBadge r={t.judge} />}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(input); }}>
            <textarea ref={inputRef} value={input} rows={2} placeholder={ready ? "궁금한 점을 입력하세요 (Shift+Enter 줄바꿈)" : "준비 중이거나 연결이 필요합니다"}
              aria-label="질문 입력" disabled={!ready}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(input); } }} />
            {busy ? (
              <button type="button" className="stop" onClick={() => abortRef.current?.abort()}>중지</button>
            ) : (
              <button type="submit" disabled={!ready || !input.trim()}>보내기</button>
            )}
          </form>
        </section>
      )}
    </>
  );
}

function JudgeBadge({ r }: { r: JudgeResult }) {
  if (!r.ok) return (
    <details className="judge err"><summary>자동 판정 실패(judgeError)</summary><p>{r.error}</p><pre>{r.raw}</pre></details>
  );
  const j = r.judge;
  return (
    <details className="judge">
      <summary><span className="badge">자동 판정 {j.score}점 · {grade(j.score)}</span> {j.comment}</summary>
      <p className="meta">grounded {String(j.grounded)} · noHalluc {String(j.noHalluc)} · cited {String(j.cited)} · refusal {String(j.refusal)} · 판정 엔진 {MODEL}(답변 모델과 동일 → 독립 평가 아님)</p>
      <pre>{JSON.stringify(j, null, 2)}</pre>
      <p className="meta">판정 입력(질문·검색 근거·답변)</p>
      <pre>{r.input}</pre>
      <button onClick={() => navigator.clipboard?.writeText(JSON.stringify(j) + "\n\n" + r.input)}>복사</button>
    </details>
  );
}

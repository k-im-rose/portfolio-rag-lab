// 로컬 Ollama 연결(교안 경로). 방문자용 실행 경로(서버)는 이 파일의 인터페이스를 바꿔 끼우는 방식으로 분리한다.
export const OLLAMA = "http://localhost:11434";
export const MODEL = "qwen3.5:2b";

export type OllamaStatus =
  | { state: "checking" }
  | { state: "ok" }
  | { state: "down"; message: string }
  | { state: "no-model"; message: string };

export async function checkOllama(): Promise<OllamaStatus> {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`);
    if (!res.ok) return { state: "down", message: `Ollama가 HTTP ${res.status}로 응답했습니다.` };
    const data = (await res.json()) as { models?: { name: string }[] };
    const has = (data.models ?? []).some((m) => m.name === MODEL || m.name.startsWith(MODEL));
    return has ? { state: "ok" } : { state: "no-model", message: `Ollama는 켜져 있지만 ${MODEL} 모델이 없습니다. 터미널에서 ollama pull ${MODEL} 을 실행하세요.` };
  } catch {
    return { state: "down", message: "Ollama에 연결할 수 없습니다. Ollama를 실행하고 허용 출처(OLLAMA_ORIGINS)와 브라우저의 로컬 네트워크 접근을 확인하세요." };
  }
}

export type Msg = { role: "system" | "user" | "assistant"; content: string };

/** NDJSON 스트림을 읽어 조각마다 onToken 호출. 끊긴 줄은 다음 조각과 합쳐 파싱한다. 중지(abort) 시 받은 답변은 유지. */
export async function streamChat(messages: Msg[], onToken: (t: string) => void, signal: AbortSignal): Promise<{ aborted: boolean }> {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({ model: MODEL, stream: true, think: false, messages, options: { temperature: 0.2 } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let j: { message?: { content?: string }; error?: string };
        try { j = JSON.parse(line); } catch { throw new Error("응답(NDJSON)을 해석하지 못했습니다."); }
        if (j.error) throw new Error(j.error);
        if (j.message?.content) onToken(j.message.content);
      }
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return { aborted: true };
    throw e;
  }
  return { aborted: false };
}

export async function chatOnce(messages: Msg[], json = false): Promise<string> {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, stream: false, think: false, ...(json ? { format: "json" } : {}), options: { temperature: 0 }, messages }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content ?? "";
}

// 브라우저 임베더: Node(core/embedder.mjs)와 같은 모델 파일(model_no_gather_q4 + 외부 가중치), 같은 접두어, 같은 평균 풀링 + L2.
// 로컬 개발: /models/ 심볼릭 링크에서 읽는다. 배포: Hugging Face에서 받아 Cache API에 저장한다(첫 질문에서 약 200MB).
import * as ort from "onnxruntime-web/wasm";
import { AutoTokenizer, env } from "@huggingface/transformers";
import { l2normalize } from "../../../core/retrieve.mjs";

export const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
const ONNX = "model_no_gather_q4.onnx";
const DEV = import.meta.env.DEV;
const BASE = DEV ? "/models/embeddinggemma-300m/onnx/" : `https://huggingface.co/${MODEL_ID}/resolve/main/onnx/`;
const PREFIX = { query: "task: search result | query: ", document: "title: none | text: " } as const;

env.allowLocalModels = DEV;
env.allowRemoteModels = !DEV;
env.localModelPath = "/models/";
// onnxruntime-web/wasm 번들 빌드는 .wasm 위치를 스스로 해석한다(별도 wasmPaths 불필요).
ort.env.wasm.numThreads = 1; // 교차 출처 격리 없이도 동작하도록 단일 스레드

export type Progress = (info: { phase: string; loaded?: number; total?: number; cached?: boolean }) => void;
export const modelState = { ready: false, fromCache: false };

async function fetchBytes(url: string, onProgress: Progress): Promise<Uint8Array> {
  const cacheName = "embedding-model-v1";
  let cache: Cache | undefined;
  try { cache = await caches.open(cacheName); } catch { /* 캐시를 못 써도 내려받은 파일로 진행 */ }
  const hit = cache && (await cache.match(url));
  if (hit) { modelState.fromCache = true; onProgress({ phase: "모델 캐시 사용", cached: true }); return new Uint8Array(await hit.arrayBuffer()); }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`모델 파일 다운로드 실패 (HTTP ${res.status}): ${url}`);
  const total = Number(res.headers.get("Content-Length") ?? 0);
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); loaded += value.length;
    onProgress({ phase: "임베딩 모델 내려받는 중", loaded, total });
  }
  const bytes = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  if (cache) { try { await cache.put(url, new Response(bytes, { headers: { "Content-Length": String(loaded) } })); } catch { /* 저장 실패는 무시 */ } }
  return bytes;
}

let loading: Promise<{ tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>; session: ort.InferenceSession }> | null = null;
function load(onProgress: Progress) {
  if (!loading) {
    loading = (async () => {
      onProgress({ phase: "토크나이저 불러오는 중" });
      const tokenizer = await AutoTokenizer.from_pretrained(DEV ? "embeddinggemma-300m" : MODEL_ID);
      const [core, data] = await Promise.all([fetchBytes(BASE + ONNX, onProgress), fetchBytes(BASE + ONNX + "_data", onProgress)]);
      onProgress({ phase: "모델 초기화 중" });
      const session = await ort.InferenceSession.create(core, {
        executionProviders: ["wasm"],
        externalData: [{ path: ONNX + "_data", data }],
      });
      modelState.ready = true;
      return { tokenizer, session };
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

export async function embedQuery(text: string, onProgress: Progress = () => {}): Promise<number[]> {
  const { tokenizer, session } = await load(onProgress);
  onProgress({ phase: "질문 임베딩 중" });
  const enc = await tokenizer(PREFIX.query + text, { padding: false, truncation: true, max_length: 512 });
  const ids = enc.input_ids, mask = enc.attention_mask;
  const out = await session.run({
    input_ids: new ort.Tensor("int64", ids.data as BigInt64Array, ids.dims as number[]),
    attention_mask: new ort.Tensor("int64", mask.data as BigInt64Array, mask.dims as number[]),
  });
  const h = out.last_hidden_state;
  const [, T, D] = h.dims as number[];
  const hd = h.data as Float32Array;
  const sum = new Float64Array(D);
  let n = 0;
  for (let t = 0; t < T; t++) {
    if (!Number((mask.data as BigInt64Array)[t])) continue;
    n++;
    for (let i = 0; i < D; i++) sum[i] += hd[t * D + i];
  }
  return l2normalize(Array.from(sum, (x) => x / n));
}

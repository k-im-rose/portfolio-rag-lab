// Node용 임베더: onnx-community/embeddinggemma-300m-ONNX (model_no_gather_q4 + 외부 가중치), 768차원.
// 문서와 질문에 같은 모델·같은 파일·같은 설정을 쓴다. 브라우저 앱도 같은 파일·접두어·풀링을 써야 한다.
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-node";
import { AutoTokenizer, env } from "@huggingface/transformers";
import { l2normalize } from "./retrieve.mjs";

export const MODEL_DIR = new URL("../models/embeddinggemma-300m/", import.meta.url).pathname;
export const PREFIX = { query: "task: search result | query: ", document: "title: none | text: " };
export const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
export const ONNX_FILE = "model_no_gather_q4.onnx";

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL("../models/", import.meta.url).pathname;

let cached;
async function load() {
  if (cached) return cached;
  const tokenizer = await AutoTokenizer.from_pretrained("embeddinggemma-300m");
  const d = MODEL_DIR + "onnx/";
  const session = await ort.InferenceSession.create(d + ONNX_FILE, {
    executionProviders: ["cpu"],
    externalData: [{ path: ONNX_FILE + "_data", data: readFileSync(d + ONNX_FILE + "_data") }],
  });
  return (cached = { tokenizer, session });
}

/**
 * @param pooling "mean": last_hidden_state를 attention_mask로 평균 + L2 (교안 참조 앱 방식, 기본)
 *                "sentence": 모델이 내는 sentence_embedding 출력 (모델 카드 예제 방식)
 */
export async function embed(text, kind, { pooling = "mean" } = {}) {
  const { tokenizer, session } = await load();
  const enc = await tokenizer(PREFIX[kind] + text, { padding: false, truncation: true, max_length: 512 });
  const ids = enc.input_ids, mask = enc.attention_mask;
  const out = await session.run({
    input_ids: new ort.Tensor("int64", ids.data, ids.dims),
    attention_mask: new ort.Tensor("int64", mask.data, mask.dims),
  });
  if (pooling === "sentence") return l2normalize(Array.from(out.sentence_embedding.data));
  const h = out.last_hidden_state, [, T, D] = h.dims;
  const sum = new Float64Array(D);
  let n = 0;
  for (let t = 0; t < T; t++) {
    if (!Number(mask.data[t])) continue;
    n++;
    for (let i = 0; i < D; i++) sum[i] += h.data[t * D + i];
  }
  return l2normalize(Array.from(sum, (x) => x / n));
}

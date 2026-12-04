import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, join } from "node:path";

// 로컬 개발에서만 ../models(임베딩 모델 파일, git 제외)를 /models/ 로 제공한다. 빌드 결과(dist)에는 모델이 들어가지 않는다.
function serveLocalModels(): Plugin {
  const root = resolve(__dirname, "../models");
  return {
    name: "serve-local-models",
    configureServer(server) {
      server.middlewares.use("/models", (req, res, next) => {
        const file = join(root, decodeURIComponent((req.url ?? "").split("?")[0]));
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader("Content-Length", statSync(file).size);
        createReadStream(file).pipe(res);
      });
    },
  };
}

// 배포 주소가 https://<계정>.github.io/portfolio-rag-lab/ 이므로 빌드(프로덕션)에서는 base를 저장소 이름으로 한다.
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/portfolio-rag-lab/" : "/",
  plugins: [react(), serveLocalModels()],
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  server: { fs: { allow: [".."] } }, // ../core 의 공통 검색 모듈을 읽기 위해 허용
}));

#!/bin/sh
# 앱이 읽는 데이터/런타임을 app/public 으로 맞춘다. 모델 파일은 복사하지 않는다(개발 서버가 ../models 를 /models/ 로 제공, 배포본은 Hugging Face에서 받음).
set -e
cd "$(dirname "$0")/.."
cp data/docs.json app/public/docs.json
echo "synced: docs.json"

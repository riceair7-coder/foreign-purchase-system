#!/bin/bash
# foreignpurchase 배포: git pull → 이미지 재빌드 → 재기동
#
# Prisma 마이그레이션은 컨테이너 CMD 가 기동 시 자동으로 적용한다
# (npx prisma migrate deploy, Dockerfile 참조). 별도 단계 불필요.
set -euo pipefail
cd "$(dirname "$0")"
source ../docker/scripts/deploy_lib.sh

deploy_git_pull

if [ "$DEPLOY_PULLED" = "1" ]; then
    deploy_compose_up
fi

deploy_done

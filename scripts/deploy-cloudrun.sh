#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID to your Google Cloud project ID}"
REGION="${REGION:-asia-northeast1}"
SERVICE_NAME="${SERVICE_NAME:-crust-ai}"
PRODUCTION_APP_URL="${PRODUCTION_APP_URL:-https://ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app}"
ALERT_EMAIL="${ALERT_EMAIL:-drpizza2014@gmail.com}"
CRON_SECRET="${CRON_SECRET:-}"

echo "==> Enabling required Google Cloud APIs..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com \
  cloudscheduler.googleapis.com \
  monitoring.googleapis.com \
  --project="${PROJECT_ID}"

echo "==> Building container image in Cloud Build..."
IMAGE="gcr.io/${PROJECT_ID}/${SERVICE_NAME}:$(date +%Y%m%d-%H%M%S)"
gcloud builds submit --tag "${IMAGE}" --project="${PROJECT_ID}" .

echo "==> Deploying always-on public Cloud Run service (min-instances=1)..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${IMAGE}" \
  --platform=managed \
  --allow-unauthenticated \
  --min-instances=1 \
  --max-instances=10 \
  --cpu=1 \
  --memory=2Gi \
  --timeout=300 \
  --concurrency=80 \
  --set-env-vars="NODE_ENV=production,TZ=Asia/Manila,VITE_APP_URL=${PRODUCTION_APP_URL},APP_URL=${PRODUCTION_APP_URL},REQUIRE_OPENAI_HEALTHCHECK=true,NODE_MAX_OLD_SPACE_MB=1536,HEALTH_CHECK_MINUTES=5,UPTIME_ALERT_EMAIL=${ALERT_EMAIL}" \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,OPENAI_API_KEY=OPENAI_API_KEY:latest,AUTH_SESSION_SECRET=AUTH_SESSION_SECRET:latest,CRON_SECRET=CRON_SECRET:latest,RESEND_API_KEY=RESEND_API_KEY:latest"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
echo "==> Deployed URL: ${SERVICE_URL}"

if [[ -n "${CRON_SECRET}" ]]; then
  echo "==> Creating/updating Cloud Scheduler jobs (Asia/Manila)..."
  create_or_update_scheduler() {
    local job_id="$1"
    local schedule="$2"
    local uri="$3"
    if gcloud scheduler jobs describe "${job_id}" --project="${PROJECT_ID}" --location="${REGION}" >/dev/null 2>&1; then
      gcloud scheduler jobs update http "${job_id}" \
        --project="${PROJECT_ID}" \
        --location="${REGION}" \
        --schedule="${schedule}" \
        --time-zone="Asia/Manila" \
        --uri="${uri}" \
        --http-method=POST \
        --headers="Authorization=Bearer ${CRON_SECRET}" \
        --attempt-deadline=180s \
        --max-retry-attempts=3
    else
      gcloud scheduler jobs create http "${job_id}" \
        --project="${PROJECT_ID}" \
        --location="${REGION}" \
        --schedule="${schedule}" \
        --time-zone="Asia/Manila" \
        --uri="${uri}" \
        --http-method=POST \
        --headers="Authorization=Bearer ${CRON_SECRET}" \
        --attempt-deadline=180s \
        --max-retry-attempts=3
    fi
  }

  create_or_update_scheduler "crust-daily-status-8am" "0 8 * * *" "${SERVICE_URL}/api/ops/cron/daily-status"
  create_or_update_scheduler "crust-token-reset-midnight" "5 0 * * *" "${SERVICE_URL}/api/ops/cron/run/token_reset"
  create_or_update_scheduler "crust-daily-backup-2am" "0 2 * * *" "${SERVICE_URL}/api/ops/cron/run/daily_backup"
  create_or_update_scheduler "crust-photo-cleanup-3am" "0 3 * * *" "${SERVICE_URL}/api/ops/cron/run/photo_cleanup"
  create_or_update_scheduler "crust-daily-export-6am" "0 6 * * *" "${SERVICE_URL}/api/ops/cron/run/daily_export"
  create_or_update_scheduler "crust-hourly-token-grants" "0 * * * *" "${SERVICE_URL}/api/ops/cron/run/hourly_token_grants"
fi

echo "==> Creating external 5-minute /health uptime monitor..."
HOST_ONLY="${SERVICE_URL#https://}"
HOST_ONLY="${HOST_ONLY%%/*}"
gcloud monitoring uptime create "crust-ai-health-5min" \
  --project="${PROJECT_ID}" \
  --resource-type="uptime-url" \
  --resource-labels="host=${HOST_ONLY}" \
  --path="/health" \
  --port=443 \
  --protocol=https \
  --period=5 \
  --timeout=10 \
  || echo "Uptime check may already exist; verify in Cloud Monitoring."

echo "==> Verifying live /health endpoint..."
curl -fsS "${SERVICE_URL}/health"
echo

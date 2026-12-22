# Crust AI 24/7 Operations Runbook

## 1. Hosting & Keeping the App Awake 24/7
- **Platform**: Google Cloud Run (`asia-northeast1`, Tokyo — public unauthenticated HTTPS service).
- **Why apps sleep**: Cloud Run's default scaling (`--min-instances=0`) scales the container to zero after ~15 minutes of inactivity, pausing in-process timers and causing cold starts.
- **Always-On Configuration (Min 1 Instance)**:
  - `deploy/cloudrun-service.yaml` and `scripts/deploy-cloudrun.sh` configure `--min-instances=1` (1 vCPU, 2 GiB RAM), `--allow-unauthenticated`, and `--region=asia-northeast1`.
  - **Estimated Monthly Cost (`asia-northeast1` Tier 1)**:
    - Idle baseline (`min-instances=1`, request-based CPU billing): **~$19.44/month** (2,592,000 sec × $0.0000025/vCPU-s + 2 GiB × $0.0000025/GiB-s), typically **~$20–$28/month** with active requests above the monthly free tier (2M requests, 180k vCPU-s, 360k GiB-s).
    - If switched to always-allocated CPU (`--no-cpu-throttling`): **~$57/month**.
- **Single Source of Truth URL**: `VITE_APP_URL` / `src/config/appUrlConfig.ts` (`https://ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app`) is injected cleanly across Vite builds, `index.html`, PWA `manifest.webmanifest`, Capacitor Android, and server CORS rules.
- **Deploy Command**:
  ```bash
  PROJECT_ID="your-gcp-project-id" ALERT_EMAIL="drpizza2014@gmail.com" bash scripts/deploy-cloudrun.sh
  ```
- **Persistent Storage Note**: Crust AI stores runtime data in `.crust-*.json` and `.crust-backups/`. In Cloud Run production, mount a persistent Cloud Storage FUSE or Filestore volume at `/app/applet` (or migrate stores to Firestore/Cloud SQL) so container restarts preserve all accounts and token ledgers.

---

## 2. How to Restart & Self-Heal
- **Cloud Run Probes**: `deploy/cloudrun-service.yaml` configures a startup probe and a liveness probe hitting `GET /health` every **60 seconds** (`periodSeconds: 60`, `failureThreshold: 3`), automatically restarting the container after 3 consecutive failures.
- **Production (Supervised Local Watchdog with auto-restart + memory cap)**:
  ```bash
  NODE_ENV=production npm run build
  NODE_ENV=production npm run start:supervised
  ```
  `scripts/watchdog.mjs` runs `node --max-old-space-size=${NODE_MAX_OLD_SPACE_MB:-1536} server.ts`, checks `/health`, restarts automatically after 3 consecutive health failures or process crashes (exponential backoff `2s -> 4s -> 8s -> 15s -> 30s`), and alerts staff via webhook/Resend.
- **Production (Single-process container command)**:
  ```bash
  NODE_ENV=production npm start
  ```
- **HTTP Timeouts & Memory Limits**: `server.ts` enforces `requestTimeout = 90s`, `headersTimeout = 30s`, `keepAliveTimeout = 65s`, and `--max-old-space-size=1536`.
- **Google Cloud Run CLI Redeploy / Force Revision Restart**:
  ```bash
  gcloud run services update crust-ai --region=asia-northeast1 --min-instances=1
  ```

---

## 3. Monitoring, `/health`, Client Load Logging, and Scheduled Jobs (`Asia/Manila`)
- **Live Health Endpoint**: `GET /health` or `GET /api/health`
  - Checks: `app`, `database` (with automatic `.crust-backups/` recovery on corrupted stores), `geminiKey` (`GEMINI_API_KEY`), `openaiKey` (`OPENAI_API_KEY`; required when `REQUIRE_OPENAI_HEALTHCHECK=true` or in production Cloud Run), and `jobs`.
  - Returns HTTP `200` when healthy, or HTTP `503` with `failingPart` (`"database" | "gemini_key" | "openai_key"`) when degraded.
- **External 5-Minute Uptime Monitor**: `deploy/monitoring-uptime.json` & `scripts/deploy-cloudrun.sh` provision a Google Cloud Monitoring HTTPS uptime check calling `/health` every **5 minutes** (`period: 300s`) plus email alert policies on failure and recovery.
- **Daily 08:00 AM `Asia/Manila` Status Summary (Sent Every Day)**:
  - Fires daily at **08:00 AM `Asia/Manila`** (`0 8 * * *` via Cloud Scheduler -> `POST /api/ops/cron/daily-status`, with idempotent in-process fallback).
  - Sends every morning even when healthy, including: **24h uptime %**, **24h error count**, **24h restart count**, **API token usage vs daily/monthly limits**, and any credential/SSL expiries within 14 days.
- **Host Cron Endpoints (Retry-3x Safe)**:
  - `POST /api/ops/cron/daily-status` and `POST /api/ops/cron/run/:jobName` require `Authorization: Bearer $CRON_SECRET` (or `x-crust-cron-secret`) or admin auth.
  - All scheduled jobs retry up to **3 times** before logging a permanent failure and alerting staff, and `daily_export` / `token_reset` / `daily_backup` safely skip duplicate same-day scheduled runs.
- **Android / Client Boot Load Failure Logs**:
  - `POST /api/client-load-error` logs exact failing URL, HTTP status (or `"network error"` / `"timeout"`), and ISO timestamp to server console logs and `.crust-client-load-errors.json` without exposing raw URLs/errors to customers.
- **429 / Quota Protection**:
  - When Gemini or OpenAI returns `429` or rate-limit/quota errors, the backend retries once after backoff and then responds cleanly with `"Crust AI is busy, try again in a minute."`

---

## 4. How to Rotate Keys & Track Expiries (14-Day Warning)
1. **Google Gemini API Key (`GEMINI_API_KEY`) & OpenAI API Key (`OPENAI_API_KEY`)**
   - Stored exclusively in Google Cloud Secret Manager (never hardcoded in code or shipped in client bundles).
   - Optionally set `GEMINI_API_KEY_EXPIRES_AT`, `OPENAI_API_KEY_EXPIRES_AT`, `HOSTING_TOKEN_EXPIRES_AT`, and `SSL_CERT_EXPIRES_AT` (`YYYY-MM-DD`). Server health checks and the 08:00 AM daily status report automatically warn starting **14 days** before expiration (alongside automatic live TLS certificate inspection on the production host).
   - Rotate in Google Cloud Secret Manager and roll a new Cloud Run revision:
     ```bash
     gcloud secrets versions add GEMINI_API_KEY --data-file=-
     gcloud run services update crust-ai --region=asia-northeast1
     ```
2. **Alert Email & Webhook (`RESEND_API_KEY`, `UPTIME_ALERT_EMAIL`, `UPTIME_ALERT_WEBHOOK_URL`)**
   - Configure `UPTIME_ALERT_EMAIL` and `RESEND_API_KEY` (with `EMAIL_FROM`) or `UPTIME_ALERT_WEBHOOK_URL` so outages, permanent job failures after 3 retries, and the 08:00 AM `Asia/Manila` daily summary reach staff automatically.
3. **Session & Cron Secrets (`AUTH_SESSION_SECRET`, `CRON_SECRET`, `STAFF_PIN`)**
   - Keep `AUTH_SESSION_SECRET` and `CRON_SECRET` stored in Secret Manager (`32+` random bytes).
4. **SSL/TLS Certificate (`*.a.run.app`)**
   - Managed and auto-renewed by Google Trust Services on Cloud Run. Check live expiry anytime:
     ```bash
     openssl s_client -connect ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app:443 -servername ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app </dev/null 2>/dev/null | openssl x509 -noout -dates
     ```


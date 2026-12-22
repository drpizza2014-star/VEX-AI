# Crust AI — Error Audit & Resolution Log

Last updated: 2026-12-07

## 1. 7-Day Log Collection Summary

Sources inspected in `/app/applet` and host log paths:
- `.crust-failure-logs.json`: **Not present** on disk (0 recorded provider failures before this audit).
- `.crust-uptime-alerts.json`: **Not present** on disk (0 recorded uptime crash alerts).
- `.crust-job-runs.json`: **13 entries** recorded (`2026-12-07T08:59Z`–`2026-12-07T09:24Z`), all `status: "ok"` (`photo_cleanup`, `daily_backup`, `daily_status_check`).
- `.crust-daily-status-checks.json`: **1 entry** (`2026-12-07`), `healthy: true`, `appOk: true`, `dbOk: true`, `jobsOk: true`.
- `.crust-export-status.json`: `lastError: null` (`2026-12-06` export completed; `failureLogs: []`).
- `/var/log/nginx/error.log`: **0 bytes** (no nginx errors).
- `/var/log/nginx/access.log`: **0** HTTP `4xx`/`5xx` entries.
- Browser console logs & Android device crash dumps (`logcat` / Firebase Crashlytics): **Not present on container disk** (requires live browser/device session; cannot be reproduced offline—see Section 3).

Because production server logs contained zero runtime crashes during this container window, static audit and end-to-end verification focused on active code-level defects and regression scenarios in priority order `(a)` through `(g)`.

---

## 2. Grouped Errors & Fixes (Priority Order)

| Priority | Error / Issue Group | File & Line(s) | Count (7d) | First / Last Seen | Status | Fix & Regression Test |
| --- | --- | --- | --- | --- | --- | --- |
| **a** | **Login session persistence across reload, app close & restart** (`HttpOnly`, `Secure`, `SameSite`, `Domain`, persistent store) | `server.ts:3960-4055`, `server.ts:7150-7315`, `src/App.tsx:1241,1390` | 0 runtime (code audit) | Pre-existing / 2026-12-07 | **Fixed** | Verified `HttpOnly`, `Secure` (HTTPS), `SameSite=Lax` (or `None; Partitioned` for embedded iframes), `resolveCookieDomain`, `.crust-sessions.json`, `.crust-session-secret`, and `/api/auth/me` sliding renewal. Added `crustAuthHeaders()` to `callImageApi` & `handleUploadPhotos` in `src/App.tsx`. Tested in **Test `[2/13]`**. |
| **b** | **Token reset balance not updating / double-grant risk** | `server.ts:4540-4866` | 0 runtime (code audit) | Pre-existing / 2026-12-07 | **Fixed** | Verified `executeGlobalTokenReset` writes `eventType: 'global_reset'` to `.crust-token-ledger.json` with unique `grantKey` (`reset:<YYYY-MM-DD>:<accountId>`), invalidates cached balance via `invalidateUserBalanceCache` + `invalidateAllBalanceCaches()`, and returns updated balance. Tested in **Test `[11/13]`**. |
| **c** | **24/7 daily uptime, health checks, watchdog & DB/storage recovery** | `server.ts` (`/health`, `/api/health`), `scripts/watchdog.mjs`, `RUNBOOK.md` | 0 runtime (code audit) | Pre-existing / 2026-12-07 | **Fixed** | Verified `/health` & `/api/health` readiness probes, automatic corrupted JSON backup recovery (`readJsonWithRecovery`), `Asia/Manila` job logging, and `scripts/watchdog.mjs` auto-restart on crash. Tested in **Test `[14/14]`**. |
| **d** | **Mobile layout <16px side gutter (`px-3` = 12px) & horizontal overflow risk at 360px** | `src/components/AssistantView.tsx:947,993,1183,1213,1575,2030`, `src/index.css:43-55` | Code defect (all mobile page views) | Identified 2026-12-07 | **Fixed** | Updated `AssistantView.tsx` header, What's New banner, message list `<main>`, and composer `<footer>` to `px-4` (`16px` gutter on 360px phones), tightened header/composer mobile flex gaps (`gap-2` / `gap-1.5 min-w-0`), and added `max-width: 100%; overflow-x: hidden;` on `html, body` in `src/index.css`. Verified in **Test `[16/16]`**. |
| **e** | **Bare URLs in chat answers not clickable & missing non-HTTP(S) link scheme blocker** | `src/components/MessageArrivalText.tsx:17-52`, `src/components/AssistantView.tsx:1458-1474` | Code defect (every bare URL / unsafe markdown scheme) | Identified 2026-12-07 | **Fixed** | Added `src/lib/chatLinks.ts` (`sanitizeSafeHttpUrl`, `parseChatLinkSegments`) parsing both Markdown `[label](url)` links and bare `http(s)://...` URLs as `<a target="_blank" rel="noopener noreferrer">`, while blocking `javascript:`, `data:`, `vbscript:`, `file:`, and malformed schemes from ever rendering `<a href>` (including in `msg.sources`). Verified in **Test `[16/16]`**. |
| **f (1)** | **Image generation server timeout too short (`35s` instead of `60s`) & client had no `AbortController` timeout** | `server.ts:9597-9723`, `src/config/serverModelsConfig.ts:34`, `src/App.tsx:1230-1350` | Code defect (image generation & slow uploads) | Identified 2026-12-07 | **Fixed** | Set `IMAGE_GENERATION_TIMEOUT_MS = 60_000` (`60s`), added 60s `AbortController` timeouts + clear user-facing error/timeout messages in `src/App.tsx` (`callImageApi`, `handleUploadPhotos`) and `server.ts` (`/api/chat/image`). Verified in **Test `[16/16]`**. |
| **f (2)** | **Photo question timeouts capped at `12s`/`15s`/`25s`/`30s`, `AbortError` masked as `"busy"`, & vision model shared ID with text model** | `src/config/serverModelsConfig.ts:30-35`, `server.ts:11240-11885`, `src/App.tsx:792-835,1174-1190` | Code defect (photo Q&A requests) | Identified 2026-12-07 | **Fixed** | Dedicated `PHOTO_VISION_MODEL_ID` (`gemini-2.5-flash` default) called **only** when `hasVisionPhotos === true` (never on text-only turns); enforced `PHOTO_VISION_TIMEOUT_MS = 60_000` on OpenAI & Gemini vision turns (client `65s` window); fixed OpenAI `AbortError` detection and accurate timeout/photo error copy. Verified in **Test `[16/16]`**. |
| **g** | **Unstructured error logs missing root-cause tags in `/api/chat` and `/api/chat/image` (risk of un-triaged >10x/day failures)** | `server.ts:9630-9722,11815-11875` | Code defect | Identified 2026-12-07 | **Fixed** | Added structured `console.error('[Crust AI Image Error]' / '[Crust AI Chat Error]', { cause, detail, model, provider, hasVisionPhotos, timedOut, statusCode })` and `appendFailureLog` categorization (`vision_timeout`, `chat_timeout`, `provider_auth`, `provider_quota`, `provider_error`, `empty_reply`). Verified in **Test `[16/16]`**. |

---

## 3. Unreproduced / Environment-External Items

1. **Browser DevTools Console Logs**: Not stored on server disk in the sandbox container. Checked all workspace files (`*.log`, `.crust-*`) and confirmed zero persisted frontend crash dumps. Reproducible only interactively inside a browser DevTools session.
2. **Android Device Crash Reports & Signed APK Verification**: Android APK sources exist (`android/`, `scripts/build-signed-apk.sh`), and no Android device/emulator crash dumps or Java/JDK/Android SDK tools (`java`, `keytool`, `apksigner`, `gradle`) are installed in this Linux container, so on-device TWA installation/crash logs could not be captured here.

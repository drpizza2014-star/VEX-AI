export const OPS_TIMEZONE = 'Asia/Manila';

export const HEALTH_CHECK_MINUTES = (() => {
  const raw =
    typeof process !== 'undefined' && process.env?.HEALTH_CHECK_MINUTES
      ? Number(process.env.HEALTH_CHECK_MINUTES)
      : NaN;
  if (Number.isFinite(raw) && raw >= 1 && raw <= 60) {
    return Math.round(raw);
  }
  return 5;
})();

export const NODE_MAX_OLD_SPACE_MB = (() => {
  const raw =
    typeof process !== 'undefined' && process.env?.NODE_MAX_OLD_SPACE_MB
      ? Number(process.env.NODE_MAX_OLD_SPACE_MB)
      : NaN;
  if (Number.isFinite(raw) && raw >= 256 && raw <= 8192) {
    return Math.round(raw);
  }
  return 1536;
})();

export const BACKUP_RETENTION_DAYS = 14;

export const DAILY_STATUS_CHECK_HOUR_MANILA = 8;

export const SCHEDULED_JOB_MAX_RETRIES = 3;

export const KEY_EXPIRY_REMINDER_DAYS = 14;

export const HEALTH_PROBE_FAILURE_THRESHOLD = 3;

export const HTTP_REQUEST_TIMEOUT_MS = 90_000;
export const HTTP_HEADERS_TIMEOUT_MS = 30_000;
export const HTTP_KEEP_ALIVE_TIMEOUT_MS = 65_000;

export const STAFF_SCREENS_ENABLED = true;

export const SCHEDULED_JOB_NAMES = [
  'daily_export',
  'bonus_expiry',
  'token_reset',
  'hourly_token_grants',
  'photo_cleanup',
  'daily_backup',
  'daily_status_check',
] as const;

export type ScheduledJobNameLiteral = (typeof SCHEDULED_JOB_NAMES)[number];

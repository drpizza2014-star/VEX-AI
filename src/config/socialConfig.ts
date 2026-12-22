import type { NotificationSettings, PrivacySettings } from '../types/crust.ts';

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

export const MAX_REQUESTS_PER_DAY = 20;
export const MESSAGES_PER_PAGE = 25;
export const POLL_SECONDS = 3;
export const MAX_DM_LENGTH = 2000;
export const ONLINE_STATUS_WINDOW_MS = 5 * 60 * 1000;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  friendRequests: true,
  newMessages: true,
  aiReplyFinished: true,
  doNotDisturb: {
    enabled: false,
    startTime: '22:00',
    endTime: '07:00',
  },
};

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  friendRequestPolicy: 'everyone',
  usernameSearchPolicy: 'exact_only',
  showOnlineStatus: true,
};

export function isValidUsernameFormat(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

export function normalizeUsernameCandidate(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned.length >= 3) {
    return cleaned.slice(0, 20);
  }
  return `user_${cleaned || 'crust'}`.slice(0, 20);
}

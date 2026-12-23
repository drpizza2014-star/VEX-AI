import type { GeneratedFileSpec } from './generatedFiles.ts';

export interface CrustCharter {
  id: string;
  presetName: string;
  organization: string;
  oneLineDescription: string;
  primaryGoal: string;
  concreteResult: string;
  audienceNeed: string;
  inScope: string[];
  outOfScope: string[];
  forbiddenAction: string;
  escalationContact: string;
  escalationCondition: string;
  publicPhone?: string;
  publicEmail?: string;
  storeAddress?: string;
}

export interface ActionConfirmation {
  required: boolean;
  actionType: 'sending' | 'deleting' | 'purchasing' | 'publishing' | 'other';
  summary: string;
  target: string;
}

export interface SafetyEscalation {
  triggered: boolean;
  contact: string;
  reason: string;
}

export interface SourceLink {
  title: string;
  url: string;
}

export interface ChatPhotoAttachment {
  id: string;
  url: string;
  mimeType: string;
  name?: string;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachedPhotos?: ChatPhotoAttachment[];
  sources?: SourceLink[];
  showContactForm?: boolean;
  actionConfirmation?: ActionConfirmation;
  confirmationStatus?: 'pending' | 'confirmed' | 'cancelled';
  safetyEscalation?: SafetyEscalation;
  pluginId?: CrustPluginId;
  isAutoPrompt?: boolean;
  imageUrl?: string;
  imagePrompt?: string;
  imageAlt?: string;
  imageQuota?: ImageQuotaInfo;
  generatedFiles?: GeneratedFileSpec[];
  fileBuildError?: string;
  showRawFileCode?: boolean;
  interrupted?: boolean;
  finishReason?: string;
  partialSaved?: boolean;
  isError?: boolean;
  isNew?: boolean;
  isStreaming?: boolean;
}

export interface SessionMemoryState {
  instructions: string[];
  requirements: string[];
  decisions: string[];
  generatedFileRefs: string[];
  pendingTasks: string[];
  summary: string;
  updatedAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  titleLocked?: boolean;
  isTemporaryTitle?: boolean;
  memory?: SessionMemoryState;
  createdAt?: string;
  dateGroup: 'Today' | 'Yesterday' | 'Previous 7 Days';
  updatedAt: string;
  messages: ChatMessage[];
}

export type ActiveTab =
  | 'assistant'
  | 'code'
  | 'workspace'
  | 'html-studio'
  | 'video-3d'
  | 'prompt-engineer'
  | 'my-files'
  | 'vex-pro'
  | 'friends'
  | 'settings'
  | 'download';

export type FriendRequestPolicy = 'everyone' | 'friends_of_friends' | 'nobody';
export type UsernameSearchPolicy = 'exact_only' | 'partial_allowed' | 'nobody';

export interface NotificationSettings {
  friendRequests: boolean;
  newMessages: boolean;
  aiReplyFinished: boolean;
  doNotDisturb: {
    enabled: boolean;
    startTime: string; // 24h HH:MM
    endTime: string; // 24h HH:MM
  };
}

export interface PrivacySettings {
  friendRequestPolicy: FriendRequestPolicy;
  usernameSearchPolicy: UsernameSearchPolicy;
  showOnlineStatus: boolean;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'declined' | 'blocked';

export interface FriendProfileSummary {
  id: string;
  username: string;
  name: string;
  picture?: string;
  isOnline?: boolean | null; // null when hidden by privacy settings
  relationshipStatus?: FriendRequestStatus | 'none';
  direction?: 'incoming' | 'outgoing' | 'blocked_by_me' | 'blocked_by_them' | null;
  requestId?: string;
}

export interface FriendRelationshipView {
  id: string;
  status: FriendRequestStatus;
  requesterId: string;
  recipientId: string;
  createdAt: string;
  updatedAt: string;
  otherUser: FriendProfileSummary;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  recipientId: string;
  content: string;
  createdAt: string;
  readAt: string | null;
}

export type NotificationKind = 'friend_request' | 'new_message' | 'ai_reply_finished';

export interface InAppNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  actorUserId?: string;
  actorUsername?: string;
  targetTab?: ActiveTab;
  targetDmUserId?: string;
  createdAt: string;
  readAt: string | null;
}

export type TokenBonusStatus =
  | 'active'
  | 'held_for_review'
  | 'expired'
  | 'exhausted'
  | 'none';

export interface TokenBalanceInfo {
  totalRemaining: number;
  bonusRemaining: number;
  bonusTotal: number;
  bonusStatus: TokenBonusStatus;
  bonusExpiresAt: string | null;
  hourlyRemaining?: number;
  hourlyExpiresAt?: string | null;
  baseRemaining: number;
  baseTotal: number;
  nextAllowanceAt: string;
  flagReasons?: string[];
}

export type AccountPlan = 'free' | 'budget' | 'pro';
export type CrustModelId = 'crust-nova-free' | 'crust-nova-budget';
export type CrustPluginId = 'prompt-maker';
export type UserPluginStates = Partial<Record<CrustPluginId, boolean>>;

export interface CrustModelOption {
  id: CrustModelId;
  name: string;
  badge: string;
  headerLabel: string;
  description: string;
  requiredPlan: AccountPlan;
}

export interface ImageQuotaInfo {
  usedToday: number;
  limitPerDay: number;
  remainingToday: number;
}

export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'inactive';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  email: string;
  provider: 'password' | 'google';
  picture?: string;
  emailVerified?: boolean;
  flaggedForReview?: boolean;
  plan?: AccountPlan;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionRenewsAt?: string | null;
  subscriptionCancelAtPeriodEnd?: boolean;
  billingInterval?: 'month' | 'year' | null;
  paymentProvider?: 'stripe' | 'admin' | null;
  selectedModelId?: CrustModelId;
  budgetTokensUsed?: number;
  budgetTokenCap?: number;
  pluginsEnabled?: UserPluginStates;
  imageQuota?: ImageQuotaInfo;
  freeTimeoutSeconds?: number;
  notificationSettings?: NotificationSettings;
  privacySettings?: PrivacySettings;
}

export type AppearanceMode = 'system' | 'light' | 'dark';
export type GlassIntensity = 'standard' | 'reduced';
export type MotionMode = 'system' | 'reduce' | 'off';
export type TextSizeMode = 'default' | 'large' | 'xlarge' | 'axl';
export type AccentColorId = 'terracotta' | 'cobalt' | 'pine' | 'graphite';

export type LanguageMode = 'auto' | 'english' | 'taglish';
export type ReplyLengthMode = 'short' | 'medium' | 'long';

export interface BakeryRuntimeConfig {
  BAKERY_NAME: string;
  ASSISTANT_NAME: string;
  ASSISTANT_TAGLINE: string;
  GREETING: string;
  LANGUAGE_MODE: LanguageMode;
  REPLY_LENGTH: ReplyLengthMode;
  SEARCH_ENABLED: boolean;
  TIP_CARD_ENABLED: boolean;
  TIP_NUMBER: string;
  TIP_QR_URL: string;
  PREORDER_ENABLED: boolean;
  LARGE_ORDER_THRESHOLD: number;
  SHOW_TODAY_UPDATE: boolean;
  TODAY_SPECIALS: string;
  TODAY_SOLD_OUT: string;
  ALLERGEN_INFO: string;
  PERSIST_CUSTOMER_MEMORY: boolean;
  MAIN_PHONE: string;
  ORDER_EMAIL: string;
  TIMEZONE: string;
  ADDRESS: string;
  MODEL_FAST: string;
  MODEL_FULL: string;
  MAX_OUTPUT_TOKENS: number;
  HISTORY_MESSAGES: number;
  DAILY_TOKEN_LIMIT: number;
  TOKEN_WARNING_AT: number;
  EXPORT_DESTINATION: string;
  SHOW_TYPING_INDICATOR: boolean;
  TIPS_ENABLED?: boolean;
  STAFF_PIN: string;
}

export type PublicBakeryConfig = Omit<BakeryRuntimeConfig, 'STAFF_PIN' | 'EXPORT_DESTINATION'> & {
  chatLocked?: boolean;
  hasStaffPin?: boolean;
  IMAGE_GENERATION_ENABLED?: boolean;
  PHOTO_UPLOAD_ENABLED?: boolean;
  MAX_PHOTO_MB?: number;
  MAX_PHOTOS_PER_MESSAGE?: number;
  TIPS_ENABLED?: boolean;
};

export type PreOrderStatus = 'Pending' | 'Change requested' | 'Confirmed';

export interface PreOrderRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  dateKey: string;
  items: string;
  quantity: string;
  pickupDateTime: string;
  customerName: string;
  contactNumber: string;
  specialNotes: string;
  rawOrderNote: string;
  status: PreOrderStatus;
}

export interface DailyMetrics {
  chats: number;
  preOrders: number;
  tipCardClicks: number;
}

export interface FailureLogEntry {
  id: string;
  timestamp: string;
  dateKey: string;
  reason: string;
  modelAttempted: string;
  userMessagePreview: string;
}

export interface LockEventEntry {
  id: string;
  timestamp: string;
  dateKey: string;
  action: 'locked' | 'unlocked';
  tokensUsed: number;
  reason: string;
}

export interface AdminTokenStatus {
  locked: boolean;
  warningReached: boolean;
  tokensUsedToday: number;
  dailyLimit: number;
  warningThreshold: number;
  unlockAtLabel: string;
  lockEvents: LockEventEntry[];
}

export interface ExportFailureEntry {
  id: string;
  timestamp: string;
  targetDateKey: string;
  attempt: number;
  reason: string;
}

export interface DailyExportStatus {
  lastExportAt: string | null;
  lastExportAtManila: string | null;
  lastExportDateKey: string | null;
  hasLatestExport: boolean;
  latestPreOrdersCount: number;
  latestFeedbackCount: number;
  latestPreOrdersFilename: string | null;
  latestFeedbackFilename: string | null;
  destinationConfigured: boolean;
  destinationLink: string | null;
  destinationWarning: string | null;
  lastError: string | null;
  failureLogs: ExportFailureEntry[];
  lastDriveSyncAtManila?: string | null;
  lastDriveFolderUrl?: string | null;
}

export type FeedbackRating = 'up' | 'neutral' | 'down';

export interface FeedbackEntry {
  id: string;
  rating: FeedbackRating;
  comment: string;
  timestamp: string;
  dateKey: string;
}

export type QuestionTopic =
  | 'baking help'
  | 'specials'
  | 'hours'
  | 'pre-orders'
  | 'complaints'
  | 'other';

export interface WeeklyTopQuestion {
  topic: QuestionTopic;
  question: string;
  count: number;
}

export interface WeeklyReport {
  weekKey: string;
  periodLabel: string;
  generatedAt: string;
  topQuestions: WeeklyTopQuestion[];
  unansweredQuestions: string[];
  preOrderSummary: {
    total: number;
    pending: number;
    confirmed: number;
    changedOrCancelled: number;
  };
  feedbackSummary: {
    up: number;
    neutral: number;
    down: number;
    latestComments: Array<{ rating: FeedbackRating; comment: string; dateKey: string }>;
  };
  tokenUsageSummary: {
    totalTokens: number;
    daysHitLimit: string[];
  };
  suggestedChanges: string[];
  summary: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
}

export interface DailySnapshot {
  dateKey: string;
  chatsStarted: number;
  preOrdersReceived: number;
  preOrdersPending: number;
  tipCardClicks: number;
  feedbackCounts: {
    up: number;
    neutral: number;
    down: number;
  };
  hourlyChats: number[];
  peakHourLabel: string;
  topItems: Array<{ item: string; count: number }>;
  lastUpdatedManila: string;
}

export type StaffRole = 'admin' | 'support';

export type TokenResetSchedule = 'manual' | 'daily' | 'weekly' | 'monthly';
export type TokenResetScope = 'all' | 'verified' | 'group';
export type TokenUsageOrder = 'bonus_first' | 'base_first';

export interface TokenManagementSettings {
  anonymousDefaultAllowance: number;
  verifiedDefaultAllowance: number;
  verifiedBonusTokens: number;
  bonusExpiryDays: number;
  usageOrder: TokenUsageOrder;
  resetSchedule: TokenResetSchedule;
  resetScope: TokenResetScope;
  selectedGroupEmails: string[];
  monthlyBudgetTokens: number;
  alertThresholdsPct: number[];
  lastGlobalResetAt: string | null;
  lastGlobalResetBy: string | null;
  nextScheduledResetAt: string | null;
  updatedAt: string;
  updatedBy: string;
}

export type TokenLedgerEventType =
  | 'grant'
  | 'deduction'
  | 'expiry'
  | 'hold'
  | 'review_approved'
  | 'review_rejected'
  | 'base_reset'
  | 'global_reset'
  | 'admin_override'
  | 'reset_blocked';

export interface TokenLedgerEntry {
  id: string;
  timestamp: string;
  userId: string;
  grantKey: string | null;
  eventType: TokenLedgerEventType;
  amount: number;
  bonusBalanceAfter: number;
  baseBalanceAfter: number;
  reason: string;
  actor?: string;
  previousTotalBalance?: number;
  newTotalBalance?: number;
  model?: string;
}

export interface TokenSettingsChangeDiff {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface TokenSettingsAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: StaffRole;
  changes: TokenSettingsChangeDiff[];
}

export interface TokenResetAttemptEntry {
  id: string;
  timestamp: string;
  actor: string;
  scope: TokenResetScope;
  isScheduled: boolean;
  confirmedRepeat: boolean;
  status: 'executed' | 'confirmed_repeat_executed' | 'blocked_24h_cooldown';
  changedCount: number;
  totalTokensAdded: number;
  skippedCount: number;
  note?: string;
}

export interface TokenResetSummary {
  ok: boolean;
  requiresConfirmation?: boolean;
  message: string;
  executedAt: string;
  actor: string;
  scope: TokenResetScope;
  changedCount: number;
  totalTokensAdded: number;
  skippedAccounts: Array<{ userId: string; email: string; reason: string }>;
  failedAccounts?: Array<{ userId: string; email: string; reason: string }>;
  rolledBackCount?: number;
  hoursSinceLastReset?: number;
  nextAllowedWithoutConfirmAt?: string;
}

export interface TokenResetPreview {
  scope: TokenResetScope;
  affectedCount: number;
  totalTokensToAdd: number;
  skippedCount: number;
  skippedPreview: Array<{ userId: string; email: string; reason: string }>;
  requires24hConfirmation: boolean;
  hoursSinceLastReset: number | null;
  nextAllowedWithoutConfirmAt: string | null;
}

export interface MonthlyBudgetStatus {
  monthKey: string;
  tokensUsedThisMonth: number;
  monthlyBudgetTokens: number;
  usagePct: number;
  triggeredThresholds: number[];
  nextThresholdPct: number | null;
  alerts: Array<{
    thresholdPct: number;
    triggeredAt: string;
    tokensUsed: number;
    budgetTokens: number;
  }>;
}

export interface AccountBalanceRow {
  userId: string;
  name: string;
  email: string;
  provider: 'password' | 'google';
  emailVerified: boolean;
  flaggedForReview: boolean;
  plan?: AccountPlan;
  selectedModelId?: CrustModelId;
  budgetTokensUsed?: number;
  budgetTokenCap?: number;
  balance: TokenBalanceInfo;
}

export interface TokenResetJob {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  actor: string;
  scope: TokenResetScope;
  totalAccounts: number;
  processedAccounts: number;
  changedCount: number;
  totalTokensAdded: number;
  skippedCount: number;
  failedCount: number;
  progressPct: number;
  startedAt: string;
  completedAt: string | null;
  summary: TokenResetSummary | null;
}

export interface HeldBonusGrantItem {
  grantKey: string;
  userId: string;
  email: string;
  totalTokens: number;
  grantedAt: string;
  flagReasons?: string[];
}

export interface HourlyGrantSummary {
  enabled: boolean;
  amountPerGrant: number;
  maxBalance: number;
  expiryHours: number;
  totalGrantedLast24h: number;
  accountsGrantedLast24h: number;
  grantCountLast24h: number;
  lastRunAt: string | null;
}

export type ScheduledJobName =
  | 'daily_export'
  | 'bonus_expiry'
  | 'token_reset'
  | 'hourly_token_grants'
  | 'photo_cleanup'
  | 'daily_backup'
  | 'daily_status_check';

export interface ScheduledJobRunEntry {
  id: string;
  jobName: ScheduledJobName;
  timezone: string;
  trigger: 'scheduled' | 'manual';
  startedAt: string;
  startedAtManila: string;
  endedAt: string;
  endedAtManila: string;
  durationMs: number;
  status: 'ok' | 'skipped' | 'error';
  result: string;
  error?: string;
}

export interface StorageHealthState {
  status: 'connected' | 'reconnecting' | 'degraded';
  reconnectAttempts: number;
  lastCheckedAt: string | null;
  lastRecoveredAt: string | null;
  lastError: string | null;
}

export interface CredentialExpiryNotice {
  name: string;
  expiresAt: string;
  daysRemaining: number;
  expired: boolean;
}

export interface DailyStatusCheckReport {
  id: string;
  dateKey: string;
  checkedAt: string;
  checkedAtManila: string;
  timezone: string;
  healthy: boolean;
  appOk: boolean;
  dbOk: boolean;
  jobsOk: boolean;
  issues: string[];
  uptimePct24h?: number;
  errorCount24h?: number;
  restartCount24h?: number;
  apiUsageSummary?: {
    tokensUsedToday: number;
    dailyTokenLimit: number;
    tokensUsedThisMonth: number;
    monthlyBudgetTokens: number;
  };
  expiringCredentials?: CredentialExpiryNotice[];
  deliveryStatus: 'sent' | 'logged_no_provider' | 'failed' | 'not_needed';
  recipient: string;
}

export interface OpsHealthSummary {
  timezone: string;
  healthCheckMinutes: number;
  memoryLimitMb: number;
  rssMb: number;
  heapUsedMb: number;
  uptimeSeconds: number;
  storage: StorageHealthState;
  apiKeys?: {
    gemini: 'ok' | 'missing' | 'expired';
    openai: 'ok' | 'missing' | 'expired' | 'missing_optional';
  };
  expiringCredentials?: CredentialExpiryNotice[];
  jobs: Record<ScheduledJobName, ScheduledJobRunEntry | null>;
  recentJobRuns: ScheduledJobRunEntry[];
  recentUptimeAlerts: Array<{
    timestamp: string;
    subject: string;
    detail: string;
    healthUrl?: string;
  }>;
  latestStatusCheck: DailyStatusCheckReport | null;
}

export interface AdminDashboardData {
  dateKey: string;
  adminEmail: string;
  staffRole: StaffRole;
  hasStaffPin: boolean;
  metrics: DailyMetrics;
  snapshot: DailySnapshot;
  preOrders: PreOrderRecord[];
  failureLogs: FailureLogEntry[];
  tokenStatus: AdminTokenStatus;
  tokenManagement: {
    settings: TokenManagementSettings;
    budgetStatus: MonthlyBudgetStatus;
    accounts: AccountBalanceRow[];
    heldBonusGrants?: HeldBonusGrantItem[];
    recentLedger: TokenLedgerEntry[];
    settingsAudit: TokenSettingsAuditEntry[];
    resetAttempts: TokenResetAttemptEntry[];
    hourlyGrantsSummary?: HourlyGrantSummary;
  };
  exportStatus: DailyExportStatus;
  weeklyReport: WeeklyReport;
  opsHealth?: OpsHealthSummary;
  config: BakeryRuntimeConfig;
}

export interface AppSettings {
  appearance: AppearanceMode;
  glassIntensity: GlassIntensity;
  motion: MotionMode;
  textSize: TextSizeMode;
  accentColor: AccentColorId;
  increaseContrast: boolean;
}


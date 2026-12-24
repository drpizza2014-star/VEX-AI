import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { AuthUser, SubscriptionStatus } from '../src/types/crust.ts';
import { hasProModelAccess } from '../src/lib/vexModels.ts';

export type BillingInterval = 'month' | 'year';

export interface SubscriptionUserRecord {
  id: string;
  email: string;
  name: string;
  provider: 'password' | 'google';
  emailVerified?: boolean;
  plan?: 'free' | 'budget' | 'pro';
  subscriptionStatus?: SubscriptionStatus;
  subscriptionRenewsAt?: string | null;
  subscriptionCancelAtPeriodEnd?: boolean;
  billingInterval?: BillingInterval | null;
  paymentProvider?: 'stripe' | 'admin' | null;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  updatedAt: string;
}

export interface SubscriptionServiceDeps {
  getAuthenticatedUser: (req: Request) => SubscriptionUserRecord | null;
  getStaffRoleForEmail: (email: string) => string | null;
  loadUsers: () => SubscriptionUserRecord[];
  saveUsersStrict: (users: SubscriptionUserRecord[]) => void;
  toPublicUser: (user: SubscriptionUserRecord) => AuthUser;
  resolveAppOrigin: (req: Request) => string;
}

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

interface StripeApiErrorPayload {
  error?: {
    message?: string;
    code?: string;
  };
}

interface StripeCheckoutSessionResponse extends StripeApiErrorPayload {
  id?: string;
  url?: string;
  status?: string;
  payment_status?: string;
  customer?: string | { id?: string };
  subscription?: string | { id?: string };
  client_reference_id?: string | null;
  metadata?: Record<string, string>;
}

interface StripeSubscriptionResponse extends StripeApiErrorPayload {
  id?: string;
  status?: string;
  customer?: string;
  current_period_end?: number;
  cancel_at_period_end?: boolean;
  metadata?: Record<string, string>;
  items?: {
    data?: Array<{
      price?: {
        recurring?: {
          interval?: string;
        };
      };
    }>;
  };
}

interface StripeWebhookEvent {
  id?: string;
  type?: string;
  data?: {
    object?: Record<string, unknown>;
  };
}

const STRIPE_API_BASE = 'https://api.stripe.com/v1';

function getStripeConfig() {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
  const monthlyPriceId = process.env.STRIPE_PRO_MONTHLY_PRICE_ID?.trim() || '';
  const yearlyPriceId = process.env.STRIPE_PRO_YEARLY_PRICE_ID?.trim() || '';

  const hasValidSecretKey =
    Boolean(secretKey) &&
    !secretKey.startsWith('MY_') &&
    !secretKey.startsWith('[') &&
    (secretKey.startsWith('sk_') || secretKey.startsWith('rk_'));

  const hasValidMonthly = Boolean(monthlyPriceId && monthlyPriceId.startsWith('price_'));
  const hasValidYearly = Boolean(yearlyPriceId && yearlyPriceId.startsWith('price_'));

  return {
    secretKey: hasValidSecretKey ? secretKey : '',
    webhookSecret,
    monthlyPriceId: hasValidMonthly ? monthlyPriceId : '',
    yearlyPriceId: hasValidYearly ? yearlyPriceId : '',
    configured: hasValidSecretKey && (hasValidMonthly || hasValidYearly),
  };
}

function normalizeStripeSubscriptionStatus(raw: unknown): SubscriptionStatus {
  if (raw === 'active' || raw === 'trialing' || raw === 'past_due' || raw === 'canceled') {
    return raw;
  }
  return 'inactive';
}

function extractStripeId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    return String((value as { id: string }).id).trim();
  }
  return '';
}

function verifyStripeWebhookSignature(
  rawBody: Buffer,
  sigHeader: string,
  webhookSecret: string
): boolean {
  if (!rawBody || !sigHeader || !webhookSecret) return false;
  const parts = sigHeader.split(',').map((s) => s.trim());
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestamp = val;
    else if (key === 'v1' && val) signatures.push(val);
  }

  if (!timestamp || signatures.length === 0) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;

  // Reject signatures older/newer than 5 minutes to protect against replay attacks
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - tsNum);
  if (ageSec > 300) return false;

  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  for (const candidateHex of signatures) {
    if (!/^[0-9a-f]+$/i.test(candidateHex) || candidateHex.length !== expectedHex.length) {
      continue;
    }
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    if (
      candidateBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}

async function stripeRequest<T extends StripeApiErrorPayload>(params: {
  secretKey: string;
  method: 'GET' | 'POST';
  path: string;
  form?: URLSearchParams;
}): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(`${STRIPE_API_BASE}${params.path}`, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.secretKey}`,
      ...(params.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    ...(params.form ? { body: params.form.toString() } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

export function createSubscriptionService(deps: SubscriptionServiceDeps) {
  const buildPlansCatalog = () => {
    const cfg = getStripeConfig();
    return {
      currency: 'PHP',
      checkoutConfigured: cfg.configured,
      monthlyAvailable: Boolean(cfg.secretKey && cfg.monthlyPriceId),
      yearlyAvailable: Boolean(cfg.secretKey && cfg.yearlyPriceId),
      plans: [
        {
          id: 'free' as const,
          name: 'VEX Free',
          tagline: 'Default model: VEX Flash for everyday answers and coding.',
          monthlyPriceLabel: '₱0',
          yearlyPriceLabel: '₱0',
          features: [
            'Default model: VEX Flash',
            'Basic AI access',
            '100,000 daily 3D Video Maker quota (resets 00:00 UTC+8)',
            'VEX Drive workspace files & previews',
          ],
          lockedFeatures: [
            'Cannot access VEX Intelligence',
            'Cannot access VEX Turbo',
          ],
        },
        {
          id: 'pro' as const,
          name: 'VEX Pro',
          badge: 'PRO',
          tagline: 'All premium AI models, higher 3D video generation quota, and priority access.',
          monthlyPriceLabel: '₱200',
          yearlyPriceLabel: '₱2,000',
          yearlySavingsLabel: 'Save ₱400',
          features: [
            'Access to VEX Flash',
            'Access to VEX Intelligence (PRO)',
            'Access to VEX Turbo (PRO)',
            'Expanded 3D Video Maker generation quota',
            'Higher usage limits',
            'Priority access',
          ],
        },
      ],
    };
  };

  const buildStatusPayload = (user: SubscriptionUserRecord | null) => {
    const cfg = getStripeConfig();
    const role = user ? deps.getStaffRoleForEmail(user.email) : null;
    const activePro = user
      ? hasProModelAccess({
          plan: user.plan,
          role,
          emailVerified: user.emailVerified,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionRenewsAt: user.subscriptionRenewsAt,
        })
      : false;

    const status: SubscriptionStatus = user?.subscriptionStatus
      ? user.subscriptionStatus
      : user?.plan === 'pro'
      ? 'active'
      : 'inactive';

    return {
      authenticated: Boolean(user),
      plan: user?.plan === 'pro' ? 'pro' : user?.plan === 'budget' ? 'budget' : 'free',
      hasProAccess: activePro,
      subscriptionStatus: status,
      subscriptionRenewsAt: user?.subscriptionRenewsAt ?? null,
      subscriptionCancelAtPeriodEnd: Boolean(user?.subscriptionCancelAtPeriodEnd),
      billingInterval: user?.billingInterval ?? null,
      paymentProvider: user?.paymentProvider ?? (user?.plan === 'pro' ? 'admin' : null),
      checkoutConfigured: cfg.configured,
      portalConfigured: Boolean(cfg.secretKey && user?.stripeCustomerId),
      monthlyAvailable: Boolean(cfg.secretKey && cfg.monthlyPriceId),
      yearlyAvailable: Boolean(cfg.secretKey && cfg.yearlyPriceId),
      user: user ? deps.toPublicUser(user) : null,
    };
  };

  const applyVerifiedStripeSubscriptionToUser = (params: {
    userId?: string;
    customerId?: string;
    subscriptionId?: string;
    status: SubscriptionStatus;
    renewsAtIso: string | null;
    cancelAtPeriodEnd: boolean;
    billingInterval: BillingInterval | null;
  }): SubscriptionUserRecord | null => {
    const users = deps.loadUsers();
    const idx = users.findIndex(
      (u) =>
        (params.userId && u.id === params.userId) ||
        (params.subscriptionId && u.stripeSubscriptionId === params.subscriptionId) ||
        (params.customerId && u.stripeCustomerId === params.customerId)
    );
    if (idx === -1) return null;

    const current = users[idx];
    const shouldBePro = params.status === 'active' || params.status === 'trialing';
    const nextPlan: 'free' | 'pro' = shouldBePro ? 'pro' : 'free';
    const nextSelectedModelId =
      nextPlan === 'pro'
        ? (current as SubscriptionUserRecord & { selectedModelId?: string }).selectedModelId
        : 'crust-nova-free';

    const updated: SubscriptionUserRecord & { selectedModelId?: string } = {
      ...current,
      plan: nextPlan,
      ...(nextSelectedModelId ? { selectedModelId: nextSelectedModelId } : {}),
      subscriptionStatus: params.status,
      subscriptionRenewsAt: params.renewsAtIso,
      subscriptionCancelAtPeriodEnd: params.cancelAtPeriodEnd,
      billingInterval: params.billingInterval ?? current.billingInterval ?? null,
      paymentProvider: 'stripe',
      stripeCustomerId: params.customerId || current.stripeCustomerId,
      stripeSubscriptionId: params.subscriptionId || current.stripeSubscriptionId,
      updatedAt: new Date().toISOString(),
    };

    users[idx] = updated;
    deps.saveUsersStrict(users);
    return updated;
  };

  const registerRoutes = (app: Express): void => {
    app.get('/api/subscription/plans', (_req: Request, res: Response) => {
      res.json(buildPlansCatalog());
    });

    app.get('/api/subscription/status', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      res.json(buildStatusPayload(user));
    });

    app.post('/api/subscription/checkout', async (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      if (!user) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          error: 'Sign in with a verified account before upgrading to VEX Pro.',
        });
        return;
      }
      if (user.emailVerified === false) {
        res.status(403).json({
          code: 'VERIFICATION_REQUIRED',
          error: 'Verify your email address before subscribing to VEX Pro.',
        });
        return;
      }

      const body = (req.body || {}) as { interval?: unknown };
      const interval: BillingInterval = body.interval === 'year' ? 'year' : 'month';
      const cfg = getStripeConfig();
      const priceId = interval === 'year' ? cfg.yearlyPriceId || cfg.monthlyPriceId : cfg.monthlyPriceId || cfg.yearlyPriceId;

      if (!cfg.secretKey || !priceId) {
        res.status(503).json({
          code: 'BILLING_NOT_CONFIGURED',
          error:
            'Live billing is not configured yet on this server. Add Stripe credentials (STRIPE_SECRET_KEY and Pro price IDs) to accept verified payments.',
        });
        return;
      }

      const origin = deps.resolveAppOrigin(req).replace(/\/+$/, '');
      const form = new URLSearchParams();
      form.set('mode', 'subscription');
      form.set('success_url', `${origin}/pro?pro_checkout=success&session_id={CHECKOUT_SESSION_ID}`);
      form.set('cancel_url', `${origin}/pro?pro_checkout=cancelled`);
      form.set('line_items[0][price]', priceId);
      form.set('line_items[0][quantity]', '1');
      form.set('client_reference_id', user.id);
      form.set('metadata[userId]', user.id);
      form.set('metadata[interval]', interval);
      form.set('subscription_data[metadata][userId]', user.id);
      form.set('subscription_data[metadata][interval]', interval);
      if (user.stripeCustomerId) {
        form.set('customer', user.stripeCustomerId);
      } else if (user.email) {
        form.set('customer_email', user.email);
      }

      try {
        const result = await stripeRequest<StripeCheckoutSessionResponse>({
          secretKey: cfg.secretKey,
          method: 'POST',
          path: '/checkout/sessions',
          form,
        });
        if (!result.ok || !result.data.url || !result.data.id) {
          res.status(502).json({
            code: 'STRIPE_CHECKOUT_FAILED',
            error:
              result.data.error?.message ||
              'Could not create a Stripe Checkout session right now.',
          });
          return;
        }
        res.json({
          ok: true,
          checkoutUrl: result.data.url,
          sessionId: result.data.id,
        });
      } catch (err) {
        console.error('[VEX Pro Checkout Error]', err);
        res.status(502).json({
          code: 'STRIPE_CHECKOUT_ERROR',
          error: 'Could not reach the payment gateway right now.',
        });
      }
    });

    app.post('/api/subscription/verify-session', async (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      if (!user) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          error: 'Sign in required to verify your subscription.',
        });
        return;
      }

      const body = (req.body || {}) as { sessionId?: unknown };
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      if (!/^cs_[a-zA-Z0-9_]{8,140}$/.test(sessionId)) {
        res.status(400).json({
          code: 'INVALID_SESSION_ID',
          error: 'Invalid checkout session identifier.',
        });
        return;
      }

      const cfg = getStripeConfig();
      if (!cfg.secretKey) {
        res.status(503).json({
          code: 'BILLING_NOT_CONFIGURED',
          error: 'Billing verification is not configured on this server.',
        });
        return;
      }

      try {
        const sessionRes = await stripeRequest<StripeCheckoutSessionResponse>({
          secretKey: cfg.secretKey,
          method: 'GET',
          path: `/checkout/sessions/${encodeURIComponent(sessionId)}`,
        });

        if (!sessionRes.ok) {
          res.status(400).json({
            code: 'SESSION_LOOKUP_FAILED',
            error: sessionRes.data.error?.message || 'Unable to verify checkout session.',
          });
          return;
        }

        const session = sessionRes.data;
        const ownerMatch =
          session.client_reference_id === user.id ||
          session.metadata?.userId === user.id;
        if (!ownerMatch) {
          res.status(403).json({
            code: 'SESSION_OWNER_MISMATCH',
            error: 'This payment session belongs to a different account.',
          });
          return;
        }

        if (session.payment_status !== 'paid' && session.status !== 'complete') {
          res.status(402).json({
            code: 'PAYMENT_NOT_COMPLETED',
            error: 'Payment has not completed yet. Pro access cannot be granted until payment succeeds.',
          });
          return;
        }

        const customerId = extractStripeId(session.customer);
        const subscriptionId = extractStripeId(session.subscription);
        let status: SubscriptionStatus = 'active';
        let renewsAtIso: string | null = null;
        let cancelAtPeriodEnd = false;
        let interval: BillingInterval | null =
          session.metadata?.interval === 'year' ? 'year' : 'month';

        if (subscriptionId) {
          const subRes = await stripeRequest<StripeSubscriptionResponse>({
            secretKey: cfg.secretKey,
            method: 'GET',
            path: `/subscriptions/${encodeURIComponent(subscriptionId)}`,
          });
          if (subRes.ok) {
            status = normalizeStripeSubscriptionStatus(subRes.data.status);
            if (typeof subRes.data.current_period_end === 'number') {
              renewsAtIso = new Date(subRes.data.current_period_end * 1000).toISOString();
            }
            cancelAtPeriodEnd = Boolean(subRes.data.cancel_at_period_end);
            const recurringInterval = subRes.data.items?.data?.[0]?.price?.recurring?.interval;
            if (recurringInterval === 'year' || recurringInterval === 'month') {
              interval = recurringInterval;
            }
          }
        }

        if (status !== 'active' && status !== 'trialing') {
          res.status(402).json({
            code: 'SUBSCRIPTION_NOT_ACTIVE',
            error: `Subscription status is "${status}". An active paid subscription is required.`,
          });
          return;
        }

        const updatedUser = applyVerifiedStripeSubscriptionToUser({
          userId: user.id,
          customerId,
          subscriptionId,
          status,
          renewsAtIso,
          cancelAtPeriodEnd,
          billingInterval: interval,
        });

        if (!updatedUser) {
          res.status(404).json({ error: 'Account record not found.' });
          return;
        }

        res.json({
          ok: true,
          ...buildStatusPayload(updatedUser),
        });
      } catch (err) {
        console.error('[VEX Pro Verify Error]', err);
        res.status(502).json({
          code: 'VERIFY_ERROR',
          error: 'Could not verify checkout payment with Stripe.',
        });
      }
    });

    app.post('/api/subscription/portal', async (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      if (!user) {
        res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
        return;
      }

      const cfg = getStripeConfig();
      if (!cfg.secretKey || !user.stripeCustomerId) {
        res.status(400).json({
          code: 'PORTAL_UNAVAILABLE',
          error: 'No verified Stripe billing profile exists on this account yet.',
        });
        return;
      }

      const origin = deps.resolveAppOrigin(req).replace(/\/+$/, '');
      const form = new URLSearchParams();
      form.set('customer', user.stripeCustomerId);
      form.set('return_url', `${origin}/pro`);

      try {
        const portalRes = await stripeRequest<{ url?: string } & StripeApiErrorPayload>({
          secretKey: cfg.secretKey,
          method: 'POST',
          path: '/billing_portal/sessions',
          form,
        });
        if (!portalRes.ok || !portalRes.data.url) {
          res.status(502).json({
            code: 'PORTAL_FAILED',
            error: portalRes.data.error?.message || 'Unable to open billing portal.',
          });
          return;
        }
        res.json({ ok: true, portalUrl: portalRes.data.url });
      } catch (err) {
        console.error('[VEX Pro Portal Error]', err);
        res.status(502).json({ error: 'Could not contact billing portal right now.' });
      }
    });

    app.post('/api/subscription/webhook', async (req: RawBodyRequest, res: Response) => {
      const cfg = getStripeConfig();
      const sigHeader =
        typeof req.headers['stripe-signature'] === 'string'
          ? req.headers['stripe-signature']
          : '';
      const rawBody = req.rawBody;

      if (!cfg.webhookSecret || !rawBody || !verifyStripeWebhookSignature(rawBody, sigHeader, cfg.webhookSecret)) {
        res.status(400).json({ error: 'Invalid webhook signature.' });
        return;
      }

      let event: StripeWebhookEvent;
      try {
        event = JSON.parse(rawBody.toString('utf8')) as StripeWebhookEvent;
      } catch {
        res.status(400).json({ error: 'Malformed webhook payload.' });
        return;
      }

      const obj = event.data?.object ?? {};
      const eventType = event.type || '';

      try {
        if (eventType === 'checkout.session.completed') {
          const paymentStatus = String(obj.payment_status ?? '');
          if (paymentStatus === 'paid') {
            const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
            const userId = String(obj.client_reference_id ?? metadata.userId ?? '').trim();
            const customerId = extractStripeId(obj.customer);
            const subscriptionId = extractStripeId(obj.subscription);
            let renewsAtIso: string | null = null;
            let status: SubscriptionStatus = 'active';
            let cancelAtPeriodEnd = false;
            let billingInterval: BillingInterval | null =
              metadata.interval === 'year' ? 'year' : 'month';

            if (cfg.secretKey && subscriptionId) {
              const subRes = await stripeRequest<StripeSubscriptionResponse>({
                secretKey: cfg.secretKey,
                method: 'GET',
                path: `/subscriptions/${encodeURIComponent(subscriptionId)}`,
              });
              if (subRes.ok) {
                status = normalizeStripeSubscriptionStatus(subRes.data.status);
                if (typeof subRes.data.current_period_end === 'number') {
                  renewsAtIso = new Date(subRes.data.current_period_end * 1000).toISOString();
                }
                cancelAtPeriodEnd = Boolean(subRes.data.cancel_at_period_end);
                const recInt = subRes.data.items?.data?.[0]?.price?.recurring?.interval;
                if (recInt === 'year' || recInt === 'month') billingInterval = recInt;
              }
            }

            if (userId || customerId || subscriptionId) {
              applyVerifiedStripeSubscriptionToUser({
                userId: userId || undefined,
                customerId: customerId || undefined,
                subscriptionId: subscriptionId || undefined,
                status,
                renewsAtIso,
                cancelAtPeriodEnd,
                billingInterval,
              });
            }
          }
        } else if (
          eventType === 'customer.subscription.updated' ||
          eventType === 'customer.subscription.deleted'
        ) {
          const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
          const subscriptionId = extractStripeId(obj.id);
          const customerId = extractStripeId(obj.customer);
          const status =
            eventType === 'customer.subscription.deleted'
              ? 'canceled'
              : normalizeStripeSubscriptionStatus(obj.status);
          const periodEnd = typeof obj.current_period_end === 'number' ? obj.current_period_end : null;
          const renewsAtIso = periodEnd ? new Date(periodEnd * 1000).toISOString() : null;
          const cancelAtPeriodEnd = Boolean(obj.cancel_at_period_end);

          applyVerifiedStripeSubscriptionToUser({
            userId: metadata.userId || undefined,
            customerId: customerId || undefined,
            subscriptionId: subscriptionId || undefined,
            status,
            renewsAtIso,
            cancelAtPeriodEnd,
            billingInterval: metadata.interval === 'year' ? 'year' : null,
          });
        } else if (eventType === 'invoice.payment_failed') {
          const customerId = extractStripeId(obj.customer);
          const subscriptionId = extractStripeId(obj.subscription);
          if (customerId || subscriptionId) {
            applyVerifiedStripeSubscriptionToUser({
              customerId: customerId || undefined,
              subscriptionId: subscriptionId || undefined,
              status: 'past_due',
              renewsAtIso: null,
              cancelAtPeriodEnd: false,
              billingInterval: null,
            });
          }
        }
      } catch (err) {
        console.error('[VEX Pro Webhook Processing Error]', err);
      }

      res.json({ received: true });
    });
  };

  return {
    registerRoutes,
    buildStatusPayload,
  };
}

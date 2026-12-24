import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSettings } from '../context/SettingsContext.tsx';
import {
  clearGmailSignupAccessToken,
  formatFirebaseAuthError,
  getGmailSignupAccessToken,
  isGoogleAuthInFlight,
  signInWithGoogleIdentity,
  signInWithGoogleSignup,
} from '../lib/firebase.ts';
import { getOrCreateDeviceId } from '../lib/deviceId.ts';
import {
  apiUrl,
  areBrowserCookiesBlocked,
  crustAuthHeaders,
  getHostedAppUrl,
  isLocalFileContext,
  shouldShowOpenInBrowserLink,
} from '../lib/runtimeOrigin.ts';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
} from '../motion/motionTokens.ts';
import type { AuthUser, TokenBalanceInfo } from '../types/crust.ts';

export type AuthModalMode = 'signup' | 'login' | 'reset';
type SignupStep = 'choose' | 'verify_google_code';

export interface PendingGoogleSignupChallenge {
  challengeId: string;
  email: string;
  resendCooldownSeconds?: number;
  resendsRemaining?: number | null;
}

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  initialRedirectError?: string | null;
  initialExistingAccountEmail?: string | null;
  initialGoogleSignupChallenge?: PendingGoogleSignupChallenge | null;
  onClose: () => void;
  onAuthSuccess: (
    user: AuthUser,
    token: string,
    cookieSet?: boolean,
    balance?: TokenBalanceInfo | null
  ) => void;
}

interface FormFieldErrors {
  email?: string;
  password?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_BOX_COUNT = 6;
const EMPTY_DIGITS = Array.from({ length: CODE_BOX_COUNT }, () => '');

async function parseAuthJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function trackSignupEvent(step: string): void {
  try {
    void fetch(apiUrl('/api/analytics/signup-event'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal analytics tracking
  }
}

function getInlineEmailError(rawEmail: string): string | undefined {
  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return 'Enter your email address (for example, you@example.com).';
  }
  if (!trimmed.includes('@')) {
    return 'Add an @ symbol and domain (like you@example.com).';
  }
  if (!EMAIL_PATTERN.test(trimmed)) {
    return 'Check the domain after @ so it looks like you@example.com.';
  }
  if (trimmed.length > 160) {
    return 'Use a shorter email address (160 characters or fewer).';
  }
  return undefined;
}

function getInlinePasswordError(rawPassword: string, isSignup: boolean): string | undefined {
  if (!rawPassword) {
    return isSignup
      ? 'Create a password with at least 8 characters.'
      : 'Enter your password to sign in.';
  }
  if (isSignup && rawPassword.length < 8) {
    const needed = 8 - rawPassword.length;
    return `Add ${needed} more character${needed === 1 ? '' : 's'} (at least 8 total).`;
  }
  if (rawPassword.length > 128) {
    return 'Keep your password under 128 characters.';
  }
  return undefined;
}

function getPasswordStrengthHint(rawPassword: string): {
  label: string;
  toneClass: string;
  barWidth: string;
  barClass: string;
} {
  if (!rawPassword) {
    return {
      label: 'Use at least 8 characters (letters, spaces, or symbols all work).',
      toneClass: 'text-[#52525B] dark:text-[#A1A1AA]',
      barWidth: 'w-0',
      barClass: 'bg-[#E4E4E7]',
    };
  }
  if (rawPassword.length < 8) {
    return {
      label: `Weak · ${8 - rawPassword.length} more character${8 - rawPassword.length === 1 ? '' : 's'} needed`,
      toneClass: 'text-[#962B27] dark:text-[#F2B8B5]',
      barWidth: 'w-1/4',
      barClass: 'bg-[#962B27]',
    };
  }
  const hasLower = /[a-z]/.test(rawPassword);
  const hasUpper = /[A-Z]/.test(rawPassword);
  const hasDigit = /\d/.test(rawPassword);
  const hasExtra = /[^a-zA-Z0-9]/.test(rawPassword);
  const variety = [hasLower, hasUpper, hasDigit, hasExtra].filter(Boolean).length;

  if (rawPassword.length >= 14 || (rawPassword.length >= 10 && variety >= 3)) {
    return {
      label: 'Strong password',
      toneClass: 'text-[#C86A4B] dark:text-[#D97757]',
      barWidth: 'w-full',
      barClass: 'bg-[#D97757]',
    };
  }
  if (rawPassword.length >= 10 || variety >= 2) {
    return {
      label: 'Good password',
      toneClass: 'text-[#5C5B55] dark:text-[#A5A49F]',
      barWidth: 'w-3/4',
      barClass: 'bg-[#A5A49F]',
    };
  }
  return {
    label: 'Fair · A slightly longer phrase makes it stronger',
    toneClass: 'text-[#7C5A10] dark:text-[#E5C07B]',
    barWidth: 'w-1/2',
    barClass: 'bg-[#B5892A]',
  };
}

function GoogleLogoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.38l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.62l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77Z"
      />
    </svg>
  );
}

export function AuthModal({
  open,
  initialMode = 'signup',
  initialRedirectError = null,
  initialExistingAccountEmail = null,
  initialGoogleSignupChallenge = null,
  onClose,
  onAuthSuccess,
}: AuthModalProps) {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';
  const microTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_MICRO
      : REDUCED_MOTION_TRANSITION;

  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [signupStep, setSignupStep] = useState<SignupStep>('choose');
  const [emailSignupExpanded, setEmailSignupExpanded] = useState(false);
  const [googleSupported, setGoogleSupported] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  // Verified Gmail code challenge state (plaintext code is never generated, stored, or logged on client)
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [pendingGmail, setPendingGmail] = useState('');
  const [codeDigits, setCodeDigits] = useState<string[]>(EMPTY_DIGITS);
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [resendsRemaining, setResendsRemaining] = useState<number | null>(null);
  const [codeErrorCanResend, setCodeErrorCanResend] = useState(false);
  const [hourlyLimitReached, setHourlyLimitReached] = useState(false);

  const [serverError, setServerError] = useState<string | null>(null);
  const [existingAccountEmail, setExistingAccountEmail] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [cookieFallbackOpen, setCookieFallbackOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const completedInModalRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch(apiUrl('/api/auth/providers'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { google?: boolean } | null) => {
        if (!active || !data) return;
        const supported = Boolean(data.google);
        setGoogleSupported(supported);
        if (!supported) {
          setEmailSignupExpanded(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    completedInModalRef.current = false;
    setMode(initialMode);
    setEmailSignupExpanded(initialMode !== 'signup');
    setFieldErrors({});
    setTouched({ email: false, password: false });
    if (initialGoogleSignupChallenge && initialMode === 'signup') {
      setSignupStep('verify_google_code');
      setChallengeId(initialGoogleSignupChallenge.challengeId);
      setPendingGmail(initialGoogleSignupChallenge.email);
      setResendSecondsLeft(initialGoogleSignupChallenge.resendCooldownSeconds ?? 30);
      setResendsRemaining(
        typeof initialGoogleSignupChallenge.resendsRemaining === 'number'
          ? initialGoogleSignupChallenge.resendsRemaining
          : null
      );
    } else {
      setSignupStep('choose');
      setChallengeId(null);
      setPendingGmail('');
      setResendSecondsLeft(0);
      setResendsRemaining(null);
    }
    setCodeDigits(EMPTY_DIGITS);
    setCodeErrorCanResend(false);
    setHourlyLimitReached(false);
    setServerError(initialRedirectError ?? null);
    setExistingAccountEmail(initialExistingAccountEmail ?? null);
    setSuccessMessage(null);
    setCookieFallbackOpen(areBrowserCookiesBlocked() || isLocalFileContext());
    setShowPassword(false);
    trackSignupEvent('modal_opened');
  }, [
    open,
    initialMode,
    initialRedirectError,
    initialExistingAccountEmail,
    initialGoogleSignupChallenge,
  ]);

  useEffect(() => {
    if (!open || resendSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setResendSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, resendSecondsLeft]);

  useEffect(() => {
    if (!open || signupStep !== 'verify_google_code') return;
    const focusTimer = window.setTimeout(() => {
      digitRefs.current[0]?.focus();
    }, 60);
    return () => window.clearTimeout(focusTimer);
  }, [open, signupStep]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !isGoogleLoading && !isResending) {
        if (!completedInModalRef.current) {
          trackSignupEvent('modal_abandoned');
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isSubmitting, isGoogleLoading, isResending, onClose]);

  const handleRequestClose = () => {
    if (isSubmitting || isGoogleLoading || isResending) return;
    if (!completedInModalRef.current) {
      trackSignupEvent('modal_abandoned');
    }
    onClose();
  };

  const switchMode = (nextMode: AuthModalMode, prefillEmail?: string) => {
    setMode(nextMode);
    setSignupStep('choose');
    setEmailSignupExpanded(nextMode !== 'signup');
    if (typeof prefillEmail === 'string' && prefillEmail.trim()) {
      setEmail(prefillEmail.trim());
    }
    // Never clear email or password unexpectedly if user already typed them
    setFieldErrors({});
    setTouched({ email: false, password: false });
    setChallengeId(null);
    setCodeDigits(EMPTY_DIGITS);
    setServerError(null);
    setExistingAccountEmail(null);
    setSuccessMessage(null);
    setCodeErrorCanResend(false);
    if (nextMode === 'login') trackSignupEvent('login_switched');
    if (nextMode === 'reset') trackSignupEvent('reset_switched');
  };

  const handleEmailChange = (value: string) => {
    setEmail(value);
    setExistingAccountEmail(null);
    if (touched.email || value.includes('@') || value.length >= 4) {
      setFieldErrors((prev) => ({
        ...prev,
        email: getInlineEmailError(value),
      }));
    }
  };

  const handlePasswordChange = (value: string) => {
    setPassword(value);
    if (touched.password || value.length > 0) {
      setFieldErrors((prev) => ({
        ...prev,
        password: getInlinePasswordError(value, mode === 'signup'),
      }));
    }
  };

  const validateEmailPasswordForm = (): boolean => {
    const errors: FormFieldErrors = {};
    const emailErr = getInlineEmailError(email);
    if (emailErr) errors.email = emailErr;

    if (mode === 'signup' || mode === 'login') {
      const passwordErr = getInlinePasswordError(password, mode === 'signup');
      if (passwordErr) errors.password = passwordErr;
    }

    setTouched({ email: true, password: mode !== 'reset' });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      trackSignupEvent('email_validation_failed');
      return false;
    }
    return true;
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setExistingAccountEmail(null);
    setSuccessMessage(null);

    if (!validateEmailPasswordForm()) return;

    setIsSubmitting(true);
    try {
      if (mode === 'signup') {
        const res = await fetch(apiUrl('/api/auth/signup'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'X-Device-Id': getOrCreateDeviceId(),
          }),
          body: JSON.stringify({
            email: email.trim(),
            password,
            rememberMe,
          }),
        });
        const data = await parseAuthJsonSafe<{
          ok?: boolean;
          code?: string;
          message?: string;
          error?: string;
          cookieSet?: boolean;
          token?: string;
          user?: AuthUser;
          balance?: TokenBalanceInfo;
        }>(res);
        if (!res.ok || !data?.ok || !data.user || !data.token) {
          if (res.status === 409 || data?.code === 'EMAIL_EXISTS') {
            trackSignupEvent('email_existing_conflict');
            setExistingAccountEmail(email.trim());
          }
          setServerError(
            data?.error ||
              (res.status >= 500
                ? `Server is temporarily unavailable (HTTP ${res.status}). Please retry in a few seconds.`
                : 'Could not create your account right now. Your inputs are saved—try again.')
          );
          return;
        }
        if (data.cookieSet === false && areBrowserCookiesBlocked()) {
          setCookieFallbackOpen(true);
        }
        completedInModalRef.current = true;
        trackSignupEvent('email_signup_created');
        setSuccessMessage(data.message || 'Account created! Verify your email anytime from Settings.');
        onAuthSuccess(data.user, data.token, data.cookieSet, data.balance ?? null);
      } else if (mode === 'login') {
        const res = await fetch(apiUrl('/api/auth/login'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'X-Device-Id': getOrCreateDeviceId(),
          }),
          body: JSON.stringify({
            email: email.trim(),
            password,
            rememberMe,
          }),
        });
        const data = await parseAuthJsonSafe<{
          ok?: boolean;
          message?: string;
          error?: string;
          cookieSet?: boolean;
          token?: string;
          user?: AuthUser;
          balance?: TokenBalanceInfo;
        }>(res);
        if (!res.ok || !data?.ok || !data.user || !data.token) {
          setServerError(
            data?.error ||
              (res.status >= 500
                ? `Server is temporarily unavailable (HTTP ${res.status}). Please retry in a few seconds.`
                : 'Incorrect email or password. Check your entries and try again.')
          );
          return;
        }
        if (data.cookieSet === false && areBrowserCookiesBlocked()) {
          setCookieFallbackOpen(true);
        }
        completedInModalRef.current = true;
        onAuthSuccess(data.user, data.token, data.cookieSet, data.balance ?? null);
      } else {
        const res = await fetch(apiUrl('/api/auth/reset-password'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            email: email.trim(),
          }),
        });
        const data = await parseAuthJsonSafe<{
          ok?: boolean;
          message?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data?.ok) {
          setServerError(
            data?.error || 'Unable to send password reset instructions right now.'
          );
          return;
        }
        setSuccessMessage(
          data.message ||
            'If an account matches that email, password reset instructions have been prepared.'
        );
      }
    } catch {
      setServerError('Network error while connecting. Your inputs are saved—please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleContinue = async () => {
    if (isGoogleLoading || isGoogleAuthInFlight()) {
      return;
    }
    setServerError(null);
    setExistingAccountEmail(null);
    setSuccessMessage(null);
    setCodeErrorCanResend(false);

    if (isLocalFileContext()) {
      setCookieFallbackOpen(true);
      setServerError(
        'Google sign-in requires a hosted HTTPS link and cannot run from a downloaded local file. Open the hosted app in your browser to continue.'
      );
      return;
    }

    setIsGoogleLoading(true);
    if (mode === 'signup') {
      trackSignupEvent('google_started');
    }

    let redirectedToGoogle = false;
    try {
      if (mode === 'signup') {
        const authOutcome = await signInWithGoogleSignup();
        if (authOutcome.redirected) {
          redirectedToGoogle = true;
          return;
        }
        const { idToken, accessToken } = authOutcome;
        if (!idToken) {
          setServerError('Google sign-in did not return an identity token. Please try again.');
          return;
        }
        const res = await fetch(apiUrl('/api/auth/google/start-signup'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'X-Device-Id': getOrCreateDeviceId(),
          }),
          body: JSON.stringify({ idToken, accessToken: accessToken ?? '' }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          code?: string;
          email?: string;
          challengeId?: string;
          resendCooldownSeconds?: number;
          retryAfterSeconds?: number;
          resendsRemaining?: number;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.challengeId || !data.email) {
          if (res.status === 409 || data.code === 'EMAIL_EXISTS') {
            trackSignupEvent('email_existing_conflict');
            setExistingAccountEmail(data.email || '');
          }
          if (data.code === 'HOURLY_LIMIT') {
            setHourlyLimitReached(true);
          }
          if (typeof data.retryAfterSeconds === 'number') {
            setResendSecondsLeft(data.retryAfterSeconds);
          }
          setServerError(
            data.error || 'Could not start Gmail verification right now. Please try again.'
          );
          return;
        }

        trackSignupEvent('google_code_sent');
        setChallengeId(data.challengeId);
        setPendingGmail(data.email);
        setCodeDigits(EMPTY_DIGITS);
        setResendSecondsLeft(data.resendCooldownSeconds ?? 30);
        setResendsRemaining(
          typeof data.resendsRemaining === 'number' ? data.resendsRemaining : null
        );
        setHourlyLimitReached(false);
        setSignupStep('verify_google_code');
      } else {
        const authOutcome = await signInWithGoogleIdentity({ rememberMe });
        if (authOutcome.redirected) {
          redirectedToGoogle = true;
          return;
        }
        const { idToken } = authOutcome;
        if (!idToken) {
          setServerError('Google sign-in did not return an identity token. Please try again.');
          return;
        }
        const res = await fetch(apiUrl('/api/auth/google'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'X-Device-Id': getOrCreateDeviceId(),
          }),
          body: JSON.stringify({ idToken, rememberMe }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          message?: string;
          error?: string;
          cookieSet?: boolean;
          token?: string;
          user?: AuthUser;
          balance?: TokenBalanceInfo;
        };
        if (!res.ok || !data.ok || !data.user || !data.token) {
          setServerError(
            data.error || 'Google sign-in could not be verified. Please try again.'
          );
          return;
        }
        if (data.cookieSet === false && areBrowserCookiesBlocked()) {
          setCookieFallbackOpen(true);
        }
        completedInModalRef.current = true;
        onAuthSuccess(data.user, data.token, data.cookieSet, data.balance ?? null);
      }
    } catch (err: unknown) {
      const formatted = formatFirebaseAuthError(err);
      setCookieFallbackOpen(formatted.showCookieHelp);
      setServerError(formatted.userMessage);
    } finally {
      if (!redirectedToGoogle) {
        setIsGoogleLoading(false);
      }
    }
  };

  const applyDigitsFromIndex = (startIndex: number, rawText: string) => {
    const incoming = rawText.replace(/\D/g, '');
    if (!incoming) return;

    setServerError(null);
    setCodeErrorCanResend(false);

    setCodeDigits((prev) => {
      const next = [...prev];
      const origin = incoming.length >= CODE_BOX_COUNT ? 0 : startIndex;
      for (let offset = 0; offset < incoming.length && origin + offset < CODE_BOX_COUNT; offset++) {
        next[origin + offset] = incoming[offset];
      }
      const focusTarget = Math.min(CODE_BOX_COUNT - 1, origin + incoming.length);
      window.requestAnimationFrame(() => {
        digitRefs.current[focusTarget]?.focus();
        digitRefs.current[focusTarget]?.select();
      });
      return next;
    });
  };

  const handleDigitInput = (index: number, rawValue: string) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setCodeDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      applyDigitsFromIndex(index, cleaned);
      return;
    }

    setServerError(null);
    setCodeErrorCanResend(false);
    setCodeDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });

    if (index < CODE_BOX_COUNT - 1) {
      digitRefs.current[index + 1]?.focus();
      digitRefs.current[index + 1]?.select();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (codeDigits[index]) {
        setCodeDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        e.preventDefault();
        setCodeDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        digitRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      digitRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < CODE_BOX_COUNT - 1) {
      e.preventDefault();
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const digits = pasted.replace(/\D/g, '');
    if (!digits) return;
    e.preventDefault();
    applyDigitsFromIndex(index, digits);
  };

  const handleVerifyCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId) {
      setServerError('Verification session expired. Request a new code below.');
      setCodeErrorCanResend(true);
      return;
    }

    const joinedCode = codeDigits.join('');
    if (joinedCode.length < CODE_BOX_COUNT) {
      setServerError('Enter all 6 digits from your Gmail inbox.');
      const firstEmpty = codeDigits.findIndex((d) => !d);
      digitRefs.current[firstEmpty >= 0 ? firstEmpty : 0]?.focus();
      return;
    }

    setServerError(null);
    setCodeErrorCanResend(false);
    setIsSubmitting(true);

    try {
      const res = await fetch(apiUrl('/api/auth/google/verify-signup'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          'X-Device-Id': getOrCreateDeviceId(),
        }),
        body: JSON.stringify({
          challengeId,
          code: joinedCode,
          rememberMe,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        email?: string;
        error?: string;
        attemptsRemaining?: number;
        cookieSet?: boolean;
        token?: string;
        user?: AuthUser;
        balance?: TokenBalanceInfo;
      };

      if (!res.ok || !data.ok || !data.user || !data.token) {
        trackSignupEvent('google_code_failed');
        if (res.status === 409 || data.code === 'EMAIL_EXISTS') {
          setExistingAccountEmail(data.email || pendingGmail);
        } else {
          setCodeErrorCanResend(true);
        }
        setServerError(
          data.error || 'That code is wrong or expired. Request a new code below.'
        );
        return;
      }

      clearGmailSignupAccessToken();
      if (data.cookieSet === false && areBrowserCookiesBlocked()) {
        setCookieFallbackOpen(true);
      }
      completedInModalRef.current = true;
      trackSignupEvent('google_verified_created');
      onAuthSuccess(data.user, data.token, data.cookieSet, data.balance ?? null);
    } catch {
      setServerError('Network error while checking your code. Your digits are kept—try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (!challengeId || resendSecondsLeft > 0 || isResending || hourlyLimitReached) return;
    setServerError(null);
    setCodeErrorCanResend(false);
    setIsResending(true);

    try {
      let accessToken = getGmailSignupAccessToken();
      if (!accessToken) {
        const refreshed = await signInWithGoogleSignup();
        if (refreshed.redirected) {
          return;
        }
        accessToken = refreshed.accessToken ?? null;
      }

      const res = await fetch(apiUrl('/api/auth/google/resend-code'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          'X-Device-Id': getOrCreateDeviceId(),
        }),
        body: JSON.stringify({
          challengeId,
          accessToken: accessToken ?? '',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
        retryAfterSeconds?: number;
        resendCooldownSeconds?: number;
        resendsRemaining?: number;
      };

      if (!res.ok || !data.ok) {
        if (data.code === 'HOURLY_LIMIT') {
          setHourlyLimitReached(true);
        }
        if (typeof data.retryAfterSeconds === 'number') {
          setResendSecondsLeft(data.retryAfterSeconds);
        }
        setServerError(data.error || 'Could not resend a new code right now.');
        return;
      }

      trackSignupEvent('google_code_resent');
      setCodeDigits(EMPTY_DIGITS);
      setResendSecondsLeft(data.resendCooldownSeconds ?? 30);
      setResendsRemaining(
        typeof data.resendsRemaining === 'number' ? data.resendsRemaining : null
      );
      setSuccessMessage('A fresh 6-digit code was sent to your Gmail inbox.');
      digitRefs.current[0]?.focus();
    } catch {
      setServerError('Unable to resend code right now. Please try again.');
    } finally {
      setIsResending(false);
    }
  };

  const strengthHint = getPasswordStrengthHint(password);

  const heading =
    mode === 'signup'
      ? signupStep === 'verify_google_code'
        ? 'Check your Gmail'
        : 'Create your account'
      : mode === 'login'
      ? 'Sign in'
      : 'Reset password';

  const subtitle =
    mode === 'signup'
      ? signupStep === 'verify_google_code'
        ? `Enter the 6-digit code sent to ${pendingGmail} to confirm your Gmail and unlock 100,000 bonus tokens.`
        : 'Create a free account to chat. Verify your email for 100,000 extra tokens.'
      : mode === 'login'
      ? 'Sign in with Google or your email and password.'
      : 'Enter your email address and we will prepare password reset instructions.';

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          onClick={handleRequestClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141413]/55 overflow-y-auto"
        >
          <motion.div
            initial={effectiveMotion === 'off' ? false : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={effectiveMotion === 'off' ? undefined : { opacity: 0, scale: 0.97, y: 6 }}
            transition={microTransition}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-none md:max-w-[720px] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 sm:p-6 shadow-xl space-y-5 my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 mb-1.5">
                  <img
                    src="/icon.svg"
                    alt=""
                    aria-hidden="true"
                    className="w-6 h-6 rounded-md shrink-0"
                  />
                  <span className="text-sm font-semibold tracking-tight text-[#52525B] dark:text-[#A1A1AA]">
                    VEX AI
                  </span>
                </div>
                <h2
                  id="auth-modal-title"
                  className="font-display text-xl font-semibold text-[#141413] dark:text-[#FAFAFA]"
                >
                  {heading}
                </h2>
                <p className="mt-1 text-base md:text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  {subtitle}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting || isGoogleLoading || isResending}
                onClick={handleRequestClose}
                aria-label="Close account modal"
                className="min-h-[48px] min-w-[48px] md:min-h-[44px] md:min-w-[44px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {successMessage && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-[#D97757]/30 bg-[#D97757]/10 px-4 py-3 flex items-start gap-2.5 text-base md:text-sm text-[#C86A4B] dark:text-[#D97757]"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="font-medium leading-snug">{successMessage}</p>
              </div>
            )}

            {serverError && (
              <div
                role="alert"
                aria-live="assertive"
                className="rounded-xl border border-[#962B27]/30 bg-[#962B27]/10 px-4 py-3 space-y-2 text-base md:text-sm text-[#962B27] dark:text-[#F2B8B5]"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-snug">{serverError}</p>
                </div>

                {existingAccountEmail !== null && (
                  <div className="pl-6 flex flex-wrap items-center gap-3 text-sm">
                    <button
                      type="button"
                      onClick={() => switchMode('login', existingAccountEmail || email)}
                      className="min-h-[48px] md:min-h-[36px] font-semibold underline underline-offset-2 cursor-pointer"
                    >
                      Sign in instead
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('reset', existingAccountEmail || email)}
                      className="min-h-[48px] md:min-h-[36px] font-semibold underline underline-offset-2 cursor-pointer"
                    >
                      Reset password
                    </button>
                  </div>
                )}

                {codeErrorCanResend && signupStep === 'verify_google_code' && !hourlyLimitReached && (
                  <div className="pl-6 text-sm">
                    <button
                      type="button"
                      disabled={resendSecondsLeft > 0 || isResending}
                      onClick={() => void handleResendCode()}
                      className="min-h-[48px] md:min-h-[36px] font-semibold underline underline-offset-2 cursor-pointer disabled:opacity-50"
                    >
                      {resendSecondsLeft > 0
                        ? `Resend available in ${resendSecondsLeft}s`
                        : 'Resend verification code'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {cookieFallbackOpen && (
              <div
                role="alert"
                className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] px-4 py-3 space-y-2.5 text-sm text-[#52525B] dark:text-[#A1A1AA]"
              >
                <p className="leading-relaxed">
                  {shouldShowOpenInBrowserLink()
                    ? 'Required sign-in cookies are unavailable on this page (for example, when opened from a downloaded file or embedded frame). Open the hosted HTTPS app in your browser to sign in.'
                    : 'Cookies or site storage are disabled in your browser settings. Enable cookies for this site and reload to sign in.'}
                </p>
                {shouldShowOpenInBrowserLink() && (
                  <a
                    href={getHostedAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] md:min-h-[44px] w-full px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-[#141413] dark:text-[#FAFAFA] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Open in browser</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            {mode === 'signup' && signupStep === 'verify_google_code' ? (
              <form noValidate onSubmit={(e) => void handleVerifyCodeSubmit(e)} className="space-y-4">
                <fieldset className="space-y-2">
                  <legend className="block text-sm font-medium text-[#141413] dark:text-[#FAFAFA]">
                    6-digit verification code
                  </legend>
                  <div
                    role="group"
                    aria-label="6-digit verification code"
                    className="grid grid-cols-6 gap-2"
                  >
                    {codeDigits.map((digit, index) => (
                      <input
                        key={index}
                        ref={(el) => {
                          digitRefs.current[index] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={index === 0 ? 6 : 1}
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Digit ${index + 1} of 6`}
                        value={digit}
                        disabled={isSubmitting || isResending}
                        onChange={(e) => handleDigitInput(index, e.target.value)}
                        onKeyDown={(e) => handleDigitKeyDown(index, e)}
                        onPaste={(e) => handleDigitPaste(index, e)}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full min-h-[48px] h-12 sm:h-13 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-center font-mono text-lg font-semibold text-[#141413] dark:text-[#FAFAFA] focus:outline-none focus:border-[var(--accent-bg)] focus:ring-2 focus:ring-[var(--accent-bg)]/20 disabled:opacity-50"
                      />
                    ))}
                  </div>
                </fieldset>

                <motion.button
                  type="submit"
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={microTransition}
                  className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-base md:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{isSubmitting ? 'Verifying code...' : 'Verify & create account'}</span>
                </motion.button>

                <div className="rounded-xl bg-[#FFFFFF] dark:bg-[#141413] border border-[#E4E4E7] dark:border-[#27272A] px-4 py-3 space-y-2 text-sm text-[#52525B] dark:text-[#A1A1AA]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {hourlyLimitReached
                        ? 'Hourly limit (5 codes) reached.'
                        : resendSecondsLeft > 0
                        ? `Resend code in ${resendSecondsLeft}s`
                        : "Didn't get the email?"}
                    </span>
                    <button
                      type="button"
                      disabled={resendSecondsLeft > 0 || isResending || hourlyLimitReached}
                      onClick={() => void handleResendCode()}
                      className="min-h-[48px] md:min-h-[36px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer disabled:opacity-45 disabled:no-underline"
                    >
                      {isResending ? 'Sending...' : 'Resend code'}
                    </button>
                  </div>
                  <p className="leading-relaxed">
                    Still waiting? Check spam or resend. Codes usually arrive within 60 seconds and expire after 10 minutes.
                    {typeof resendsRemaining === 'number' && !hourlyLimitReached
                      ? ` (${resendsRemaining} left this hour)`
                      : ''}
                  </p>
                  <button
                    type="button"
                    disabled={isSubmitting || isResending}
                    onClick={() => {
                      setSignupStep('choose');
                      setChallengeId(null);
                      setCodeDigits(EMPTY_DIGITS);
                      setServerError(null);
                      setSuccessMessage(null);
                      setCodeErrorCanResend(false);
                    }}
                    className="min-h-[48px] md:min-h-[36px] inline-flex items-center gap-1.5 font-medium text-[#141413] dark:text-[#FAFAFA] hover:underline cursor-pointer pt-0.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Use a different Google account</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                {googleSupported && (mode === 'signup' || mode === 'login') && (
                  <div className="space-y-3">
                    <motion.button
                      type="button"
                      disabled={isGoogleLoading}
                      aria-busy={isGoogleLoading}
                      whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                      transition={microTransition}
                      onClick={() => void handleGoogleContinue()}
                      className={
                        mode === 'signup' && !emailSignupExpanded
                          ? 'w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-base md:text-sm font-medium inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 transition-colors'
                          : 'w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 transition-colors'
                      }
                    >
                      {isGoogleLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white">
                          <GoogleLogoIcon />
                        </span>
                      )}
                      <span>
                        {isGoogleLoading ? 'Connecting to Google...' : 'Continue with Google'}
                      </span>
                    </motion.button>

                    {mode === 'signup' && !emailSignupExpanded ? (
                      <button
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => {
                          setEmailSignupExpanded(true);
                          setServerError(null);
                          setExistingAccountEmail(null);
                          trackSignupEvent('email_form_opened');
                        }}
                        className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <Mail className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
                        <span>Sign up with email instead</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="h-px flex-1 bg-[#E4E4E7] dark:bg-[#27272A]" />
                        <span className="shrink-0 whitespace-nowrap text-sm md:text-xs uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
                          or with email
                        </span>
                        <div className="h-px flex-1 bg-[#E4E4E7] dark:bg-[#27272A]" />
                      </div>
                    )}
                  </div>
                )}

                {(mode !== 'signup' || emailSignupExpanded || !googleSupported) && (
                  <form noValidate onSubmit={(e) => void handleEmailAuthSubmit(e)} className="space-y-3.5">
                    <div className="space-y-1">
                      <label
                        htmlFor="auth-email"
                        className="block text-sm font-medium text-[#141413] dark:text-[#FAFAFA]"
                      >
                        Email
                      </label>
                      <input
                        id="auth-email"
                        name="email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={email}
                        onChange={(e) => handleEmailChange(e.target.value)}
                        onBlur={() => {
                          setTouched((prev) => ({ ...prev, email: true }));
                          setFieldErrors((prev) => ({
                            ...prev,
                            email: getInlineEmailError(email),
                          }));
                        }}
                        placeholder="you@example.com"
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                        className="w-full min-h-[48px] md:min-h-[44px] rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] px-4 text-base md:text-sm text-[#141413] dark:text-[#FAFAFA] placeholder:text-[#52525B]/70 dark:placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[var(--accent-bg)]"
                      />
                      {fieldErrors.email && (
                        <p
                          id="auth-email-error"
                          aria-live="polite"
                          className="text-sm text-[#962B27] dark:text-[#F2B8B5]"
                        >
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    {(mode === 'signup' || mode === 'login') && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="auth-password"
                            className="block text-sm font-medium text-[#141413] dark:text-[#FAFAFA]"
                          >
                            Password
                          </label>
                          {mode === 'login' && (
                            <button
                              type="button"
                              onClick={() => switchMode('reset')}
                              className="min-h-[48px] md:min-h-0 text-sm font-medium text-[var(--accent-text)] hover:underline cursor-pointer py-1"
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            id="auth-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => handlePasswordChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, password: true }));
                              setFieldErrors((prev) => ({
                                ...prev,
                                password: getInlinePasswordError(password, mode === 'signup'),
                              }));
                            }}
                            placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                            aria-invalid={Boolean(fieldErrors.password)}
                            aria-describedby={
                              [
                                mode === 'signup' ? 'auth-password-strength' : '',
                                fieldErrors.password ? 'auth-password-error' : '',
                              ]
                                .filter(Boolean)
                                .join(' ') || undefined
                            }
                            className="w-full min-h-[48px] md:min-h-[44px] rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] pl-4 pr-12 text-base md:text-sm text-[#141413] dark:text-[#FAFAFA] placeholder:text-[#52525B]/70 dark:placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[var(--accent-bg)]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-pressed={showPassword}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {mode === 'signup' && (
                          <div id="auth-password-strength" aria-live="polite" className="space-y-1 pt-0.5">
                            <div className="h-1 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                              <div
                                className={`h-full transition-all duration-200 ${strengthHint.barWidth} ${strengthHint.barClass}`}
                              />
                            </div>
                            <p className={`text-sm md:text-xs ${strengthHint.toneClass}`}>
                              {strengthHint.label}
                            </p>
                          </div>
                        )}

                        {fieldErrors.password && (
                          <p
                            id="auth-password-error"
                            aria-live="polite"
                            className="text-sm text-[#962B27] dark:text-[#F2B8B5]"
                          >
                            {fieldErrors.password}
                          </p>
                        )}
                      </div>
                    )}

                    {(mode === 'signup' || mode === 'login') && (
                      <label className="min-h-[48px] md:min-h-[36px] flex items-center gap-2.5 text-sm text-[#52525B] dark:text-[#A1A1AA] cursor-pointer select-none pt-0.5">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                        />
                        <span>Keep me signed in (30 days)</span>
                      </label>
                    )}

                    <motion.button
                      type="submit"
                      disabled={isSubmitting}
                      aria-busy={isSubmitting}
                      whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                      transition={microTransition}
                      className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-base md:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                      <span>
                        {mode === 'signup'
                          ? isSubmitting
                            ? 'Creating account...'
                            : 'Create account'
                          : mode === 'login'
                          ? isSubmitting
                            ? 'Signing in...'
                            : 'Sign in'
                          : isSubmitting
                          ? 'Sending link...'
                          : 'Send reset instructions'}
                      </span>
                    </motion.button>
                  </form>
                )}
              </div>
            )}

            <div className="pt-1 border-t border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-2 text-sm text-[#52525B] dark:text-[#A1A1AA]">
              {mode === 'signup' ? (
                <>
                  <span>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="min-h-[48px] md:min-h-0 font-semibold text-[var(--accent-text)] hover:underline cursor-pointer py-1"
                    >
                      Sign in
                    </button>
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="min-h-[48px] md:min-h-0 font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:underline cursor-pointer py-1"
                  >
                    Forgot password?
                  </button>
                </>
              ) : mode === 'login' ? (
                <>
                  <span>
                    New here?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="min-h-[48px] md:min-h-0 font-semibold text-[var(--accent-text)] hover:underline cursor-pointer py-1"
                    >
                      Sign up
                    </button>
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="min-h-[48px] md:min-h-0 font-medium text-[var(--accent-text)] hover:underline cursor-pointer py-1"
                  >
                    Forgot password?
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="min-h-[48px] md:min-h-0 font-semibold text-[var(--accent-text)] hover:underline cursor-pointer py-1"
                >
                  Back to sign in
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

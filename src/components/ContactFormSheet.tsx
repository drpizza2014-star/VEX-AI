import React, { useEffect, useState } from 'react';
import { Mail, MapPin, MessageSquare, Phone, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSettings } from '../context/SettingsContext.tsx';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
  SPRING_NAVIGATION,
} from '../motion/motionTokens.ts';
import type { CrustCharter } from '../types/crust.ts';

export interface StaffContactSubmission {
  recipientRole: string;
  customerName: string;
  replyContact: string;
  message: string;
}

interface ContactFormSheetProps {
  open: boolean;
  charter: CrustCharter;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (submission: StaffContactSubmission) => void;
}

const RECIPIENT_OPTIONS = [
  'Owner',
  'Head Baker',
  'Shift Lead',
  'Orders & General Team',
];

export function ContactFormSheet({
  open,
  charter,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ContactFormSheetProps) {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';

  const [recipientRole, setRecipientRole] = useState('Head Baker');
  const [customerName, setCustomerName] = useState('');
  const [replyContact, setReplyContact] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!open) {
      setCustomerName('');
      setReplyContact('');
      setMessage('');
    }
  }, [open]);

  const sheetTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;

  const initialAnim = isFullMotion
    ? { opacity: 0, scale: 0.94, y: 12, filter: 'blur(6px)' }
    : { opacity: 0 };
  const animateAnim = isFullMotion
    ? { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
    : { opacity: 1 };
  const exitAnim = isFullMotion
    ? { opacity: 0, scale: 0.96, y: 8, filter: 'blur(4px)' }
    : { opacity: 0 };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !replyContact.trim() || !message.trim() || isSubmitting) {
      return;
    }
    onSubmit({
      recipientRole,
      customerName: customerName.trim(),
      replyContact: replyContact.trim(),
      message: message.trim(),
    });
  };

  const canSubmit =
    Boolean(customerName.trim()) &&
    Boolean(replyContact.trim()) &&
    Boolean(message.trim()) &&
    !isSubmitting;

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-sheet-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={
              effectiveMotion === 'off'
                ? INSTANT_TRANSITION
                : REDUCED_MOTION_TRANSITION
            }
            onClick={onClose}
            className="absolute inset-0 bg-[#09090B]/40 dark:bg-[#09090B]/70"
          />

          <motion.div
            initial={initialAnim}
            animate={animateAnim}
            exit={exitAnim}
            transition={sheetTransition}
            className="liquid-glass relative w-full max-w-lg rounded-2xl p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-tint)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                  <MessageSquare className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="contact-sheet-title"
                    className="font-display text-lg font-semibold leading-[1.25] text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    Pass Along a Message
                  </h2>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    {charter.organization} public contact form
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                onClick={onClose}
                aria-label="Close contact form"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </motion.button>
            </div>

            {(charter.publicPhone || charter.publicEmail || charter.storeAddress) && (
              <div className="mt-4 rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-3.5 space-y-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                {charter.publicPhone && (
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>
                      Main phone line:{' '}
                      <strong className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        {charter.publicPhone}
                      </strong>
                    </span>
                  </div>
                )}
                {charter.publicEmail && (
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>
                      Orders & inquiries:{' '}
                      <strong className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        {charter.publicEmail}
                      </strong>
                    </span>
                  </div>
                )}
                {charter.storeAddress && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>
                      Store address:{' '}
                      <strong className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        {charter.storeAddress}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            )}

            <p className="mt-3 text-xs leading-[1.5] text-[#52525B] dark:text-[#A1A1AA]">
              For urgent issues like allergic reactions, food safety concerns, or a time-sensitive missing or damaged order, call our main phone line right away. For a medical emergency, call local emergency services first.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="contact-recipient"
                  className="block text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1"
                >
                  Who would you like to reach?
                </label>
                <select
                  id="contact-recipient"
                  value={recipientRole}
                  onChange={(e) => setRecipientRole(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] px-3 text-sm text-[#09090B] dark:text-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
                >
                  {RECIPIENT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="contact-name"
                    className="block text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1"
                  >
                    Your name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Maya Lin"
                    className="w-full min-h-[44px] rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] px-3 text-sm text-[#09090B] dark:text-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="contact-reply"
                    className="block text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1"
                  >
                    Phone or email for reply
                  </label>
                  <input
                    id="contact-reply"
                    type="text"
                    required
                    value={replyContact}
                    onChange={(e) => setReplyContact(e.target.value)}
                    placeholder="(503) 555-0199 or email"
                    className="w-full min-h-[44px] rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] px-3 text-sm text-[#09090B] dark:text-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="contact-message"
                  className="block text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] mb-1"
                >
                  Message to pass along
                </label>
                <textarea
                  id="contact-message"
                  rows={3}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share your question, order details, or callback note..."
                  className="w-full rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-3 text-sm leading-[1.5] text-[#09090B] dark:text-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
                />
              </div>

              {errorMessage && (
                <p className="text-xs text-[#962B27] dark:text-[#F2B8B5]" role="alert">
                  {errorMessage}
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <motion.button
                  type="button"
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="min-h-[44px] px-4 rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Cancel
                </motion.button>
                <motion.button
                  type="submit"
                  whileTap={canSubmit && isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                  disabled={!canSubmit}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-[var(--accent-fg)] text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {isSubmitting ? 'Sending...' : 'Send Message'}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

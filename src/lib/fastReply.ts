const FAST_REPLY_GROUPS: ReadonlyArray<{
  phrases: ReadonlySet<string>;
  replies: readonly string[];
}> = [
  {
    phrases: new Set([
      'hi',
      'hello',
      'hey',
      'yo',
      'hiya',
      'sup',
      'hola',
      'hi there',
      'hello there',
      'hey there',
      'heyy',
      'heyyy',
    ]),
    replies: [
      'Hey! How can I help you today?',
      'Hi there! What are we working on?',
      'Hello! Ready whenever you are.',
      'Hey! Ask me anything.',
    ],
  },
  {
    phrases: new Set(['good morning', 'morning', 'gm']),
    replies: [
      'Good morning! How can I help today?',
      'Morning! What can I help you with?',
      'Good morning! Ready when you are.',
    ],
  },
  {
    phrases: new Set(['good afternoon']),
    replies: [
      'Good afternoon! How can I help today?',
      'Good afternoon! What can I do for you?',
    ],
  },
  {
    phrases: new Set(['good evening', 'good night', 'gn']),
    replies: [
      'Good evening! How can I help?',
      'Hey! What can I help you with tonight?',
    ],
  },
  {
    phrases: new Set([
      'thanks',
      'thank you',
      'thx',
      'ty',
      'tysm',
      'thank u',
      'thanks a lot',
      'thank you so much',
      'salamat',
    ]),
    replies: [
      "You're welcome! Let me know if you need anything else.",
      'Anytime! Happy to help.',
      "No problem! What's next?",
      'Glad to help!',
    ],
  },
  {
    phrases: new Set([
      'ok',
      'okay',
      'k',
      'kk',
      'got it',
      'cool',
      'nice',
      'alright',
      'sounds good',
      'bet',
    ]),
    replies: [
      'Got it! Just ask whenever you need anything.',
      "Sounds good! Let me know what you'd like to do next.",
      "All set! I'm here if anything comes up.",
    ],
  },
  {
    phrases: new Set(['who are you', 'whats your name', 'what is your name', 'who r u']),
    replies: [
      "I'm VEX AI — your fast assistant for answers, code, and ideas.",
      "I'm VEX AI! How can I help you today?",
      'VEX AI here — ask me anything, from quick answers to coding help.',
    ],
  },
  {
    phrases: new Set([
      'how are you',
      'how r u',
      'how are u',
      'hows it going',
      'how is it going',
      'how you doing',
      'whats up',
      'what is up',
    ]),
    replies: [
      "Doing great and ready to help! What's on your mind?",
      'Running fast and ready to go! How can I help?',
      'All good here! What can I help you with today?',
    ],
  },
];

export function normalizeFastReplyText(rawText: string): string {
  return rawText
    .toLowerCase()
    .trim()
    .replace(/[^\w\s]|_/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getLocalFastReply(
  rawText: string,
  previousReply?: string | null
): string | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.length > 30) {
    return null;
  }

  const normalized = normalizeFastReplyText(trimmed);
  if (!normalized || normalized.length > 30) {
    return null;
  }

  for (const group of FAST_REPLY_GROUPS) {
    if (!group.phrases.has(normalized)) continue;
    const pool =
      group.replies.length > 1 && previousReply
        ? group.replies.filter((r) => r !== previousReply)
        : group.replies;
    const candidates = pool.length > 0 ? pool : group.replies;
    const idx = Math.floor(Math.random() * candidates.length);
    return candidates[idx];
  }

  return null;
}

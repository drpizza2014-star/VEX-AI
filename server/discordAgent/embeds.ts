import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import { redactSecrets } from '../../src/lib/securityUtils.ts';
import { DISCORD_THEME } from './config.ts';
import type { ProposedDiffEntry } from './githubReadOnly.ts';

export const CANCEL_BUTTON_PREFIX = 'vexcode:cancel:';
export const APPROVE_BUTTON_PREFIX = 'vexcode:approve:';

export function buildCancelActionRow(
  runId: string,
  disabled = false
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CANCEL_BUTTON_PREFIX}${runId}`)
      .setLabel(disabled ? 'Ended' : 'Cancel')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled)
  );
}

export function buildPhase2ReviewActionRow(
  runId: string,
  disabled = false
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${APPROVE_BUTTON_PREFIX}${runId}`)
      .setLabel('Approve PR (Phase 2)')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled)
  );
}

export function buildProgressEmbed(params: {
  repoSlug: string;
  task: string;
  step: number;
  maxSteps: number;
  statusLine: string;
  model: string;
}): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(DISCORD_THEME.BLACK)
    .setTitle('VEX AI // Code Agent (Read-Only)')
    .setDescription(redactSecrets(params.statusLine).slice(0, 1000))
    .addFields(
      { name: 'Repository', value: `\`${params.repoSlug}\``, inline: true },
      { name: 'Progress', value: `Step ${params.step}/${params.maxSteps}`, inline: true },
      { name: 'Model', value: `\`${params.model}\``, inline: true },
      { name: 'Task', value: redactSecrets(params.task).slice(0, 300) || '(task)' }
    )
    .setFooter({ text: 'Phase 1 Read-Only · GitHub contents treated as data only' })
    .setTimestamp();
}

export function buildCompletionEmbed(params: {
  repoSlug: string;
  status: 'completed' | 'cancelled' | 'error';
  stepsUsed: number;
  maxSteps: number;
  diffCount: number;
  model: string;
  toolsExecuted: string[];
  summaryNote?: string;
}): EmbedBuilder {
  const color =
    params.status === 'completed'
      ? DISCORD_THEME.WHITE
      : params.status === 'cancelled'
      ? DISCORD_THEME.CHARCOAL
      : DISCORD_THEME.DARK_GRAY;

  const title =
    params.status === 'completed'
      ? 'VEX AI // Analysis Ready'
      : params.status === 'cancelled'
      ? 'VEX AI // Run Cancelled'
      : 'VEX AI // Run Stopped';

  const uniqueTools = Array.from(new Set(params.toolsExecuted));

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .addFields(
      { name: 'Repository', value: `\`${params.repoSlug}\``, inline: true },
      { name: 'Steps', value: `${params.stepsUsed}/${params.maxSteps}`, inline: true },
      { name: 'Proposed Diffs', value: `${params.diffCount}`, inline: true },
      {
        name: 'Tools Used',
        value: uniqueTools.length > 0 ? uniqueTools.map((t) => `\`${t}\``).join(', ') : 'None',
        inline: true,
      },
      { name: 'Model', value: `\`${params.model}\``, inline: true }
    )
    .setFooter({ text: 'Reply in this thread to ask follow-up questions' })
    .setTimestamp();

  if (params.summaryNote) {
    embed.setDescription(redactSecrets(params.summaryNote).slice(0, 800));
  }

  return embed;
}

export function buildNoticeEmbed(
  title: string,
  message: string,
  tone: 'black' | 'gray' = 'gray'
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(tone === 'black' ? DISCORD_THEME.BLACK : DISCORD_THEME.CHARCOAL)
    .setTitle(`VEX AI // ${title}`)
    .setDescription(redactSecrets(message).slice(0, 1800))
    .setTimestamp();
}

export function formatDiffMessages(diffs: ProposedDiffEntry[]): string[] {
  const messages: string[] = [];
  for (const diff of diffs) {
    const header = `**Proposed Diff — \`${diff.filePath}\`** (+${diff.stats.added} / -${diff.stats.removed})\n${redactSecrets(diff.explanation)}`;
    const fenced = `${header}\n\`\`\`diff\n${redactSecrets(diff.unifiedDiff)}\n\`\`\``;
    messages.push(...splitDiscordText(fenced, 1900, 'diff'));
  }
  return messages;
}

/**
 * Splits long markdown/code responses safely to stay below Discord's 2000-char limit
 * while keeping fenced code blocks intact across chunks.
 */
export function splitDiscordText(
  rawText: string,
  maxChars = 1900,
  defaultFenceLang = ''
): string[] {
  const cleaned = redactSecrets(rawText).trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const lines = cleaned.split('\n');
  const chunks: string[] = [];
  let currentLines: string[] = [];
  let currentLen = 0;
  let openFenceLang: string | null = null;

  const flushChunk = () => {
    if (currentLines.length === 0) return;
    let body = currentLines.join('\n');
    if (openFenceLang !== null) {
      body += '\n```';
    }
    chunks.push(body);
    currentLines = [];
    currentLen = 0;
    if (openFenceLang !== null) {
      const reopen = `\`\`\`${openFenceLang || defaultFenceLang}`;
      currentLines.push(reopen);
      currentLen = reopen.length;
    }
  };

  for (const line of lines) {
    const safeLine = line.length > maxChars - 32 ? `${line.slice(0, maxChars - 35)}...` : line;
    const addedLen = (currentLines.length > 0 ? 1 : 0) + safeLine.length;

    // Reserve 8 chars for closing ``` if currently inside a code fence
    const reserve = openFenceLang !== null ? 8 : 0;
    if (currentLen + addedLen + reserve > maxChars && currentLines.length > 0) {
      flushChunk();
    }

    currentLines.push(safeLine);
    currentLen += (currentLines.length > 1 ? 1 : 0) + safeLine.length;

    const fenceMatch = safeLine.match(/^```([A-Za-z0-9_-]*)/);
    if (fenceMatch) {
      if (openFenceLang === null) {
        openFenceLang = fenceMatch[1] || '';
      } else {
        openFenceLang = null;
      }
    }
  }

  if (currentLines.length > 0) {
    let tail = currentLines.join('\n');
    if (openFenceLang !== null) tail += '\n```';
    if (tail.replace(/```\w*/g, '').trim().length > 0) {
      chunks.push(tail);
    }
  }

  return chunks;
}

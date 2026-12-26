import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Client,
  Events,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message,
  type SendableChannels,
  type TextBasedChannel,
} from 'discord.js';
import { redactSecrets } from '../src/lib/securityUtils.ts';
import {
  loadDiscordAgentConfig,
  validateDiscordWorkerStartup,
  type DiscordAgentConfig,
} from './discordAgent/config.ts';
import {
  APPROVE_BUTTON_PREFIX,
  buildCancelActionRow,
  buildCompletionEmbed,
  buildNoticeEmbed,
  buildProgressEmbed,
  CANCEL_BUTTON_PREFIX,
  formatDiffMessages,
  splitDiscordText,
} from './discordAgent/embeds.ts';
import {
  runDiscordCodingAgentLoop,
  type GeminiInteractionsClientLike,
} from './discordAgent/geminiCodingAgent.ts';
import {
  createGitHubReadOnlyToolkit,
  resolveAuthorizedRepo,
} from './discordAgent/githubReadOnly.ts';
import {
  authorizeDiscordUser,
  createDiscordAgentStore,
  type DiscordAgentStore,
} from './discordAgent/store.ts';

interface ActiveRunEntry {
  runId: string;
  ownerId: string;
  repoSlug: string;
  abortController: AbortController;
}

export function buildCodeSlashCommandData() {
  return new SlashCommandBuilder()
    .setName('code')
    .setDescription('Inspect a connected GitHub repository with VEX AI (Phase 1 read-only)')
    .addStringOption((opt) =>
      opt
        .setName('task')
        .setDescription('What to explain, debug, or inspect (for example: find why auth fails)')
        .setRequired(true)
        .setMaxLength(1000)
    )
    .addStringOption((opt) =>
      opt
        .setName('repo')
        .setDescription('Allowlisted GitHub repository in owner/repo format')
        .setRequired(true)
        .setAutocomplete(true)
        .setMaxLength(140)
    );
}

export async function registerDiscordSlashCommands(
  cfg: DiscordAgentConfig,
  restOverride?: Pick<REST, 'post'>
): Promise<void> {
  const rest = restOverride ?? new REST({ version: '10' }).setToken(cfg.discordBotToken);
  const body = buildCodeSlashCommandData().toJSON();
  // POST creates/updates only /code by name without overwriting existing slash commands on the bot.
  if (cfg.discordGuildId) {
    await rest.post(
      Routes.applicationGuildCommands(cfg.discordClientId, cfg.discordGuildId),
      { body }
    );
  } else {
    await rest.post(Routes.applicationCommands(cfg.discordClientId), { body });
  }
}

function isSendableChannel(channel: TextBasedChannel | null): channel is SendableChannels {
  return Boolean(channel && 'send' in channel && typeof channel.send === 'function');
}

function makeThreadName(repoSlug: string, task: string): string {
  const shortRepo = repoSlug.split('/').pop() || repoSlug;
  const cleanTask = task.replace(/\s+/g, ' ').trim();
  const base = `code · ${shortRepo}: ${cleanTask}`;
  return base.slice(0, 96);
}

export function createDiscordCodingBotRuntime(deps?: {
  config?: DiscordAgentConfig;
  store?: DiscordAgentStore;
  aiClient?: GeminiInteractionsClientLike;
  fetchImpl?: typeof fetch;
}) {
  const cfg = deps?.config ?? loadDiscordAgentConfig();
  const store = deps?.store ?? createDiscordAgentStore(cfg.dataDir);
  const activeRuns = new Map<string, ActiveRunEntry>();

  const executeCodeTask = async (params: {
    runId: string;
    userId: string;
    guildId: string;
    channelId: string;
    threadId: string;
    targetChannel: SendableChannels;
    repoSlug: string;
    owner: string;
    repo: string;
    task: string;
    previousInteractionId?: string;
    priorTurns?: ReturnType<DiscordAgentStore['getThreadSession']> extends infer T
      ? T extends { turns: infer Turns }
        ? Turns
        : never
      : never;
    settleBudget: (outcome: { charsUsed: number; refundRun: boolean }) => void;
  }) => {
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, cfg.runTimeoutMs);

    activeRuns.set(params.runId, {
      runId: params.runId,
      ownerId: params.userId,
      repoSlug: params.repoSlug,
      abortController,
    });

    const progressMessage = await params.targetChannel.send({
      embeds: [
        buildProgressEmbed({
          repoSlug: params.repoSlug,
          task: params.task,
          step: 0,
          maxSteps: cfg.maxSteps,
          statusLine: 'Starting read-only repository inspection...',
          model: cfg.model,
        }),
      ],
      components: [buildCancelActionRow(params.runId, false)],
    });

    let lastEditMs = 0;
    const maybeUpdateProgress = async (step: number, statusLine: string) => {
      const now = Date.now();
      if (now - lastEditMs < 1400) return;
      lastEditMs = now;
      try {
        await progressMessage.edit({
          embeds: [
            buildProgressEmbed({
              repoSlug: params.repoSlug,
              task: params.task,
              step,
              maxSteps: cfg.maxSteps,
              statusLine,
              model: cfg.model,
            }),
          ],
          components: [buildCancelActionRow(params.runId, false)],
        });
      } catch {
        // Ignore transient Discord edit rate limits
      }
    };

    let result;
    try {
      const toolkit = createGitHubReadOnlyToolkit({
        repo: { slug: params.repoSlug, owner: params.owner, repo: params.repo },
        githubToken: cfg.githubToken,
        fetchImpl: deps?.fetchImpl,
        signal: abortController.signal,
      });

      result = await runDiscordCodingAgentLoop({
        task: params.task,
        repoSlug: params.repoSlug,
        config: cfg,
        toolkit,
        previousInteractionId: params.previousInteractionId,
        priorTurns: params.priorTurns,
        signal: abortController.signal,
        aiClient: deps?.aiClient,
        onProgress: async (upd) => {
          await maybeUpdateProgress(upd.step, upd.statusLine);
        },
        onToolLog: (toolName, summary) => {
          store.appendAuditEvent({
            action: 'tool_call',
            userId: params.userId,
            threadId: params.threadId,
            runId: params.runId,
            repo: params.repoSlug,
            toolName,
            details: summary,
          });
        },
      });
    } finally {
      clearTimeout(timeoutId);
      activeRuns.delete(params.runId);
    }

    const failedUnexpectedly = !result.ok && !result.cancelled;
    params.settleBudget({
      charsUsed: result.charsProcessed,
      refundRun: failedUnexpectedly,
    });

    const finalStatus = result.cancelled
      ? 'cancelled'
      : result.ok
      ? 'completed'
      : 'error';

    try {
      await progressMessage.edit({
        embeds: [
          buildCompletionEmbed({
            repoSlug: params.repoSlug,
            status: finalStatus,
            stepsUsed: result.stepsUsed,
            maxSteps: cfg.maxSteps,
            diffCount: result.proposedDiffs.length,
            model: cfg.model,
            toolsExecuted: result.toolsExecuted,
            summaryNote: result.cancelled
              ? 'Cancelled by owner.'
              : failedUnexpectedly
              ? result.error
              : undefined,
          }),
        ],
        components: [buildCancelActionRow(params.runId, true)],
      });
    } catch {
      // Ignore if thread/message was deleted
    }

    if (result.cancelled) {
      store.appendAuditEvent({
        action: 'run_cancelled',
        userId: params.userId,
        threadId: params.threadId,
        runId: params.runId,
        repo: params.repoSlug,
        details: `Cancelled at step ${result.stepsUsed}`,
      });
      return result;
    }

    if (failedUnexpectedly) {
      store.appendAuditEvent({
        action: 'run_failed',
        userId: params.userId,
        threadId: params.threadId,
        runId: params.runId,
        repo: params.repoSlug,
        details: result.error || 'Agent execution error',
      });
      await params.targetChannel.send({
        embeds: [buildNoticeEmbed('Execution Error', result.answerText, 'gray')],
      });
      return result;
    }

    store.upsertThreadSession({
      threadId: params.threadId,
      guildId: params.guildId,
      channelId: params.channelId,
      ownerId: params.userId,
      repo: params.repoSlug,
      previousInteractionId: result.interactionId,
      userMessage: params.task,
      assistantMessage: result.answerText,
      lastToolSummary: result.toolsExecuted.join(', '),
    });

    const bodyChunks = splitDiscordText(result.answerText, 1900);
    for (const chunk of bodyChunks) {
      await params.targetChannel.send({ content: chunk });
    }

    if (result.proposedDiffs.length > 0) {
      const diffChunks = formatDiffMessages(result.proposedDiffs);
      for (const chunk of diffChunks) {
        await params.targetChannel.send({ content: chunk });
      }
    }

    store.appendAuditEvent({
      action: 'run_completed',
      userId: params.userId,
      threadId: params.threadId,
      runId: params.runId,
      repo: params.repoSlug,
      details: `Completed in ${result.stepsUsed} step(s), ${result.proposedDiffs.length} diff(s).`,
    });

    return result;
  };

  const handleSlashCode = async (interaction: ChatInputCommandInteraction) => {
    const userId = interaction.user.id;
    const task = interaction.options.getString('task', true).trim();
    const rawRepo = interaction.options.getString('repo', true).trim();

    const auth = authorizeDiscordUser(userId, cfg);
    if (!auth.allowed) {
      store.appendAuditEvent({
        action: 'command_denied',
        userId,
        repo: rawRepo,
        details: auth.reason || 'Unauthorized user',
      });
      await interaction.reply({
        embeds: [buildNoticeEmbed('Access Restricted', auth.reason || 'Not authorized.', 'black')],
        ephemeral: true,
      });
      return;
    }

    const repoCheck = resolveAuthorizedRepo(rawRepo, cfg.allowedRepos);
    if (!repoCheck.ok) {
      store.appendAuditEvent({
        action: 'command_denied',
        userId,
        repo: rawRepo,
        details: repoCheck.error,
      });
      await interaction.reply({
        embeds: [buildNoticeEmbed('Repository Not Allowed', repoCheck.error, 'black')],
        ephemeral: true,
      });
      return;
    }

    const runId = crypto.randomBytes(6).toString('hex');
    const budget = store.reserveUserBudget(userId, runId, cfg);
    if (!budget.allowed || !budget.settle) {
      store.appendAuditEvent({
        action: 'command_denied',
        userId,
        repo: repoCheck.repo.slug,
        details: budget.reason || 'Budget or cooldown limit reached',
      });
      await interaction.reply({
        embeds: [buildNoticeEmbed('Limit Reached', budget.reason || 'Please wait.', 'gray')],
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply();

    try {
      const replyMsg = await interaction.editReply({
        embeds: [
          buildNoticeEmbed(
            'Thread Opened',
            `Inspecting \`${repoCheck.repo.slug}\` (Phase 1 read-only). Follow progress in the thread below.`,
            'black'
          ),
        ],
      });

      let targetChannel: SendableChannels | null = null;
      let threadId = interaction.channelId;

      if (interaction.channel?.isThread() && isSendableChannel(interaction.channel)) {
        targetChannel = interaction.channel;
        threadId = interaction.channel.id;
      } else if ('startThread' in replyMsg && typeof replyMsg.startThread === 'function') {
        const thread = await replyMsg.startThread({
          name: makeThreadName(repoCheck.repo.slug, task),
          autoArchiveDuration: 1440,
        });
        targetChannel = thread;
        threadId = thread.id;
      } else if (isSendableChannel(interaction.channel)) {
        targetChannel = interaction.channel;
      }

      if (!targetChannel) {
        budget.settle({ charsUsed: 0, refundRun: true });
        await interaction.editReply({
          embeds: [
            buildNoticeEmbed(
              'Channel Unsupported',
              'Could not open a thread or send messages in this channel.',
              'gray'
            ),
          ],
        });
        return;
      }

      store.upsertThreadSession({
        threadId,
        guildId: interaction.guildId || 'dm',
        channelId: interaction.channelId,
        ownerId: userId,
        repo: repoCheck.repo.slug,
      });

      store.appendAuditEvent({
        action: 'run_started',
        userId,
        threadId,
        runId,
        repo: repoCheck.repo.slug,
        details: `Slash /code started (${task.slice(0, 120)})`,
      });

      await executeCodeTask({
        runId,
        userId,
        guildId: interaction.guildId || 'dm',
        channelId: interaction.channelId,
        threadId,
        targetChannel,
        repoSlug: repoCheck.repo.slug,
        owner: repoCheck.repo.owner,
        repo: repoCheck.repo.repo,
        task,
        settleBudget: budget.settle,
      });
    } catch (err) {
      budget.settle({ charsUsed: 0, refundRun: true });
      const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      store.appendAuditEvent({
        action: 'run_failed',
        userId,
        threadId: interaction.channelId,
        runId,
        repo: repoCheck.repo.slug,
        details: safeMsg,
      });
      try {
        await interaction.editReply({
          embeds: [buildNoticeEmbed('Start Failed', safeMsg, 'gray')],
        });
      } catch {
        // Ignore
      }
    }
  };

  const handleThreadMessage = async (message: Message) => {
    if (message.author.bot) return;
    if (!message.channel.isThread()) return;

    const session = store.getThreadSession(message.channel.id);
    if (!session) return;

    const content = message.content.trim();
    if (!content) return;

    const auth = authorizeDiscordUser(message.author.id, cfg);
    if (!auth.allowed || message.author.id !== session.ownerId) {
      store.appendAuditEvent({
        action: 'command_denied',
        userId: message.author.id,
        threadId: message.channel.id,
        repo: session.repo,
        details: 'Non-owner attempted thread follow-up.',
      });
      await message.reply({
        embeds: [
          buildNoticeEmbed(
            'Owner Only',
            'Only the owner who opened this `/code` thread can send follow-ups.',
            'black'
          ),
        ],
      });
      return;
    }

    const repoCheck = resolveAuthorizedRepo(session.repo, cfg.allowedRepos);
    if (!repoCheck.ok) {
      await message.reply({
        embeds: [buildNoticeEmbed('Repository Revoked', repoCheck.error, 'black')],
      });
      return;
    }

    const runId = crypto.randomBytes(6).toString('hex');
    const budget = store.reserveUserBudget(message.author.id, runId, cfg);
    if (!budget.allowed || !budget.settle) {
      await message.reply({
        embeds: [buildNoticeEmbed('Limit Reached', budget.reason || 'Please wait.', 'gray')],
      });
      return;
    }

    store.appendAuditEvent({
      action: 'run_started',
      userId: message.author.id,
      threadId: message.channel.id,
      runId,
      repo: session.repo,
      details: `Thread follow-up (${content.slice(0, 120)})`,
    });

    await executeCodeTask({
      runId,
      userId: message.author.id,
      guildId: session.guildId,
      channelId: session.channelId,
      threadId: session.threadId,
      targetChannel: message.channel,
      repoSlug: repoCheck.repo.slug,
      owner: repoCheck.repo.owner,
      repo: repoCheck.repo.repo,
      task: content,
      previousInteractionId: session.previousInteractionId,
      priorTurns: session.turns,
      settleBudget: budget.settle,
    });
  };

  const cancelAllActiveRuns = () => {
    for (const entry of activeRuns.values()) {
      entry.abortController.abort();
    }
  };

  const attachToClient = (client: Client) => {
    client.once(Events.ClientReady, async (readyClient) => {
      console.log(
        `[VEX Discord Worker] Logged in as ${readyClient.user.tag} (mode=${cfg.botMode.toUpperCase()}, Phase 1 read-only).`
      );
      store.appendAuditEvent({
        action: 'worker_start',
        details: `Connected as ${readyClient.user.tag} | mode=${cfg.botMode} | model=${cfg.model} | thinking=${cfg.thinkingLevel}`,
      });
      try {
        await registerDiscordSlashCommands(cfg);
        console.log(
          `[VEX Discord Worker] Upserted /code slash command (${cfg.discordGuildId ? 'test guild' : 'global'}).`
        );
      } catch (err) {
        console.error(
          '[VEX Discord Worker] Failed to sync slash commands:',
          redactSecrets(err instanceof Error ? err.message : String(err))
        );
      }
    });

    client.on(Events.InteractionCreate, async (interaction) => {
      try {
        if (interaction.isAutocomplete() && interaction.commandName === 'code') {
          const focused = interaction.options.getFocused().toLowerCase();
          const choices = cfg.allowedRepos
            .filter((repo) => repo.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((repo) => ({ name: repo, value: repo }));
          await interaction.respond(choices);
          return;
        }

        if (interaction.isChatInputCommand() && interaction.commandName === 'code') {
          await handleSlashCode(interaction);
          return;
        }

        if (interaction.isButton()) {
          if (interaction.customId.startsWith(CANCEL_BUTTON_PREFIX)) {
            const runId = interaction.customId.slice(CANCEL_BUTTON_PREFIX.length);
            const active = activeRuns.get(runId);
            const auth = authorizeDiscordUser(interaction.user.id, cfg);
            if (!auth.allowed || (active && active.ownerId !== interaction.user.id)) {
              await interaction.reply({
                embeds: [
                  buildNoticeEmbed(
                    'Permission Denied',
                    'Only the owner of this run can cancel it.',
                    'black'
                  ),
                ],
                ephemeral: true,
              });
              return;
            }
            if (!active) {
              await interaction.reply({
                embeds: [buildNoticeEmbed('Already Finished', 'This run is no longer active.', 'gray')],
                ephemeral: true,
              });
              return;
            }
            active.abortController.abort();
            await interaction.reply({
              embeds: [buildNoticeEmbed('Cancelling', 'Stopping the active run...', 'gray')],
              ephemeral: true,
            });
            return;
          }

          if (interaction.customId.startsWith(APPROVE_BUTTON_PREFIX)) {
            store.appendAuditEvent({
              action: 'phase2_blocked',
              userId: interaction.user.id,
              threadId: interaction.channelId,
              details: 'Approve PR button pressed while Phase 1 read-only is active.',
            });
            await interaction.reply({
              embeds: [
                buildNoticeEmbed(
                  'Phase 1 Read-Only Mode',
                  'Branch pushes and pull requests require Phase 2 sandbox mode (`DISCORD_AGENT_PHASE2_ENABLED`). Copy the proposed diff above to apply locally.',
                  'black'
                ),
              ],
              ephemeral: true,
            });
          }
        }
      } catch (err) {
        console.error(
          '[VEX Discord Worker] Interaction error:',
          redactSecrets(err instanceof Error ? err.message : String(err))
        );
      }
    });

    client.on(Events.MessageCreate, async (message) => {
      try {
        await handleThreadMessage(message);
      } catch (err) {
        console.error(
          '[VEX Discord Worker] Thread follow-up error:',
          redactSecrets(err instanceof Error ? err.message : String(err))
        );
      }
    });
  };

  return {
    config: cfg,
    store,
    activeRuns,
    handleSlashCode,
    handleThreadMessage,
    cancelAllActiveRuns,
    attachToClient,
  };
}

export async function startDiscordWorker(): Promise<void> {
  const cfg = loadDiscordAgentConfig();
  const check = validateDiscordWorkerStartup(cfg);
  for (const warn of check.warnings) {
    console.warn(`[VEX Discord Worker] Warning: ${warn}`);
  }
  if (!check.ok) {
    console.error('[VEX Discord Worker] Startup configuration incomplete:');
    for (const err of check.errors) {
      console.error(` - ${err}`);
    }
    process.exit(1);
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  const runtime = createDiscordCodingBotRuntime({ config: cfg });
  runtime.attachToClient(client);

  const shutdown = (signalName: string) => {
    console.log(`[VEX Discord Worker] Received ${signalName}; shutting down cleanly...`);
    runtime.cancelAllActiveRuns();
    runtime.store.appendAuditEvent({
      action: 'worker_stop',
      details: `Received ${signalName}`,
    });
    client.destroy();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await client.login(cfg.discordBotToken);
}

const thisFile = fileURLToPath(import.meta.url);
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFile && thisFile === invokedFile) {
  startDiscordWorker().catch((err) => {
    console.error(
      '[VEX Discord Worker] Fatal error:',
      redactSecrets(err instanceof Error ? err.message : String(err))
    );
    process.exit(1);
  });
}

import {
  Client,
  Events,
  GatewayIntentBits,
  type ChatInputCommandInteraction,
  type GuildBasedChannel,
  type Message
} from "discord.js";
import type { AppConfig } from "./config.js";
import {
  handleCommand,
  handleRegisterModal,
  loadStoredCredential,
  REGISTER_MODAL_ID
} from "./commands.js";
import type { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";
import { mapWithConcurrency } from "./submissionQueue.js";
import type { SubmitResult } from "./types.js";
import { parseAttendCode } from "./validation.js";

export type BotDeps = {
  config: AppConfig;
  db: AppDatabase;
  responClient: ResponClient;
};

export function createBot(deps: BotDeps): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
  });

  client.once(Events.ClientReady, (readyClient) => {
    deps.db.upsertGuildSettings({
      guildId: deps.config.discordGuildId,
      responBaseUrl: deps.config.responBaseUrl,
      responSystemId: deps.config.responSystemId
    });
    console.log(`Logged in as ${readyClient.user.tag}`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.isModalSubmit() && interaction.customId === REGISTER_MODAL_ID) {
      await handleRegisterModal(interaction, deps).catch(async (error) => {
        console.error("register modal failed", redactError(error));
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({ ephemeral: true, content: "登録処理に失敗しました。" });
          return;
        }
        await interaction.reply({ ephemeral: true, content: "登録処理に失敗しました。" });
      });
      return;
    }

    if (
      !interaction.isChatInputCommand() ||
      !["register", "set-channel", "status"].includes(interaction.commandName)
    ) {
      return;
    }

    await handleCommand(interaction as ChatInputCommandInteraction, deps).catch(async (error) => {
      console.error("command failed", redactError(error));
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ ephemeral: true, content: "コマンド処理に失敗しました。" });
        return;
      }
      await interaction.reply({ ephemeral: true, content: "コマンド処理に失敗しました。" });
    });
  });

  client.on(Events.MessageCreate, async (message) => {
    await handleMessage(message, deps).catch((error) => {
      console.error("message handling failed", redactError(error));
    });
  });

  return client;
}

export async function handleMessage(message: Message, deps: BotDeps): Promise<void> {
  if (!message.guildId || message.author.bot) {
    return;
  }

  const settings = deps.db.getGuildSettings(message.guildId);
  if (!settings?.channelId || !settings.outputChannelId || settings.channelId !== message.channelId) {
    return;
  }

  const attendCode = parseAttendCode(message.content);
  if (!attendCode) {
    return;
  }

  const sessions = deps.db.listUserSessions();
  if (sessions.length === 0) {
    await sendToConfiguredChannel(message, settings.outputChannelId, [
      "登録済み respon credential がありません。"
    ]);
    return;
  }

  const results = await mapWithConcurrency(sessions, deps.config.responConcurrency, async (record) => {
    try {
      const credential = loadStoredCredential(record.encryptedSession, deps.config);
      const output = await deps.responClient.submitAttendCode({
        discordUserId: record.discordUserId,
        credential,
        attendCode
      });
      return { discordUserId: record.discordUserId, ...output } satisfies SubmitResult;
    } catch (error) {
      return {
        discordUserId: record.discordUserId,
        status: "failed",
        reason: error instanceof Error ? error.message : "unknown error"
      } satisfies SubmitResult;
    }
  });

  await sendToConfiguredChannel(message, settings.outputChannelId, summarizeResults(results));
  await notifyUnexpectedResults(message, settings.outputChannelId, attendCode, results);
}

export function summarizeResults(results: SubmitResult[]): string[] {
  const success = results.filter((result) => result.status === "success");
  const reauth = results.filter((result) => result.status === "reauth_required");
  const unexpected = results.filter((result) => result.status === "unexpected_page");
  const failed = results.filter((result) => result.status === "failed");

  return chunkLines([
    "respon 提出結果",
    ...formatResultGroup("成功", success),
    ...formatResultGroup("再ログイン必要", reauth),
    ...formatResultGroup("想定外の画面", unexpected),
    ...formatResultGroup("失敗", failed)
  ]);
}

function formatResultGroup(label: string, results: SubmitResult[]): string[] {
  if (results.length === 0) {
    return [`${label}: 0`];
  }

  const mentions = results.map((result) => `<@${result.discordUserId}>`);
  const lines: string[] = [];
  let currentLine = `${label}: ${results.length}`;

  for (const mention of mentions) {
    const separator = currentLine.endsWith(`${results.length}`) ? " " : ", ";
    const nextLine = `${currentLine}${separator}${mention}`;
    if (nextLine.length > 1800) {
      lines.push(currentLine);
      currentLine = `${label}: ${results.length} ${mention}`;
    } else {
      currentLine = nextLine;
    }
  }

  lines.push(currentLine);
  return lines;
}

function chunkLines(lines: string[]): string[] {
  const chunks: string[] = [];
  let current = "";

  for (const line of lines) {
    const next = current.length === 0 ? line : `${current}\n${line}`;
    if (next.length > 1900) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

async function sendToConfiguredChannel(
  message: Message,
  channelId: string,
  contents: string[]
): Promise<void> {
  const channel = await resolveSendableChannel(message, channelId);
  if (!channel) {
    console.error("configured output channel is not sendable", { channelId });
    return;
  }

  for (const content of contents) {
    await channel.send(content);
  }
}

async function resolveSendableChannel(
  message: Message,
  channelId: string
): Promise<(GuildBasedChannel & { send: (content: string) => Promise<unknown> }) | null> {
  const channel =
    message.channelId === channelId
      ? message.channel
      : await message.client.channels.fetch(channelId).catch(() => null);
  if (channel && "send" in channel && typeof channel.send === "function") {
    return channel as GuildBasedChannel & { send: (content: string) => Promise<unknown> };
  }
  return null;
}

async function notifyUnexpectedResults(
  message: Message,
  channelId: string,
  attendCode: string,
  results: SubmitResult[]
): Promise<void> {
  const unexpectedResults = results.filter((result) => result.status === "unexpected_page");
  const channel = await resolveSendableChannel(message, channelId);
  if (!channel) {
    console.error("configured output channel is not sendable for unexpected-page details", {
      channelId
    });
    return;
  }

  for (const result of unexpectedResults) {
    const reason = result.reason ?? "詳細な理由は取得できませんでした。";
    const content = [
      `<@${result.discordUserId}>`,
      "respon 提出で想定外の画面になりました。",
      `受付番号: ${attendCode}`,
      `理由: ${reason}`,
      "無効な受付番号、respon 側のエラー表示、または画面構成の違いの可能性があります。"
    ].join("\n");

    try {
      await channel.send(content);
    } catch (error) {
      console.error("failed to send unexpected-page details", {
        discordUserId: result.discordUserId,
        error: redactError(error)
      });
    }
  }
}

function redactError(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return error;
  }

  return {
    name: error.name,
    message: error.message
  };
}

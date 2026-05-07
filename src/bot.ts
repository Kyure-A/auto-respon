import {
  Client,
  Events,
  GatewayIntentBits,
  type ChatInputCommandInteraction,
  type Message
} from "discord.js";
import type { AppConfig } from "./config.js";
import { handleResponCommand, loadStoredSession } from "./commands.js";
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
    if (!interaction.isChatInputCommand() || interaction.commandName !== "respon") {
      return;
    }

    await handleResponCommand(interaction as ChatInputCommandInteraction, deps).catch(async (error) => {
      console.error("respon command failed", redactError(error));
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
  if (!settings?.channelId || settings.channelId !== message.channelId) {
    return;
  }

  const attendCode = parseAttendCode(message.content);
  if (!attendCode) {
    return;
  }

  const sessions = deps.db.listUserSessions();
  if (sessions.length === 0) {
    await message.reply("登録済み respon session がありません。");
    return;
  }

  const results = await mapWithConcurrency(sessions, deps.config.responConcurrency, async (record) => {
    try {
      const session = loadStoredSession(record.encryptedSession, deps.config);
      const output = await deps.responClient.submitAttendCode({
        discordUserId: record.discordUserId,
        session,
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

  await message.reply(summarizeResults(results));
}

function summarizeResults(results: SubmitResult[]): string {
  const success = results.filter((result) => result.status === "success").length;
  const reauth = results.filter((result) => result.status === "reauth_required").length;
  const unexpected = results.filter((result) => result.status === "unexpected_page").length;
  const failed = results.filter((result) => result.status === "failed").length;

  return [
    "respon 提出結果",
    `成功: ${success}`,
    `再ログイン必要: ${reauth}`,
    `想定外の画面: ${unexpected}`,
    `失敗: ${failed}`
  ].join("\n");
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

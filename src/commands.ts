import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { AppConfig } from "./config.js";
import { decryptJson, encryptJson } from "./crypto.js";
import type { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";
import type { StoredSession } from "./types.js";

export const registerCommand = new SlashCommandBuilder()
  .setName("register")
  .setDescription("Register your respon session cookies");

export const setChannelCommand = new SlashCommandBuilder()
  .setName("set-channel")
  .setDescription("Use this channel for reading attendance codes and posting results")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export const statusCommand = new SlashCommandBuilder()
  .setName("status")
  .setDescription("Show your respon registration and channel configuration status");

export const commands = [registerCommand, setChannelCommand, statusCommand];

export type CommandDeps = {
  config: AppConfig;
  db: AppDatabase;
  responClient: ResponClient;
};

export async function handleCommand(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  if (interaction.commandName === "set-channel") {
    await handleChannelSet(interaction, deps);
    return;
  }

  if (interaction.commandName === "register") {
    await handleLogin(interaction, deps);
    return;
  }

  if (interaction.commandName === "status") {
    await handleStatus(interaction, deps);
    return;
  }

  await interaction.reply({ ephemeral: true, content: "Unknown command." });
}

async function handleChannelSet(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({
      ephemeral: true,
      content: "この設定には Manage Server 権限が必要です。"
    });
    return;
  }

  if (!interaction.inGuild() || !interaction.channelId) {
    await interaction.reply({
      ephemeral: true,
      content: "このコマンドは Discord サーバー内のテキストチャンネルで実行してください。"
    });
    return;
  }

  deps.db.upsertGuildSettings({
    guildId: interaction.guildId ?? deps.config.discordGuildId,
    channelId: interaction.channelId,
    outputChannelId: interaction.channelId,
    responBaseUrl: deps.config.responBaseUrl,
    responSystemId: deps.config.responSystemId
  });

  await interaction.reply({
    ephemeral: true,
    content: `このチャンネル <#${interaction.channelId}> を respon 受付番号の読み取り・結果投稿チャンネルに設定しました。`
  });
}

async function handleStatus(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  const session = deps.db.getUserSession(interaction.user.id);
  const settings = deps.db.getGuildSettings(interaction.guildId ?? deps.config.discordGuildId);
  const channelStatus =
    settings?.channelId && settings.outputChannelId
      ? `読み取り/投稿チャンネル: <#${settings.channelId}>`
      : "読み取り/投稿チャンネル: 未設定";

  await interaction.reply({
    ephemeral: true,
    content: [
      session
        ? `respon session: 登録済み（最終確認: ${session.verifiedAt}）`
        : "respon session: 未登録",
      channelStatus
    ].join("\n")
  });
}

async function handleLogin(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  await interaction.reply({
    ephemeral: true,
    content:
      "Bot ホスト上で respon ログイン用ブラウザを開きます。ログイン完了までこの処理を待機します。"
  });

  try {
    const result = await deps.responClient.manualLogin();
    const verified = await deps.responClient.verifySession(result.session);
    if (!verified) {
      await interaction.followUp({
        ephemeral: true,
        content: "ログイン済み session を確認できませんでした。もう一度 `/register` を実行してください。"
      });
      return;
    }

    saveStoredSession(interaction.user.id, result.session, deps);
    await interaction.followUp({
      ephemeral: true,
      content: "respon session を保存しました。"
    });
  } catch (error) {
    await interaction.followUp({
      ephemeral: true,
      content: `respon login に失敗しました: ${error instanceof Error ? error.message : "unknown error"}`
    });
  }
}

function saveStoredSession(discordUserId: string, session: StoredSession, deps: CommandDeps): void {
  deps.db.saveUserSession({
    discordUserId,
    encryptedSession: encryptJson(session, deps.config.encryptionKey),
    displayName: session.displayName
  });
}

export function loadStoredSession(encryptedSession: string, config: AppConfig): StoredSession {
  return decryptJson<StoredSession>(encryptedSession, config.encryptionKey);
}

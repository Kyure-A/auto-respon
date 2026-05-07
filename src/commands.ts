import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { AppConfig } from "./config.js";
import { decryptJson, encryptJson } from "./crypto.js";
import type { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";
import type { StoredSession } from "./types.js";

export const responCommand = new SlashCommandBuilder()
  .setName("respon")
  .setDescription("Manage respon auto submission")
  .addSubcommand((subcommand) =>
    subcommand.setName("login").setDescription("Open a manual respon login and store session cookies")
  )
  .addSubcommand((subcommand) =>
    subcommand.setName("logout").setDescription("Remove your stored respon session")
  )
  .addSubcommand((subcommand) =>
    subcommand.setName("status").setDescription("Show your stored respon session status")
  )
  .addSubcommandGroup((group) =>
    group
      .setName("channel")
      .setDescription("Configure the attendance-code channel")
      .addSubcommand((subcommand) =>
        subcommand
          .setName("set")
          .setDescription("Set channels for reading codes and posting results")
          .addChannelOption((option) =>
            option
              .setName("read-channel")
              .setDescription("Channel to read 9-digit respon attendance codes from")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true)
          )
          .addChannelOption((option) =>
            option
              .setName("post-channel")
              .setDescription("Channel to post submission results to")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true)
          )
      )
  );

export type CommandDeps = {
  config: AppConfig;
  db: AppDatabase;
  responClient: ResponClient;
};

export async function handleResponCommand(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  const group = interaction.options.getSubcommandGroup(false);
  const subcommand = interaction.options.getSubcommand();

  if (group === "channel" && subcommand === "set") {
    await handleChannelSet(interaction, deps);
    return;
  }

  if (subcommand === "login") {
    await handleLogin(interaction, deps);
    return;
  }

  if (subcommand === "logout") {
    const deleted = deps.db.deleteUserSession(interaction.user.id);
    await interaction.reply({
      ephemeral: true,
      content: deleted ? "保存済み respon session を削除しました。" : "保存済み respon session はありません。"
    });
    return;
  }

  if (subcommand === "status") {
    const session = deps.db.getUserSession(interaction.user.id);
    await interaction.reply({
      ephemeral: true,
      content: session
        ? `respon session は登録済みです。最終確認: ${session.verifiedAt}`
        : "respon session は未登録です。`/respon login` を実行してください。"
    });
    return;
  }

  await interaction.reply({ ephemeral: true, content: "Unknown respon command." });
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

  const readChannel = interaction.options.getChannel("read-channel", true);
  const postChannel = interaction.options.getChannel("post-channel", true);
  deps.db.upsertGuildSettings({
    guildId: interaction.guildId ?? deps.config.discordGuildId,
    channelId: readChannel.id,
    outputChannelId: postChannel.id,
    responBaseUrl: deps.config.responBaseUrl,
    responSystemId: deps.config.responSystemId
  });

  await interaction.reply({
    ephemeral: true,
    content: `respon 受付番号の読み取りチャンネルを <#${readChannel.id}>、結果投稿チャンネルを <#${postChannel.id}> に設定しました。`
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
        content: "ログイン済み session を確認できませんでした。もう一度 `/respon login` を実行してください。"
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

import {
  ActionRowBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction
} from "discord.js";
import type { AppConfig } from "./config.js";
import { decryptJson, encryptJson } from "./crypto.js";
import type { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";
import type { StoredCredential } from "./types.js";

export const REGISTER_MODAL_ID = "register-credential";
const USER_ID_INPUT_ID = "respon-user-id";
const PASSWORD_INPUT_ID = "respon-password";

export const registerCommand = new SlashCommandBuilder()
  .setName("register")
  .setDescription("Register your respon login credential");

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
    await showRegisterModal(interaction, deps);
    return;
  }

  if (interaction.commandName === "status") {
    await handleStatus(interaction, deps);
    return;
  }

  await interaction.reply({ ephemeral: true, content: "Unknown command." });
}

export async function handleRegisterModal(
  interaction: ModalSubmitInteraction,
  deps: CommandDeps
): Promise<void> {
  const userId = interaction.fields.getTextInputValue(USER_ID_INPUT_ID).trim();
  const password = interaction.fields.getTextInputValue(PASSWORD_INPUT_ID);
  if (!userId || !password) {
    await interaction.reply({
      ephemeral: true,
      content: "User ID と password の両方を入力してください。"
    });
    return;
  }

  saveStoredCredential(interaction.user.id, { userId, password, displayName: null }, deps);
  await interaction.reply({
    ephemeral: true,
    content: "respon credential を暗号化して保存しました。実際に提出できるかは受付番号投稿時に判定します。"
  });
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
        ? `respon credential: 登録済み（最終更新: ${session.verifiedAt}）`
        : "respon credential: 未登録",
      channelStatus
    ].join("\n")
  });
}

async function showRegisterModal(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  const modal = new ModalBuilder()
    .setCustomId(REGISTER_MODAL_ID)
    .setTitle("respon credential 登録")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId(USER_ID_INPUT_ID)
          .setLabel("User ID")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder("UTID-13 または UTID-NAME")
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId(PASSWORD_INPUT_ID)
          .setLabel("Password")
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
      )
    );

  await interaction.showModal(modal);
}

function saveStoredCredential(discordUserId: string, credential: StoredCredential, deps: CommandDeps): void {
  deps.db.saveUserSession({
    discordUserId,
    encryptedSession: encryptJson(credential, deps.config.encryptionKey),
    displayName: credential.displayName
  });
}

export function loadStoredCredential(encryptedSession: string, config: AppConfig): StoredCredential {
  return decryptJson<StoredCredential>(encryptedSession, config.encryptionKey);
}

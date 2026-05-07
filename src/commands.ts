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
import type { StoredSession } from "./types.js";

export const REGISTER_MODAL_ID = "register-session-cookie";
const SESSION_COOKIE_INPUT_ID = "session-cookie-value";

export const registerCommand = new SlashCommandBuilder()
  .setName("register")
  .setDescription("Register your respon SESSION cookie");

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
  const cookieValue = parseSessionCookieValue(
    interaction.fields.getTextInputValue(SESSION_COOKIE_INPUT_ID)
  );
  if (!cookieValue) {
    await interaction.reply({
      ephemeral: true,
      content: "SESSION cookie value を読み取れませんでした。`SESSION=...` または value のみを貼ってください。"
    });
    return;
  }

  const session = createStoredSessionFromCookie(cookieValue, deps.config);
  const sessionCheck = await deps.responClient.checkSession(session);
  if (!sessionCheck.ok) {
    await interaction.reply({
      ephemeral: true,
      content:
        [
          "この SESSION cookie は respon で認証済みとして確認できませんでした。",
          formatSessionCheck(sessionCheck),
          "確認してください:",
          "1. `https://atmnb.tsukuba.ac.jp/attend/tsukuba` にログイン済みのブラウザから取得した値か",
          "2. Cookie 名が `SESSION` の行か",
          "3. `Value` だけ、または `SESSION:\"...\"` の形式で貼っているか",
          "4. コピー後にログアウト・再ログインしていないか"
        ].join("\n")
    });
    return;
  }

  saveStoredSession(interaction.user.id, session, deps);
  await interaction.reply({
    ephemeral: true,
    content: "respon SESSION cookie を保存しました。"
  });
}

function formatSessionCheck(sessionCheck: {
  httpStatus?: number;
  responStatus?: string;
  reason?: string;
}): string {
  return [
    `HTTP status: ${sessionCheck.httpStatus ?? "unknown"}`,
    `respon status: ${sessionCheck.responStatus ?? "unknown"}`,
    `reason: ${sessionCheck.reason ?? "unknown"}`
  ].join("\n");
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

async function showRegisterModal(
  interaction: ChatInputCommandInteraction,
  deps: CommandDeps
): Promise<void> {
  const origin = new URL(deps.config.responBaseUrl).host;
  const modal = new ModalBuilder()
    .setCustomId(REGISTER_MODAL_ID)
    .setTitle("respon SESSION cookie 登録")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId(SESSION_COOKIE_INPUT_ID)
          .setLabel("SESSION の Value を貼り付け")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder(`DevTools > Application > Cookies > ${origin} > SESSION`)
      )
    );

  await interaction.showModal(modal);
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

export function parseSessionCookieValue(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const pairMatch = trimmed.match(/(?:^|;\s*)SESSION=([^;\s]+)/);
  if (pairMatch?.[1]) {
    return pairMatch[1].replace(/^["']|["']$/g, "");
  }

  const colonMatch = trimmed.match(/^SESSION:\s*["']?([^"']+)["']?$/);
  if (colonMatch?.[1]) {
    return colonMatch[1].trim();
  }

  return trimmed.replace(/^["']|["']$/g, "");
}

function createStoredSessionFromCookie(cookieValue: string, config: AppConfig): StoredSession {
  return {
    cookies: [
      {
        name: "SESSION",
        value: cookieValue,
        domain: new URL(config.responBaseUrl).hostname,
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    ],
    displayName: null
  };
}

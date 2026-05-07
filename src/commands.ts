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
  const cookies = parseCookieInput(
    interaction.fields.getTextInputValue(SESSION_COOKIE_INPUT_ID)
  );
  if (cookies.length === 0) {
    await interaction.reply({
      ephemeral: true,
      content:
        "Cookie を読み取れませんでした。`Cookie: ...`、`SESSION=...`、`SESSION:\"...\"`、または value のみを貼ってください。"
    });
    return;
  }

  const session = createStoredSessionFromCookies(cookies, deps.config);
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
          "2. 可能なら Network タブの `/api/authcheck` request から `Cookie` header 全体をコピーしているか",
          "3. `Cookie: ...`、`SESSION:\"...\"`、`SESSION=...`、value だけのいずれかで貼っているか",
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
          .setLabel("Cookie header または SESSION value")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder(`推奨: Network > /api/authcheck > Request Headers > Cookie`)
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
  return parseCookieInput(input).find((cookie) => cookie.name === "SESSION")?.value ?? null;
}

export function parseCookieInput(input: string): Array<{ name: string; value: string }> {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const jsonCookieHeader = extractCookieHeaderFromJson(trimmed);
  if (jsonCookieHeader) {
    return parseCookieInput(jsonCookieHeader);
  }

  const withoutCookieLabel = trimmed.replace(/^Cookie:\s*/i, "");
  if (withoutCookieLabel.includes("=") && withoutCookieLabel.includes(";")) {
    return withoutCookieLabel
      .split(";")
      .map((part) => parseCookiePair(part.trim()))
      .filter((cookie): cookie is { name: string; value: string } => cookie !== null);
  }

  const pairMatch = withoutCookieLabel.match(/^SESSION=([^;\s]+)$/);
  if (pairMatch?.[1]) {
    return [{ name: "SESSION", value: pairMatch[1].replace(/^["']|["']$/g, "") }];
  }

  const colonMatch = withoutCookieLabel.match(/^SESSION:\s*["']?([^"']+)["']?$/);
  if (colonMatch?.[1]) {
    return [{ name: "SESSION", value: colonMatch[1].trim() }];
  }

  return [{ name: "SESSION", value: withoutCookieLabel.replace(/^["']|["']$/g, "") }];
}

function extractCookieHeaderFromJson(input: string): string | null {
  if (!input.startsWith("{")) {
    return null;
  }

  try {
    const parsed = JSON.parse(input) as unknown;
    const headers = findHeaderArray(parsed);
    const cookieHeader = headers?.find(
      (header) => header.name.toLowerCase() === "cookie"
    );
    return cookieHeader?.value ?? null;
  } catch {
    return null;
  }
}

function findHeaderArray(value: unknown): Array<{ name: string; value: string }> | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const object = value as Record<string, unknown>;
  if (Array.isArray(object.headers) && isHeaderArray(object.headers)) {
    return object.headers;
  }

  for (const nested of Object.values(object)) {
    const headers = findHeaderArray(nested);
    if (headers) {
      return headers;
    }
  }

  return null;
}

function isHeaderArray(value: unknown[]): value is Array<{ name: string; value: string }> {
  return value.every(
    (item) =>
      item !== null &&
      typeof item === "object" &&
      typeof (item as Record<string, unknown>).name === "string" &&
      typeof (item as Record<string, unknown>).value === "string"
  );
}

function parseCookiePair(input: string): { name: string; value: string } | null {
  const index = input.indexOf("=");
  if (index <= 0) {
    return null;
  }

  const name = input.slice(0, index).trim();
  const value = input.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  if (!name || !value) {
    return null;
  }
  return { name, value };
}

function createStoredSessionFromCookies(
  cookies: Array<{ name: string; value: string }>,
  config: AppConfig
): StoredSession {
  const domain = new URL(config.responBaseUrl).hostname;
  return {
    cookies: cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain,
      path: "/",
      expires: -1,
      httpOnly: true,
      secure: true,
      sameSite: "Lax"
    })),
    displayName: null
  };
}

import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import Database from "better-sqlite3";
import type { AppConfig } from "./config.js";
import type { GuildSettings, UserSessionRecord } from "./types.js";

export class AppDatabase {
  private readonly db: Database.Database;

  constructor(config: Pick<AppConfig, "databaseUrl">) {
    const filename = databaseFilename(config.databaseUrl);
    mkdirSync(dirname(filename), { recursive: true });
    this.db = new Database(filename);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  upsertGuildSettings(input: {
    guildId: string;
    channelId?: string | null;
    outputChannelId?: string | null;
    responBaseUrl: string;
    responSystemId: string;
  }): void {
    this.db
      .prepare(
        `
        INSERT INTO guild_settings (
          guild_id, channel_id, output_channel_id, respon_base_url, respon_system_id, created_at, updated_at
        )
        VALUES (@guildId, @channelId, @outputChannelId, @responBaseUrl, @responSystemId, datetime('now'), datetime('now'))
        ON CONFLICT(guild_id) DO UPDATE SET
          channel_id = COALESCE(excluded.channel_id, guild_settings.channel_id),
          output_channel_id = COALESCE(excluded.output_channel_id, guild_settings.output_channel_id),
          respon_base_url = excluded.respon_base_url,
          respon_system_id = excluded.respon_system_id,
          updated_at = datetime('now')
        `
      )
      .run({
        guildId: input.guildId,
        channelId: input.channelId ?? null,
        outputChannelId: input.outputChannelId ?? null,
        responBaseUrl: input.responBaseUrl,
        responSystemId: input.responSystemId
      });
  }

  getGuildSettings(guildId: string): GuildSettings | null {
    const row = this.db
      .prepare("SELECT * FROM guild_settings WHERE guild_id = ?")
      .get(guildId) as GuildSettingsRow | undefined;
    return row ? mapGuildSettings(row) : null;
  }

  saveUserSession(input: {
    discordUserId: string;
    encryptedSession: string;
    displayName: string | null;
  }): void {
    this.db
      .prepare(
        `
        INSERT INTO user_sessions (
          discord_user_id, encrypted_session, display_name, verified_at, created_at, updated_at
        )
        VALUES (@discordUserId, @encryptedSession, @displayName, datetime('now'), datetime('now'), datetime('now'))
        ON CONFLICT(discord_user_id) DO UPDATE SET
          encrypted_session = excluded.encrypted_session,
          display_name = excluded.display_name,
          verified_at = datetime('now'),
          updated_at = datetime('now')
        `
      )
      .run(input);
  }

  getUserSession(discordUserId: string): UserSessionRecord | null {
    const row = this.db
      .prepare("SELECT * FROM user_sessions WHERE discord_user_id = ?")
      .get(discordUserId) as UserSessionRow | undefined;
    return row ? mapUserSession(row) : null;
  }

  deleteUserSession(discordUserId: string): boolean {
    const result = this.db
      .prepare("DELETE FROM user_sessions WHERE discord_user_id = ?")
      .run(discordUserId);
    return result.changes > 0;
  }

  listUserSessions(): UserSessionRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM user_sessions ORDER BY created_at ASC")
      .all() as UserSessionRow[];
    return rows.map(mapUserSession);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        channel_id TEXT,
        output_channel_id TEXT,
        respon_base_url TEXT NOT NULL,
        respon_system_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        discord_user_id TEXT PRIMARY KEY,
        encrypted_session TEXT NOT NULL,
        display_name TEXT,
        verified_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const columns = this.db
      .prepare("PRAGMA table_info(guild_settings)")
      .all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "output_channel_id")) {
      this.db.exec("ALTER TABLE guild_settings ADD COLUMN output_channel_id TEXT");
    }
  }
}

type GuildSettingsRow = {
  guild_id: string;
  channel_id: string | null;
  output_channel_id: string | null;
  respon_base_url: string;
  respon_system_id: string;
  created_at: string;
  updated_at: string;
};

type UserSessionRow = {
  discord_user_id: string;
  encrypted_session: string;
  display_name: string | null;
  verified_at: string;
  created_at: string;
  updated_at: string;
};

function mapGuildSettings(row: GuildSettingsRow): GuildSettings {
  return {
    guildId: row.guild_id,
    channelId: row.channel_id,
    outputChannelId: row.output_channel_id,
    responBaseUrl: row.respon_base_url,
    responSystemId: row.respon_system_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapUserSession(row: UserSessionRow): UserSessionRecord {
  return {
    discordUserId: row.discord_user_id,
    encryptedSession: row.encrypted_session,
    displayName: row.display_name,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function databaseFilename(databaseUrl: string): string {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error("Only file: SQLite DATABASE_URL values are supported");
  }

  const path = databaseUrl.slice("file:".length);
  return resolve(process.cwd(), path);
}

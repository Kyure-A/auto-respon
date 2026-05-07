import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().regex(/^\d{17,20}$/, "DISCORD_CLIENT_ID must be a Discord snowflake ID"),
  DISCORD_GUILD_ID: z.string().regex(/^\d{17,20}$/, "DISCORD_GUILD_ID must be a Discord snowflake ID"),
  RESPON_BASE_URL: z.string().url(),
  RESPON_SYSTEM_ID: z.string().min(1),
  RESPON_ATTEND_PATH: z.string().optional(),
  ENCRYPTION_KEY: z.string().min(1),
  DATABASE_URL: z.string().default("file:./data/bot.sqlite"),
  RESPON_CONCURRENCY: z.coerce.number().int().positive().default(2),
  RESPON_LOGIN_TIMEOUT_MS: z.coerce.number().int().positive().default(300_000),
  PLAYWRIGHT_HEADLESS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true")
});

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.parse(env);
  const baseUrl = parsed.RESPON_BASE_URL.replace(/\/+$/, "");
  const attendPath =
    parsed.RESPON_ATTEND_PATH && parsed.RESPON_ATTEND_PATH.length > 0
      ? normalizePath(parsed.RESPON_ATTEND_PATH)
      : `/attend/${parsed.RESPON_SYSTEM_ID}`;

  return {
    discordToken: parsed.DISCORD_TOKEN,
    discordClientId: parsed.DISCORD_CLIENT_ID,
    discordGuildId: parsed.DISCORD_GUILD_ID,
    responBaseUrl: baseUrl,
    responSystemId: parsed.RESPON_SYSTEM_ID,
    responAttendPath: attendPath,
    responAttendUrl: `${baseUrl}${attendPath}`,
    encryptionKey: parsed.ENCRYPTION_KEY,
    databaseUrl: parsed.DATABASE_URL,
    responConcurrency: parsed.RESPON_CONCURRENCY,
    responLoginTimeoutMs: parsed.RESPON_LOGIN_TIMEOUT_MS,
    playwrightHeadless: parsed.PLAYWRIGHT_HEADLESS
  };
}

function normalizePath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

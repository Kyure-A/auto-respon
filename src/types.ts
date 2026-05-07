import type { Cookie } from "playwright";

export type StoredSession = {
  cookies: Cookie[];
  displayName: string | null;
};

export type UserSessionRecord = {
  discordUserId: string;
  encryptedSession: string;
  displayName: string | null;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type GuildSettings = {
  guildId: string;
  channelId: string | null;
  outputChannelId: string | null;
  responBaseUrl: string;
  responSystemId: string;
  createdAt: string;
  updatedAt: string;
};

export type SubmitStatus = "success" | "reauth_required" | "unexpected_page" | "failed";

export type SubmitResult = {
  discordUserId: string;
  status: SubmitStatus;
  reason?: string;
};

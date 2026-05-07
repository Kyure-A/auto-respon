import { describe, expect, it, vi } from "vitest";
import { handleMessage, type BotDeps } from "./bot.js";
import type { AppConfig } from "./config.js";
import { encryptJson } from "./crypto.js";
import type { StoredSession } from "./types.js";

const config = {
  discordGuildId: "guild",
  encryptionKey: "secret",
  responConcurrency: 2
} as AppConfig;

describe("handleMessage", () => {
  it("submits a valid attendance code for registered sessions only", async () => {
    const session: StoredSession = { cookies: [], displayName: null };
    const submitAttendCode = vi.fn().mockResolvedValue({ status: "success" });
    const reply = vi.fn();
    const deps = {
      config,
      db: {
        getGuildSettings: () => ({ channelId: "target" }),
        listUserSessions: () => [
          {
            discordUserId: "user-1",
            encryptedSession: encryptJson(session, config.encryptionKey),
            displayName: null,
            verifiedAt: "now",
            createdAt: "now",
            updatedAt: "now"
          }
        ]
      },
      responClient: { submitAttendCode }
    } as unknown as BotDeps;

    await handleMessage(
      {
        guildId: "guild",
        channelId: "target",
        content: "123456789",
        author: { bot: false },
        reply
      } as never,
      deps
    );

    expect(submitAttendCode).toHaveBeenCalledWith({
      discordUserId: "user-1",
      session,
      attendCode: "123456789"
    });
    expect(reply).toHaveBeenCalledWith(expect.stringContaining("成功: 1"));
  });

  it("ignores non-target channels and invalid messages", async () => {
    const submitAttendCode = vi.fn();
    const deps = {
      config,
      db: {
        getGuildSettings: () => ({ channelId: "target" }),
        listUserSessions: () => []
      },
      responClient: { submitAttendCode }
    } as unknown as BotDeps;

    await handleMessage(
      {
        guildId: "guild",
        channelId: "other",
        content: "123456789",
        author: { bot: false },
        reply: vi.fn()
      } as never,
      deps
    );
    await handleMessage(
      {
        guildId: "guild",
        channelId: "target",
        content: "hello",
        author: { bot: false },
        reply: vi.fn()
      } as never,
      deps
    );

    expect(submitAttendCode).not.toHaveBeenCalled();
  });
});

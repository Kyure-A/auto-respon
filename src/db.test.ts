import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AppDatabase } from "./db.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("AppDatabase", () => {
  it("stores guild settings and user sessions", () => {
    const dir = mkdtempSync(join(tmpdir(), "auto-respon-"));
    tempDirs.push(dir);
    const db = new AppDatabase({ databaseUrl: `file:${join(dir, "bot.sqlite")}` });

    db.upsertGuildSettings({
      guildId: "guild",
      channelId: "read-channel",
      outputChannelId: "post-channel",
      responBaseUrl: "https://atmnb.tsukuba.ac.jp",
      responSystemId: "tsukuba"
    });
    db.saveUserSession({
      discordUserId: "user",
      encryptedSession: "encrypted",
      displayName: "User"
    });

    expect(db.getGuildSettings("guild")?.channelId).toBe("read-channel");
    expect(db.getGuildSettings("guild")?.outputChannelId).toBe("post-channel");
    expect(db.getUserSession("user")?.displayName).toBe("User");
    expect(db.listUserSessions()).toHaveLength(1);

    db.close();
  });
});

import { describe, expect, it, vi } from "vitest";
import { handleCommand, type CommandDeps } from "./commands.js";
import type { AppConfig } from "./config.js";

const config = {
  discordGuildId: "guild",
  responBaseUrl: "https://atmnb.tsukuba.ac.jp",
  responSystemId: "tsukuba"
} as AppConfig;

describe("handleCommand", () => {
  it("sets the current channel as both read and post channel", async () => {
    const upsertGuildSettings = vi.fn();
    const reply = vi.fn();

    await handleCommand(
      {
        commandName: "set-channel",
        inGuild: () => true,
        guildId: "guild",
        channelId: "current-channel",
        memberPermissions: { has: vi.fn().mockReturnValue(true) },
        reply
      } as never,
      {
        config,
        db: { upsertGuildSettings },
        responClient: {}
      } as unknown as CommandDeps
    );

    expect(upsertGuildSettings).toHaveBeenCalledWith({
      guildId: "guild",
      channelId: "current-channel",
      outputChannelId: "current-channel",
      responBaseUrl: "https://atmnb.tsukuba.ac.jp",
      responSystemId: "tsukuba"
    });
    expect(reply).toHaveBeenCalledWith({
      ephemeral: true,
      content:
        "このチャンネル <#current-channel> を respon 受付番号の読み取り・結果投稿チャンネルに設定しました。"
    });
  });

  it("shows registration and channel status", async () => {
    const reply = vi.fn();

    await handleCommand(
      {
        commandName: "status",
        guildId: "guild",
        user: { id: "user" },
        reply
      } as never,
      {
        config,
        db: {
          getUserSession: vi.fn().mockReturnValue({
            discordUserId: "user",
            encryptedSession: "encrypted",
            displayName: null,
            verifiedAt: "2026-05-07 09:00:00",
            createdAt: "2026-05-07 09:00:00",
            updatedAt: "2026-05-07 09:00:00"
          }),
          getGuildSettings: vi.fn().mockReturnValue({
            guildId: "guild",
            channelId: "channel",
            outputChannelId: "channel",
            responBaseUrl: "https://atmnb.tsukuba.ac.jp",
            responSystemId: "tsukuba",
            createdAt: "2026-05-07 09:00:00",
            updatedAt: "2026-05-07 09:00:00"
          })
        },
        responClient: {}
      } as unknown as CommandDeps
    );

    expect(reply).toHaveBeenCalledWith({
      ephemeral: true,
      content: [
        "respon session: 登録済み（最終確認: 2026-05-07 09:00:00）",
        "読み取り/投稿チャンネル: <#channel>"
      ].join("\n")
    });
  });
});

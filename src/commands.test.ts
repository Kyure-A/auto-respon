import { describe, expect, it, vi } from "vitest";
import {
  handleCommand,
  handleRegisterModal,
  type CommandDeps
} from "./commands.js";
import type { AppConfig } from "./config.js";
import { decryptJson } from "./crypto.js";
import type { StoredCredential } from "./types.js";

const config = {
  discordGuildId: "guild",
  responBaseUrl: "https://atmnb.tsukuba.ac.jp",
  responSystemId: "tsukuba",
  encryptionKey: "secret"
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

  it("opens a modal for register", async () => {
    const showModal = vi.fn();

    await handleCommand(
      {
        commandName: "register",
        showModal
      } as never,
      {
        config,
        db: {},
        responClient: {}
      } as unknown as CommandDeps
    );

    expect(showModal).toHaveBeenCalledOnce();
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
        "respon credential: 登録済み（最終更新: 2026-05-07 09:00:00）",
        "読み取り/投稿チャンネル: <#channel>"
      ].join("\n")
    });
  });
});

describe("handleRegisterModal", () => {
  it("stores a submitted credential", async () => {
    const saveUserSession = vi.fn();
    const reply = vi.fn();
    const getTextInputValue = vi
      .fn()
      .mockReturnValueOnce("user-id")
      .mockReturnValueOnce("password-value");

    await handleRegisterModal(
      {
        user: { id: "user" },
        fields: { getTextInputValue },
        reply
      } as never,
      {
        config,
        db: { saveUserSession },
        responClient: {}
      } as unknown as CommandDeps
    );

    const saved = saveUserSession.mock.calls[0][0];
    expect(saved.discordUserId).toBe("user");
    expect(decryptJson<StoredCredential>(saved.encryptedSession, config.encryptionKey)).toEqual({
      userId: "user-id",
      password: "password-value",
      displayName: null
    });
    expect(reply).toHaveBeenCalledWith({
      ephemeral: true,
      content: "respon credential を暗号化して保存しました。実際に提出できるかは受付番号投稿時に判定します。"
    });
  });
});

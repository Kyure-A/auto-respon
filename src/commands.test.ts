import { describe, expect, it, vi } from "vitest";
import {
  handleCommand,
  handleRegisterModal,
  parseCookieInput,
  parseSessionCookieValue,
  type CommandDeps
} from "./commands.js";
import type { AppConfig } from "./config.js";
import { decryptJson } from "./crypto.js";
import type { StoredSession } from "./types.js";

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
        "respon session: 登録済み（最終確認: 2026-05-07 09:00:00）",
        "読み取り/投稿チャンネル: <#channel>"
      ].join("\n")
    });
  });
});

describe("handleRegisterModal", () => {
  it("verifies and stores a pasted SESSION cookie value", async () => {
    const checkSession = vi.fn().mockResolvedValue({ ok: true });
    const saveUserSession = vi.fn();
    const reply = vi.fn();

    await handleRegisterModal(
      {
        user: { id: "user" },
        fields: { getTextInputValue: vi.fn().mockReturnValue("SESSION=session-value") },
        reply
      } as never,
      {
        config,
        db: { saveUserSession },
        responClient: { checkSession }
      } as unknown as CommandDeps
    );

    expect(checkSession).toHaveBeenCalledWith({
      cookies: [
        {
          name: "SESSION",
          value: "session-value",
          domain: "atmnb.tsukuba.ac.jp",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: true,
          sameSite: "Lax"
        }
      ],
      displayName: null
    });
    const saved = saveUserSession.mock.calls[0][0];
    expect(saved.discordUserId).toBe("user");
    expect(
      decryptJson<StoredSession>(saved.encryptedSession, config.encryptionKey).cookies[0]?.value
    ).toBe("session-value");
    expect(reply).toHaveBeenCalledWith({
      ephemeral: true,
      content: "respon SESSION cookie を保存しました。"
    });
  });
});

describe("parseSessionCookieValue", () => {
  it("accepts either a raw value or a SESSION pair", () => {
    expect(parseSessionCookieValue("raw-value")).toBe("raw-value");
    expect(parseSessionCookieValue("SESSION=pair-value")).toBe("pair-value");
    expect(parseSessionCookieValue('SESSION: "colon-value"')).toBe("colon-value");
    expect(parseSessionCookieValue('SESSION:"colon-value"')).toBe("colon-value");
    expect(parseSessionCookieValue('"quoted-raw-value"')).toBe("quoted-raw-value");
    expect(parseSessionCookieValue("foo=bar; SESSION=pair-value; baz=qux")).toBe("pair-value");
    expect(parseSessionCookieValue("   ")).toBeNull();
  });
});

describe("parseCookieInput", () => {
  it("accepts a full Cookie header", () => {
    expect(parseCookieInput("Cookie: foo=bar; SESSION=session-value; baz=qux")).toEqual([
      { name: "foo", value: "bar" },
      { name: "SESSION", value: "session-value" },
      { name: "baz", value: "qux" }
    ]);
  });

  it("accepts Firefox copied request header JSON", () => {
    expect(
      parseCookieInput(
        JSON.stringify({
          requestHeaders: {
            headers: [
              { name: "Accept", value: "text/html" },
              { name: "Cookie", value: "bahamatoken=token; manabaurl=url; SESSION=session" }
            ]
          }
        })
      )
    ).toEqual([
      { name: "bahamatoken", value: "token" },
      { name: "manabaurl", value: "url" },
      { name: "SESSION", value: "session" }
    ]);
  });
});

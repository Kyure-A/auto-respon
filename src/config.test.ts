import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const baseEnv = {
  DISCORD_TOKEN: "token",
  DISCORD_CLIENT_ID: "1501740534551810209",
  DISCORD_GUILD_ID: "123456789012345678",
  RESPON_BASE_URL: "https://atmnb.tsukuba.ac.jp/",
  RESPON_SYSTEM_ID: "tsukuba",
  ENCRYPTION_KEY: "secret",
  DATABASE_URL: "file:./data/test.sqlite"
};

describe("loadConfig", () => {
  it("builds the default attend URL from base URL and system ID", () => {
    const config = loadConfig(baseEnv);
    expect(config.responBaseUrl).toBe("https://atmnb.tsukuba.ac.jp");
    expect(config.responAttendPath).toBe("/attend/tsukuba");
    expect(config.responAttendUrl).toBe("https://atmnb.tsukuba.ac.jp/attend/tsukuba");
  });

  it("uses an explicit attend path when provided", () => {
    const config = loadConfig({
      ...baseEnv,
      RESPON_ATTEND_PATH: "custom/attend"
    });
    expect(config.responAttendPath).toBe("/custom/attend");
    expect(config.responAttendUrl).toBe("https://atmnb.tsukuba.ac.jp/custom/attend");
  });

  it("rejects non-snowflake Discord IDs", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        DISCORD_GUILD_ID: "EiXwLKGknl7ukBe9Wwatx3e-OSBWI4ys"
      })
    ).toThrow(/DISCORD_GUILD_ID must be a Discord snowflake ID/);
  });
});

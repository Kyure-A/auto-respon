import { loadConfig } from "./config.js";
import { parseSessionCookieValue } from "./commands.js";
import { ResponClient } from "./responClient.js";
import type { StoredSession } from "./types.js";

const input = process.argv.slice(2).join(" ");
const cookieValue = parseSessionCookieValue(input);
if (!cookieValue) {
  console.error('Usage: npm run check-session -- \'SESSION:"..."\'');
  process.exit(1);
}

const config = loadConfig();
const responClient = new ResponClient(config);
const session: StoredSession = {
  cookies: [
    {
      name: "SESSION",
      value: cookieValue,
      domain: new URL(config.responBaseUrl).hostname,
      path: "/",
      expires: -1,
      httpOnly: true,
      secure: true,
      sameSite: "Lax"
    }
  ],
  displayName: null
};

const result = await responClient.checkSession(session);
console.log(
  JSON.stringify(
    {
      ok: result.ok,
      httpStatus: result.httpStatus,
      responStatus: result.responStatus,
      reason: result.reason
    },
    null,
    2
  )
);

process.exit(result.ok ? 0 : 1);

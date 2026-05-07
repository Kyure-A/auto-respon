import { loadConfig } from "./config.js";
import { parseCookieInput } from "./commands.js";

const input = process.argv.slice(2).join(" ");
const cookies = parseCookieInput(input);
if (cookies.length === 0) {
  console.error('Usage: npm run check-session -- \'Cookie: SESSION=...; other=...\'');
  process.exit(1);
}

const config = loadConfig();
console.log(
  JSON.stringify(
    {
      ok: cookies.some((cookie) => cookie.name === "SESSION"),
      responBaseUrl: config.responBaseUrl,
      cookieNames: cookies.map((cookie) => cookie.name),
      hasSession: cookies.some((cookie) => cookie.name === "SESSION")
    },
    null,
    2
  )
);

process.exit(cookies.some((cookie) => cookie.name === "SESSION") ? 0 : 1);

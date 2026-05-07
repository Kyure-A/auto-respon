import { loadConfig } from "./config.js";
import { encryptJson } from "./crypto.js";
import { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";

const discordUserId = parseDiscordUserId(process.argv.slice(2));
if (!discordUserId) {
  console.error("Usage: npm run login -- --discord-user-id <Discord user ID>");
  process.exit(1);
}

const config = loadConfig();
const db = new AppDatabase(config);
const responClient = new ResponClient(config);

try {
  console.log(`Opening respon login for Discord user ${discordUserId}.`);
  const result = await responClient.manualLogin();
  const verified = await responClient.verifySession(result.session);
  if (!verified) {
    throw new Error("Stored session did not pass respon authcheck");
  }

  db.saveUserSession({
    discordUserId,
    encryptedSession: encryptJson(result.session, config.encryptionKey),
    displayName: result.session.displayName
  });
  console.log("Saved respon session.");
} finally {
  db.close();
}

function parseDiscordUserId(args: string[]): string | null {
  const index = args.indexOf("--discord-user-id");
  if (index === -1) {
    return null;
  }
  return args[index + 1] ?? null;
}

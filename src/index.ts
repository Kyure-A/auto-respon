import { createBot } from "./bot.js";
import { loadConfig } from "./config.js";
import { AppDatabase } from "./db.js";
import { ResponClient } from "./responClient.js";

const config = loadConfig();
const db = new AppDatabase(config);
const responClient = new ResponClient(config);
const bot = createBot({ config, db, responClient });

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());

await bot.login(config.discordToken);

async function shutdown(): Promise<void> {
  bot.destroy();
  db.close();
  process.exit(0);
}

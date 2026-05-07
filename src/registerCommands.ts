import { REST, Routes } from "discord.js";
import { loadConfig } from "./config.js";
import { responCommand } from "./commands.js";

const config = loadConfig();
const rest = new REST({ version: "10" }).setToken(config.discordToken);

await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), {
  body: [responCommand.toJSON()]
});

console.log("Registered guild slash commands.");

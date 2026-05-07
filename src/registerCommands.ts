import { REST, Routes } from "discord.js";
import { loadConfig } from "./config.js";
import { commands } from "./commands.js";

const config = loadConfig();
const rest = new REST({ version: "10" }).setToken(config.discordToken);

await rest.put(Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId), {
  body: commands.map((command) => command.toJSON())
});

console.log("Registered guild slash commands.");

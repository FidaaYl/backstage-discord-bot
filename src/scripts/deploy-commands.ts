import { REST, Routes } from 'discord.js';
import { slashCommands } from '../commands/index.js';
import { loadEnv } from '../config/env.js';

export async function deployGuildCommands(
  token: string,
  clientId: string,
  guildId: string
): Promise<number> {
  const rest = new REST({ version: '10' }).setToken(token);
  const data = (await rest.put(
    Routes.applicationGuildCommands(clientId, guildId),
    { body: slashCommands }
  )) as unknown[];
  return Array.isArray(data) ? data.length : slashCommands.length;
}

if (process.argv[1]?.endsWith('deploy-commands.ts') || process.argv[1]?.endsWith('deploy-commands.js')) {
  const env = loadEnv();
  deployGuildCommands(env.token, env.clientId, env.guildId)
    .then((count) => {
      console.log(`✅ Deployed ${count} slash commands to guild ${env.guildId}.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Failed to deploy slash commands:', err);
      process.exit(1);
    });
}

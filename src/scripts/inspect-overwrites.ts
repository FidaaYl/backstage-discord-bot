import { Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { loadEnv } from '../config/env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  await new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, () => resolve());
    client.login(env.token).catch(reject);
  });

  try {
    const guild = await client.guilds.fetch(env.guildId);
    const roles = await guild.roles.fetch();
    const channels = await guild.channels.fetch();

    const targetIds = [
      '1568989125745320077', // SERVER INFO
      '1568989128899559525', // CHAT
      '1568989147379539988', // main-chat
      '1568989130279620783', // VOICE
      '1570045437015101450', // Public #2
      '1568989140551209022', // rules
    ];

    for (const id of targetIds) {
      const ch = channels.get(id);
      if (!ch || !('permissionOverwrites' in ch)) continue;
      console.log(`\nChannel: ${ch.name} (${ch.id})`);
      for (const ow of ch.permissionOverwrites.cache.values()) {
        const roleName = roles.get(ow.id)?.name ?? `user:${ow.id}`;
        const allowView = ow.allow.has(PermissionFlagsBits.ViewChannel);
        const denyView = ow.deny.has(PermissionFlagsBits.ViewChannel);
        const allowSend = ow.allow.has(PermissionFlagsBits.SendMessages);
        const denySend = ow.deny.has(PermissionFlagsBits.SendMessages);
        console.log(
          `  - ${roleName}: allowView=${allowView}, denyView=${denyView}, allowSend=${allowSend}, denySend=${denySend}`
        );
      }
    }
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

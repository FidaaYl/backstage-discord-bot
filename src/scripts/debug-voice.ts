import { Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { loadEnv } from '../config/env.js';
import { loadGuildConfig } from '../config/store.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const cfg = loadGuildConfig();
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
    ],
  });

  await new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, () => resolve());
    client.login(env.token).catch(reject);
  });

  try {
    const guild = await client.guilds.fetch(env.guildId);
    const roles = await guild.roles.fetch();
    const channels = await guild.channels.fetch();

    const everyone = guild.roles.everyone;
    const unverified = cfg ? roles.get(cfg.roles.unverifiedId) : null;
    const verified = cfg ? roles.get(cfg.roles.verifiedId) : null;

    console.log('\n=== BASE ROLE VOICE PERMISSIONS ===');
    for (const r of [everyone, unverified, verified]) {
      if (!r) continue;
      console.log(`${r.name}:`, {
        Connect: r.permissions.has(PermissionFlagsBits.Connect),
        Speak: r.permissions.has(PermissionFlagsBits.Speak),
        UseVAD: r.permissions.has(PermissionFlagsBits.UseVAD),
        ViewChannel: r.permissions.has(PermissionFlagsBits.ViewChannel),
      });
    }

    if (cfg) {
      const ids = [
        cfg.categories.verificationId,
        cfg.channels.waitingRoomId,
        ...cfg.channels.verifyRoomIds,
      ];
      console.log('\n=== VERIFICATION CHANNEL OVERWRITES ===');
      for (const id of ids) {
        const ch = channels.get(id);
        if (!ch || !('permissionOverwrites' in ch)) continue;
        console.log(`\nChannel: ${ch.name} (${ch.id})`);
        for (const ow of ch.permissionOverwrites.cache.values()) {
          const label = roles.get(ow.id)?.name ?? `user:${ow.id}`;
          console.log(
            `  - ${label}: ALLOW=[${ow.allow.toArray().join(', ')}] DENY=[${ow.deny.toArray().join(', ')}]`
          );
        }
      }

      // Check voice states of anyone currently in verification VCs
      console.log('\n=== CURRENT VOICE STATES IN VERIFICATION ===');
      const members = await guild.members.fetch();
      for (const m of members.values()) {
        if (m.voice.channelId) {
          console.log(`  - ${m.user.tag}: ch=${m.voice.channel?.name} serverMute=${m.voice.serverMute} selfMute=${m.voice.selfMute} suppress=${m.voice.suppress} roles=[${m.roles.cache.map(r => r.name).join(', ')}]`);
        }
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

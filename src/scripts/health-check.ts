import { Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { loadEnv } from '../config/env.js';
import { loadGuildConfig } from '../config/store.js';
import { checkBotRoleHierarchy } from '../utils/permissions.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
    ],
  });

  try {
    await new Promise<void>((resolve, reject) => {
      client.once(Events.ClientReady, () => resolve());
      client.login(env.token).catch(reject);
    });

    console.log(`✅ Bot token valid (${client.user?.tag})`);
    console.log('✅ Server Members Intent enabled');

    const guild = await client.guilds.fetch(env.guildId);
    const me = await guild.members.fetchMe();

    console.log(`✅ Found server: "${guild.name}" (${guild.id})`);
    console.log(
      `   Administrator permission: ${
        me.permissions.has(PermissionFlagsBits.Administrator) ? 'YES ✅' : 'NO ⚠️'
      }`
    );

    const cfg = loadGuildConfig();
    if (!cfg || cfg.guildId !== guild.id) {
      console.log('ℹ️  Server not configured yet. Run "npm run setup".');
    } else {
      await guild.roles.fetch();
      const verified = guild.roles.cache.get(cfg.roles.verifiedId);
      const unverified = guild.roles.cache.get(cfg.roles.unverifiedId);
      const issues = checkBotRoleHierarchy(
        guild,
        [verified, unverified].filter((r): r is NonNullable<typeof r> => Boolean(r))
      );

      if (issues.length > 0) {
        console.log('⚠️  Role Hierarchy Issues:');
        issues.forEach((i) => console.log(`   • ${i.reason}`));
      } else {
        console.log('✅ Role hierarchy & config verified!');
      }
    }
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error('❌ Health check failed:', err?.message ?? err);
  if (String(err?.message ?? err).includes('Used disallowed intents')) {
    console.error(
      '\n👉 Fix: Go to https://discord.com/developers/applications -> Your App -> Bot -> enable "SERVER MEMBERS INTENT", save changes, and retry.'
    );
  }
  process.exit(1);
});

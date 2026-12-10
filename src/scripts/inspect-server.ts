import { ChannelType, Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { loadEnv } from '../config/env.js';

async function main(): Promise<void> {
  const env = loadEnv();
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
    const members = await guild.members.fetch();

    const humans = members.filter((m) => !m.user.bot);
    const bots = members.filter((m) => m.user.bot);
    const memberRole = roles.find((r) => r.name.toLowerCase() === 'member');
    const withMember = memberRole
      ? humans.filter((m) => m.roles.cache.has(memberRole.id)).size
      : 0;
    const noExtraRole = humans.filter((m) => m.roles.cache.size <= 1).size;

    console.log(`\n=== SERVER: ${guild.name} (${guild.id}) ===`);
    console.log(
      `Total: ${members.size} | Humans: ${humans.size} | Bots: ${bots.size} | Has "Member": ${withMember} | No roles: ${noExtraRole}`
    );

    console.log('\n--- ROLES (highest to lowest) ---');
    [...roles.values()]
      .sort((a, b) => b.position - a.position)
      .forEach((r) => {
        const flags = [];
        if (r.managed) flags.push('managed/bot');
        if (r.permissions.has(PermissionFlagsBits.Administrator)) flags.push('ADMIN');
        console.log(`  [pos ${String(r.position).padStart(2)}] ${r.name} (${r.id}) ${flags.length ? `[${flags.join(', ')}]` : ''}`);
      });

    console.log('\n--- CHANNELS ---');
    const validChannels = [...channels.values()].filter(
      (c): c is NonNullable<typeof c> => c !== null
    );
    const categories = validChannels
      .filter((c) => c.type === ChannelType.GuildCategory)
      .sort((a, b) => a.position - b.position);

    const uncategorized = validChannels
      .filter((c) => c.type !== ChannelType.GuildCategory && !c.parentId)
      .sort((a, b) => ('position' in a ? a.position : 0) - ('position' in b ? b.position : 0));

    if (uncategorized.length) {
      console.log('  (No Category)');
      for (const ch of uncategorized) {
        const everyoneDeny = 'permissionOverwrites' in ch && ch.permissionOverwrites.cache.get(guild.roles.everyone.id)?.deny.has(PermissionFlagsBits.ViewChannel);
        console.log(`    - [${ChannelType[ch.type]}] ${ch.name} (${ch.id})${everyoneDeny ? ' [PRIVATE]' : ''}`);
      }
    }

    for (const cat of categories) {
      const catDeny = cat.permissionOverwrites.cache.get(guild.roles.everyone.id)?.deny.has(PermissionFlagsBits.ViewChannel);
      console.log(`  [Category] ${cat.name} (${cat.id})${catDeny ? ' [PRIVATE]' : ''}`);
      const kids = validChannels
        .filter((c) => c.parentId === cat.id)
        .sort((a, b) => ('position' in a ? a.position : 0) - ('position' in b ? b.position : 0));
      for (const ch of kids) {
        const chDeny = 'permissionOverwrites' in ch && ch.permissionOverwrites.cache.get(guild.roles.everyone.id)?.deny.has(PermissionFlagsBits.ViewChannel);
        console.log(`    - [${ChannelType[ch.type]}] ${ch.name} (${ch.id})${chDeny ? ' [PRIVATE]' : ''}`);
      }
    }
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error('❌ Inspect failed:', err);
  process.exit(1);
});

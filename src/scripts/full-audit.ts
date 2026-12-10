import { ChannelType, Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { loadEnv } from '../config/env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  });

  await new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, () => resolve());
    client.login(env.token).catch(reject);
  });

  try {
    const guild = await client.guilds.fetch(env.guildId);
    const channels = await guild.channels.fetch();
    const roles = await guild.roles.fetch();
    const members = await guild.members.fetch();

    const valid = [...channels.values()].filter(
      (c): c is NonNullable<typeof c> => c !== null
    );
    const categories = valid
      .filter((c) => c.type === ChannelType.GuildCategory)
      .sort((a, b) => a.position - b.position);

    console.log(`\n=== FULL SERVER AUDIT: ${guild.name} ===`);
    console.log(`AFK Channel: ${guild.afkChannel?.name ?? 'None'} | System Channel: ${guild.systemChannel?.name ?? 'None'}`);

    const girlRole = roles.find((r) => /girl/i.test(r.name));
    const verifiedRole = roles.find((r) => /verified/i.test(r.name) && !/unverified/i.test(r.name));
    if (girlRole && verifiedRole) {
      const girls = members.filter((m) => !m.user.bot && m.roles.cache.has(girlRole.id));
      const unverifiedGirls = girls.filter((m) => !m.roles.cache.has(verifiedRole.id));
      console.log(`Girls with 🌸・Girl: ${girls.size} | Unverified with Girl role: ${unverifiedGirls.size}`);
    }

    for (const cat of categories) {
      console.log(`\n[pos ${cat.position}] CATEGORY: ${cat.name} (${cat.id})`);
      const kids = valid
        .filter((c) => c.parentId === cat.id)
        .sort((a, b) => ('position' in a ? a.position : 0) - ('position' in b ? b.position : 0));
      for (const ch of kids) {
        const extra: string[] = [];
        if (ch.type === ChannelType.GuildVoice) {
          extra.push(`limit=${ch.userLimit || '∞'}`);
          const vOw = verifiedRole ? ch.permissionOverwrites.cache.get(verifiedRole.id) : null;
          if (vOw) extra.push(`VerifiedAllow=[${vOw.allow.toArray().join(',')}]`);
        }
        if (ch.type === ChannelType.GuildText) {
          const msgs = await ch.messages.fetch({ limit: 3 }).catch(() => null);
          extra.push(`recentMsgs=${msgs?.size ?? '?'}`);
          if (ch.topic) extra.push(`topic="${ch.topic.slice(0, 35)}"`);
        }
        console.log(`  [pos ${'position' in ch ? ch.position : '?'}] [${ChannelType[ch.type]}] ${ch.name} (${ch.id}) | ${extra.join(' | ')}`);
      }
    }

    // Check AutoMod rules
    const rules = await guild.autoModerationRules.fetch().catch(() => null);
    console.log(`\n=== AUTOMOD RULES (${rules?.size ?? 0}) ===`);
    rules?.forEach((r) => {
      console.log(`  - ${r.name}: enabled=${r.enabled}, keywords=${r.triggerMetadata.keywordFilter?.length ?? 0}, exemptRoles=${r.exemptRoles.size}`);
    });
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

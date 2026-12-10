import { ChannelType, Client, Events, GatewayIntentBits } from 'discord.js';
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
    const roles = await guild.roles.fetch();
    const channels = await guild.channels.fetch();
    const members = await guild.members.fetch();

    const humans = members.filter((m) => !m.user.bot).size;
    const bots = members.filter((m) => m.user.bot).size;
    console.log(`\n=== MEMBER COUNTS ===`);
    console.log(`Total: ${members.size} | Humans: ${humans} | Bots: ${bots}`);

    console.log(`\n=== UNUSED / SUSPICIOUS ROLES ===`);
    for (const r of roles.values()) {
      if (r.name === 'new role' || /boy|girl|gender|member|verified/i.test(r.name)) {
        console.log(`  [pos ${r.position}] ${r.name} (${r.id}) | members=${r.members.size} | editable=${r.editable}`);
      }
    }

    const selfRolesCh = channels.get('1568999338892333086');
    if (selfRolesCh && selfRolesCh.type === ChannelType.GuildText) {
      console.log(`\n=== #🪄・self-roles MESSAGES ===`);
      const msgs = await selfRolesCh.messages.fetch({ limit: 20 });
      for (const m of [...msgs.values()].reverse()) {
        const titles = m.embeds.map((e) => e.title ?? e.description?.slice(0, 60));
        const btnCount = m.components.length;
        console.log(
          `  - [${m.id}] by ${m.author.tag} (bot=${m.author.bot}): content="${m.content.slice(0, 60)}" embeds=${JSON.stringify(titles)} rows=${btnCount}`
        );
      }
    }

    console.log(`\n=== EXISTING AUTOMOD RULES ===`);
    const autoModRules = await guild.autoModerationRules.fetch().catch(() => null);
    if (!autoModRules || autoModRules.size === 0) {
      console.log('  (None)');
    } else {
      for (const rule of autoModRules.values()) {
        console.log(`  - ${rule.name} (enabled=${rule.enabled}, triggerType=${rule.triggerType})`);
      }
    }

    console.log(`\n=== VOICE / CHAT CHANNELS ===`);
    for (const ch of channels.values()) {
      if (!ch) continue;
      if (/lfp|party|valorant|stats|members/i.test(ch.name)) {
        console.log(`  - [${ChannelType[ch.type]}] ${ch.name} (${ch.id})`);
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

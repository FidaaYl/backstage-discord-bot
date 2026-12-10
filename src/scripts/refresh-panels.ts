import { ChannelType, Client, Events, GatewayIntentBits } from 'discord.js';
import { CHANNEL_NAMES } from '../config/constants.js';
import { loadEnv } from '../config/env.js';
import { loadGuildConfig } from '../config/store.js';
import { ensureLfpCreatorPanel } from '../services/lfpService.js';
import {
  ensureBotGuidePanel,
  ensureGirlsWelcomePanel,
  ensureHowToVerifyPanel,
} from '../services/serverSetup.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const cfg = loadGuildConfig();
  if (!cfg) throw new Error('No data/config.json found');

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  await new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, () => resolve());
    client.login(env.token).catch(reject);
  });

  try {
    const guild = await client.guilds.fetch(env.guildId);
    const channels = await guild.channels.fetch();

    const howTo = channels.get(cfg.channels.howToVerifyId);
    if (howTo && howTo.type === ChannelType.GuildText) {
      await ensureHowToVerifyPanel(howTo, cfg.channels.waitingRoomId, guild.name);
      console.log('✅ Refreshed #🎙️・how-to-verify panel');
    }

    if (cfg.channels.lfpId) {
      const lfp = channels.get(cfg.channels.lfpId);
      if (lfp && lfp.type === ChannelType.GuildText) {
        await ensureLfpCreatorPanel(lfp);
        console.log('✅ Refreshed #🎮・lfp panel');
      }
    }

    if (cfg.channels.girlsChatId) {
      const girls = channels.get(cfg.channels.girlsChatId);
      if (girls && girls.type === ChannelType.GuildText) {
        await ensureGirlsWelcomePanel(girls);
        console.log('✅ Refreshed #🌸・girls-chat panel');
      }
    }

    const botGuide = [...channels.values()].find(
      (c) =>
        c &&
        c.type === ChannelType.GuildText &&
        c.name.toLowerCase() === CHANNEL_NAMES.BOT_COMMANDS.toLowerCase()
    );
    if (botGuide && botGuide.type === ChannelType.GuildText) {
      await ensureBotGuidePanel(botGuide, cfg.channels.lfpId);
      console.log('✅ Posted/refreshed #🤖・bot-commands guide');
    }
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

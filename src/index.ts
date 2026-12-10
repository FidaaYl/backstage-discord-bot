import http from 'node:http';
import { ActivityType, Client, Events, GatewayIntentBits } from 'discord.js';
import { loadEnv } from './config/env.js';
import {
  discoverGuildConfigFromDiscord,
  loadGuildConfig,
} from './config/store.js';
import { registerEventHandlers } from './handlers/events.js';
import { updateServerStats } from './services/statsService.js';

function startHealthServer(client: Client): http.Server | null {
  const portRaw = process.env.PORT;
  if (!portRaw) return null;

  const port = Number(portRaw);
  if (!Number.isFinite(port) || port <= 0) return null;

  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      const ready = client.isReady();
      res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: ready ? 'ok' : 'starting',
          bot: client.user?.tag ?? null,
          uptimeSeconds: Math.floor(process.uptime()),
        })
      );
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`🩺 Health server listening on port ${port}`);
  });
  return server;
}

async function main(): Promise<void> {
  const env = loadEnv();

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.AutoModerationExecution,
    ],
  });

  // Never crash the process on transient network/API glitches
  client.on('error', (err) => {
    console.error('[client] Discord client error:', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[process] Unhandled rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[process] Uncaught exception:', err);
  });

  registerEventHandlers(client, env);

  const healthServer = startHealthServer(client);

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`✅ Logged in as ${readyClient.user.tag}`);

    readyClient.user.setPresence({
      activities: [
        { name: 'Waiting Room • Voice Verify', type: ActivityType.Watching },
      ],
      status: 'online',
    });

    const guild = readyClient.guilds.cache.get(env.guildId);
    if (!guild) {
      console.warn(
        `⚠️  Bot is not in guild ${env.guildId}. Invite the bot to The Backstage server first.`
      );
      return;
    }

    let cfg = loadGuildConfig();
    if (!cfg || cfg.guildId !== guild.id) {
      cfg = await discoverGuildConfigFromDiscord(guild);
      if (cfg) {
        console.log(
          `🔄 Auto-discovered voice verification config from "${guild.name}".`
        );
      }
    }

    if (!cfg) {
      console.warn(
        `⚠️  Server "${guild.name}" is not configured yet. Run "npm run setup" or use /setup-server in Discord.`
      );
    } else {
      console.log(
        `🎙️  Voice Verification, LFP, Stats & AutoMod active on "${guild.name}" (Waiting Room ID: ${cfg.channels.waitingRoomId})`
      );
      await updateServerStats(guild, cfg, true).catch(() => null);
    }
  });

  const shutdown = () => {
    console.log('\nShutting down Backstage Voice Verification Bot...');
    healthServer?.close();
    client.destroy();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await client.login(env.token);
}

main().catch((err) => {
  console.error('❌ Fatal startup error:', err);
  process.exit(1);
});

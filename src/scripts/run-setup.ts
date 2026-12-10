import { Client, Events, GatewayIntentBits } from 'discord.js';
import { loadEnv } from '../config/env.js';
import { getConfigPath } from '../config/store.js';
import { runServerSetup } from '../services/serverSetup.js';
import { deployGuildCommands } from './deploy-commands.js';

async function main(): Promise<void> {
  const env = loadEnv();

  console.log('🚀 Connecting to Discord to configure The Backstage...');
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
    console.log(`✅ Connected to server: ${guild.name} (${guild.id})`);

    const report = await runServerSetup(guild, {
      createStarterRooms: env.createStarterRooms,
      lockExistingChannels: env.lockExistingChannels,
      grandfatherExistingMembers: process.argv.includes('--grandfather'),
      keepRulesAndStatsVisible: true,
    });

    const commandCount = await deployGuildCommands(
      env.token,
      env.clientId,
      env.guildId
    );

    console.log('\n========================================');
    console.log('  THE BACKSTAGE — SETUP COMPLETE');
    console.log('========================================');
    console.log(`Config saved:         ${getConfigPath()}`);
    console.log(`Slash commands:       ${commandCount} registered`);
    console.log(
      `Roles created:        ${report.createdRoles.join(', ') || 'None'}`
    );
    console.log(
      `Roles linked:         ${report.reusedRoles.join(', ') || 'None'}`
    );
    if (report.cleanedRoles.length > 0) {
      console.log(`Cleaned empty roles:  ${report.cleanedRoles.join(', ')}`);
    }
    console.log(
      `Staff roles linked:   ${report.linkedStaffRoles.join(', ') || 'None'}`
    );
    console.log(
      `AutoMod rules active: ${report.automodRulesConfigured}`
    );
    console.log(
      `Channels created:     ${report.createdChannels.join(', ') || 'None'}`
    );
    console.log(
      `Channels synced:      ${report.reusedChannels.join(', ') || 'None'}`
    );
    console.log(
      `Locked behind Verify: ${report.lockedChannels.length} channel(s)/categories`
    );
    if (report.keptPublicChannels.length > 0) {
      console.log(
        `Kept Public (Rules/Stats): ${report.keptPublicChannels.join(', ')}`
      );
    }
    if (report.skippedPrivateChannels.length > 0) {
      console.log(
        `Kept Private (Staff/Tickets): ${report.skippedPrivateChannels.join(', ')}`
      );
    }
    if (report.grandfatheredMembers > 0) {
      console.log(
        `Grandfathered members: ${report.grandfatheredMembers} existing member(s) given Verified`
      );
    }

    if (report.hierarchyIssues.length > 0) {
      console.log('\n⚠️  ACTION REQUIRED — ROLE HIERARCHY:');
      for (const issue of report.hierarchyIssues) {
        console.log(`   • ${issue.reason}`);
      }
      console.log(
        '   Drag the bot role above Verified & Unverified in Server Settings -> Roles, then run "npm start".'
      );
    } else {
      console.log('\n✅ Role hierarchy looks good! Run "npm start" to launch the live bot.');
    }
  } finally {
    client.destroy();
  }
}

main().catch((err) => {
  console.error('❌ Setup failed:', err);
  process.exit(1);
});

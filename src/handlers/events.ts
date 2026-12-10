import { Client, Events, GuildMember, VoiceState } from 'discord.js';
import type { BotEnv } from '../config/env.js';
import { loadGuildConfig } from '../config/store.js';
import { upsertQueueCard } from '../services/verificationService.js';
import { isVerifiedMember } from '../utils/permissions.js';
import { handleInteraction } from './interactions.js';

export function registerEventHandlers(client: Client, env: BotEnv): void {
  // Auto-assign Unverified role when a new human member joins
  client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
    try {
      if (member.user.bot) return;
      const config = loadGuildConfig();
      if (!config || config.guildId !== member.guild.id) return;

      if (
        config.roles.unverifiedId &&
        !member.roles.cache.has(config.roles.unverifiedId) &&
        !member.roles.cache.has(config.roles.verifiedId)
      ) {
        await member.roles.add(
          config.roles.unverifiedId,
          'Auto-assigned Unverified role on server join'
        );
      }
    } catch (err) {
      console.error(`[join] Failed to assign Unverified role to ${member.id}:`, err);
    }
  });

  // Live voice state tracking for Waiting Room & Verify Rooms
  client.on(
    Events.VoiceStateUpdate,
    async (oldState: VoiceState, newState: VoiceState) => {
      try {
        const member = newState.member ?? oldState.member;
        if (!member || member.user.bot) return;

        const config = loadGuildConfig();
        if (!config || config.guildId !== member.guild.id) return;

        // Ignore already-verified members & staff
        if (isVerifiedMember(member, config)) return;

        const oldChannelId = oldState.channelId;
        const newChannelId = newState.channelId;
        if (oldChannelId === newChannelId) return;

        const waitingId = config.channels.waitingRoomId;
        const verifyRoomIds = config.channels.verifyRoomIds;

        // Joined Waiting Room -> post/update queue card & alert staff
        if (newChannelId === waitingId) {
          await upsertQueueCard(
            member,
            config,
            'waiting',
            env.minAccountAgeDays,
            { pingStaff: true }
          );
          return;
        }

        // Moved into a Verify Room -> update queue card status
        if (newChannelId && verifyRoomIds.includes(newChannelId)) {
          await upsertQueueCard(
            member,
            config,
            'in_room',
            env.minAccountAgeDays,
            { detail: `Currently in <#${newChannelId}>` }
          );
          return;
        }

        // Left Waiting Room or Verify Room without being verified
        if (
          oldChannelId &&
          (oldChannelId === waitingId || verifyRoomIds.includes(oldChannelId)) &&
          !newChannelId
        ) {
          await upsertQueueCard(
            member,
            config,
            'left',
            env.minAccountAgeDays,
            { detail: 'Disconnected before verification completed.' }
          );
        }
      } catch (err) {
        console.error('[voice] Error handling VoiceStateUpdate:', err);
      }
    }
  );

  // Slash commands, buttons, and modals
  client.on(Events.InteractionCreate, async (interaction) => {
    await handleInteraction(interaction, env);
  });
}

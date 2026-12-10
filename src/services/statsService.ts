import { ChannelType, Guild, VoiceChannel } from 'discord.js';
import type { GuildVerificationConfig } from '../config/store.js';

// Discord rate-limits channel renames to 2 per 10 minutes per channel.
// Enforce a 5.5-minute cooldown per channel so updates stay rock-solid and never 429.
const MIN_RENAME_INTERVAL_MS = 5.5 * 60 * 1000;
const lastRenameAt = new Map<string, number>();
let pendingTimer: NodeJS.Timeout | null = null;

async function safeRenameVoiceStat(
  guild: Guild,
  channelId: string | undefined,
  desiredName: string,
  force = false
): Promise<boolean> {
  if (!channelId) return false;
  const ch =
    guild.channels.cache.get(channelId) ??
    (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch || ch.type !== ChannelType.GuildVoice) return false;

  if (ch.name === desiredName) return false;

  const now = Date.now();
  const prev = lastRenameAt.get(channelId) ?? 0;
  if (!force && now - prev < MIN_RENAME_INTERVAL_MS) {
    return false;
  }

  await (ch as VoiceChannel)
    .setName(desiredName, 'Updating live Server Stats counter')
    .catch((err) => {
      console.warn(`[stats] Failed to rename ${ch.name}:`, err?.message ?? err);
    });
  lastRenameAt.set(channelId, Date.now());
  return true;
}

export async function updateServerStats(
  guild: Guild,
  config: GuildVerificationConfig,
  force = false
): Promise<{ total: number; humans: number; verified: number; inVoice: number }> {
  const members = await guild.members.fetch().catch(() => guild.members.cache);
  const total = members.size;
  const humans = members.filter((m) => !m.user.bot).size;
  const verified = members.filter(
    (m) => !m.user.bot && m.roles.cache.has(config.roles.verifiedId)
  ).size;
  const inVoice = members.filter(
    (m) => !m.user.bot && Boolean(m.voice.channelId)
  ).size;

  await safeRenameVoiceStat(
    guild,
    config.channels.statsMembersId,
    `👥 Members: ${total}`,
    force
  );
  await safeRenameVoiceStat(
    guild,
    config.channels.statsVerifiedId,
    `✅ Verified: ${verified}`,
    force
  );
  await safeRenameVoiceStat(
    guild,
    config.channels.statsVoiceId,
    `🎙️ In Voice: ${inVoice}`,
    force
  );

  return { total, humans, verified, inVoice };
}

/**
 * Debounced trigger so burst joins/voice changes coalesce cleanly into a single stats refresh.
 */
export function scheduleStatsUpdate(
  guild: Guild,
  config: GuildVerificationConfig
): void {
  if (pendingTimer) return;
  pendingTimer = setTimeout(async () => {
    pendingTimer = null;
    try {
      await updateServerStats(guild, config, false);
    } catch (err) {
      console.error('[stats] Scheduled stats update failed:', err);
    }
  }, 15_000);
}

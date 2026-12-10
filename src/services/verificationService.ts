import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Guild,
  GuildMember,
  Message,
  TextChannel,
  VoiceChannel,
} from 'discord.js';
import { CUSTOM_IDS, EMBED_COLORS } from '../config/constants.js';
import type { GuildVerificationConfig } from '../config/store.js';
import {
  formatDiscordTimestamp,
  getAccountAgeDays,
} from '../utils/permissions.js';

type QueueStatus = 'waiting' | 'in_room' | 'left' | 'verified' | 'rejected';

// Tracks active queue message IDs per userId so reconnects update in place instead of spamming
const activeQueueMessages = new Map<string, string>();

// Tracks Notify Staff button cooldowns per userId (2 minutes)
const notifyCooldowns = new Map<string, number>();
const NOTIFY_COOLDOWN_MS = 2 * 60 * 1000;

export function checkNotifyCooldown(userId: string): number {
  const expiresAt = notifyCooldowns.get(userId) ?? 0;
  const remaining = expiresAt - Date.now();
  if (remaining > 0) {
    return Math.ceil(remaining / 1000);
  }
  notifyCooldowns.set(userId, Date.now() + NOTIFY_COOLDOWN_MS);
  return 0;
}

async function fetchTextChannel(
  guild: Guild,
  channelId: string
): Promise<TextChannel | null> {
  const ch =
    guild.channels.cache.get(channelId) ??
    (await guild.channels.fetch(channelId).catch(() => null));
  if (ch && ch.type === ChannelType.GuildText) {
    return ch;
  }
  return null;
}

function buildQueueEmbed(
  member: GuildMember,
  status: QueueStatus,
  minAccountAgeDays: number,
  detail?: string
): EmbedBuilder {
  const ageDays = getAccountAgeDays(member.user.createdTimestamp);
  const isNewAccount = ageDays < minAccountAgeDays;

  const statusMeta: Record<
    QueueStatus,
    { label: string; color: number }
  > = {
    waiting: { label: '🟡 Waiting in Waiting Room', color: EMBED_COLORS.WARNING },
    in_room: { label: '🔵 In Verification Room', color: EMBED_COLORS.PRIMARY },
    left: { label: '⚪ Left Voice Channel', color: EMBED_COLORS.NEUTRAL },
    verified: { label: '✅ Verified & Unlocked', color: EMBED_COLORS.SUCCESS },
    rejected: { label: '❌ Rejected', color: EMBED_COLORS.DANGER },
  };

  const meta = statusMeta[status];

  const embed = new EmbedBuilder()
    .setColor(meta.color)
    .setAuthor({
      name: `${member.user.tag} • Voice Queue`,
      iconURL: member.user.displayAvatarURL({ size: 128 }),
    })
    .setTitle('🎙️ Voice Verification Request')
    .setDescription(
      `**Status:** ${meta.label}\n**Trust:** ${
        isNewAccount
          ? `⚠️ **New Account** (${ageDays}d old)`
          : `🟢 **Established Account** (${ageDays}d old)`
      }`
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '👤 Member', value: `<@${member.id}>`, inline: true },
      {
        name: '🔊 Voice',
        value: member.voice.channelId ? `<#${member.voice.channelId}>` : '*Not in VC*',
        inline: true,
      },
      {
        name: '📅 Created',
        value: formatDiscordTimestamp(member.user.createdTimestamp, 'R'),
        inline: true,
      }
    )
    .setFooter({ text: `User ID: ${member.id} • The Backstage Staff Queue` })
    .setTimestamp();

  if (member.joinedTimestamp) {
    embed.addFields({
      name: '📥 Joined Server',
      value: formatDiscordTimestamp(member.joinedTimestamp, 'R'),
      inline: true,
    });
  }

  if (detail) {
    embed.addFields({ name: '📝 Activity', value: `> ${detail}`, inline: false });
  }

  return embed;
}

function buildQueueButtons(
  userId: string,
  disabled = false
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.QUEUE_PULL_PREFIX}${userId}`)
      .setLabel('Pull')
      .setEmoji('🎧')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.QUEUE_APPROVE_BOY_PREFIX}${userId}`)
      .setLabel('Verify (Boy)')
      .setEmoji('☁️')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.QUEUE_APPROVE_GIRL_PREFIX}${userId}`)
      .setLabel('Verify (Girl)')
      .setEmoji('🌸')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.QUEUE_REJECT_PREFIX}${userId}`)
      .setLabel('Reject')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );
}

async function resolveActiveQueueMessage(
  queueChannel: TextChannel,
  userId: string
): Promise<Message | null> {
  const msgId = activeQueueMessages.get(userId);
  if (!msgId) return null;
  const msg = await queueChannel.messages.fetch(msgId).catch(() => null);
  if (!msg) {
    activeQueueMessages.delete(userId);
  }
  return msg;
}

export async function upsertQueueCard(
  member: GuildMember,
  config: GuildVerificationConfig,
  status: QueueStatus,
  minAccountAgeDays: number,
  options?: { detail?: string; pingStaff?: boolean; sourceMessage?: Message }
): Promise<void> {
  const queueChannel = await fetchTextChannel(
    member.guild,
    config.channels.verifyQueueId
  );
  if (!queueChannel) return;

  const isFinal = status === 'verified' || status === 'rejected';
  const embed = buildQueueEmbed(member, status, minAccountAgeDays, options?.detail);
  const components = [buildQueueButtons(member.id, isFinal)];

  const existing =
    options?.sourceMessage ??
    (await resolveActiveQueueMessage(queueChannel, member.id));

  if (existing) {
    await existing.edit({ embeds: [embed], components }).catch(() => null);
    if (isFinal) {
      activeQueueMessages.delete(member.id);
    } else {
      activeQueueMessages.set(member.id, existing.id);
    }
    return;
  }

  // Only create a brand-new queue card when waiting (or explicitly triggered)
  if (status !== 'waiting' && !options?.pingStaff) {
    return;
  }

  const pingRoleIds = [
    config.roles.staffId,
    ...(config.roles.extraStaffIds ?? []),
  ];
  const roleMentions = pingRoleIds.map((id) => `<@&${id}>`).join(' ');

  const content =
    options?.pingStaff && config.settings.pingStaffOnJoin
      ? `${roleMentions} — <@${member.id}> is waiting for voice verification!`
      : undefined;

  const sent = await queueChannel.send({
    content,
    embeds: [embed],
    components,
    allowedMentions: { roles: pingRoleIds, users: [member.id] },
  });

  if (!isFinal) {
    activeQueueMessages.set(member.id, sent.id);
  }
}

export async function writeVerificationLog(
  guild: Guild,
  config: GuildVerificationConfig,
  embed: EmbedBuilder
): Promise<void> {
  const logChannel = await fetchTextChannel(
    guild,
    config.channels.verificationLogsId
  );
  if (!logChannel) return;
  await logChannel.send({ embeds: [embed] }).catch((err) => {
    console.error('[logs] Failed to write verification log:', err);
  });
}

export async function pullMemberToVerifyRoom(
  target: GuildMember,
  staff: GuildMember,
  config: GuildVerificationConfig,
  minAccountAgeDays: number,
  sourceMessage?: Message
): Promise<{ ok: boolean; message: string }> {
  if (!target.voice.channelId) {
    return {
      ok: false,
      message: `<@${target.id}> is not currently connected to any voice channel.`,
    };
  }

  // Prefer the Verify Room that the staff member is already sitting in
  let destinationId: string | undefined;
  if (
    staff.voice.channelId &&
    config.channels.verifyRoomIds.includes(staff.voice.channelId)
  ) {
    destinationId = staff.voice.channelId;
  } else {
    // Otherwise pick the first empty Verify Room (or Verify Room 1 as fallback)
    for (const roomId of config.channels.verifyRoomIds) {
      const ch = target.guild.channels.cache.get(roomId);
      if (ch && ch.type === ChannelType.GuildVoice && ch.members.size === 0) {
        destinationId = roomId;
        break;
      }
    }
    destinationId ??= config.channels.verifyRoomIds[0];
  }

  if (!destinationId) {
    return {
      ok: false,
      message: 'No Verify Room voice channels are configured. Run `/setup-server` first.',
    };
  }

  const destination = target.guild.channels.cache.get(destinationId) as
    | VoiceChannel
    | undefined;
  if (!destination) {
    return {
      ok: false,
      message: 'Configured Verify Room channel no longer exists. Run `/setup-server` to recreate it.',
    };
  }

  await target.voice.setChannel(
    destination,
    `Pulled for voice verification by ${staff.user.tag}`
  );

  // If the user was server-muted, unmute them so they can speak immediately
  if (target.voice.serverMute) {
    await target.voice.setMute(false, 'Unmuting for voice verification').catch(() => null);
  }

  await upsertQueueCard(target, config, 'in_room', minAccountAgeDays, {
    detail: `Pulled into <#${destination.id}> by <@${staff.id}>`,
    sourceMessage,
  });

  return {
    ok: true,
    message: `Moved <@${target.id}> into <#${destination.id}>.${
      staff.voice.channelId !== destination.id
        ? ` Join <#${destination.id}> to start their voice check.`
        : ''
    }`,
  };
}

export type GenderChoice = 'boy' | 'girl' | 'none';

export async function setMemberGender(
  target: GuildMember,
  staff: GuildMember,
  config: GuildVerificationConfig,
  gender: GenderChoice
): Promise<{ ok: boolean; message: string; label?: string }> {
  const boyId = config.roles.boyId;
  const girlId = config.roles.girlId;

  if (gender === 'boy') {
    if (!boyId) return { ok: false, message: 'Boy role is not configured.' };
    if (girlId && target.roles.cache.has(girlId)) {
      await target.roles.remove(girlId, `Gender set to Boy by ${staff.user.tag}`).catch(() => null);
    }
    if (!target.roles.cache.has(boyId)) {
      await target.roles.add(boyId, `Gender set to Boy by ${staff.user.tag}`);
    }
    return { ok: true, message: `☁️ Set <@${target.id}>'s gender role to **Boy**.`, label: '☁️ Boy' };
  }

  if (gender === 'girl') {
    if (!girlId) return { ok: false, message: 'Girl role is not configured.' };
    if (boyId && target.roles.cache.has(boyId)) {
      await target.roles.remove(boyId, `Gender set to Girl by ${staff.user.tag}`).catch(() => null);
    }
    if (!target.roles.cache.has(girlId)) {
      await target.roles.add(girlId, `Gender set to Girl by ${staff.user.tag}`);
    }
    return { ok: true, message: `🌸 Set <@${target.id}>'s gender role to **Girl**.`, label: '🌸 Girl' };
  }

  // Remove gender roles
  if (boyId && target.roles.cache.has(boyId)) {
    await target.roles.remove(boyId, `Gender role cleared by ${staff.user.tag}`).catch(() => null);
  }
  if (girlId && target.roles.cache.has(girlId)) {
    await target.roles.remove(girlId, `Gender role cleared by ${staff.user.tag}`).catch(() => null);
  }
  return { ok: true, message: `Cleared gender roles from <@${target.id}>.` };
}

export async function approveMember(
  target: GuildMember,
  staff: GuildMember,
  config: GuildVerificationConfig,
  minAccountAgeDays: number,
  note?: string,
  sourceMessage?: Message,
  gender?: GenderChoice
): Promise<{ ok: boolean; message: string }> {
  const verifiedRole = target.guild.roles.cache.get(config.roles.verifiedId);
  if (!verifiedRole) {
    return {
      ok: false,
      message: 'The `Verified` role could not be found. Run `/setup-server` first.',
    };
  }

  // Add Verified role & remove Unverified role
  if (!target.roles.cache.has(verifiedRole.id)) {
    await target.roles.add(
      verifiedRole,
      `Voice verified by ${staff.user.tag}${note ? ` — ${note}` : ''}`
    );
  }

  // Also grant the standard "Member" role if it exists & bot can manage it
  const memberRole = target.guild.roles.cache.find(
    (r) => r.name.toLowerCase() === 'member' && r.editable
  );
  if (memberRole && !target.roles.cache.has(memberRole.id)) {
    await target.roles
      .add(memberRole, `Voice verified by ${staff.user.tag}`)
      .catch(() => null);
  }

  // Apply Gender role if chosen during Voice Verification
  let genderLabel = '';
  if (gender === 'boy' || gender === 'girl') {
    const gRes = await setMemberGender(target, staff, config, gender);
    if (gRes.ok && gRes.label) {
      genderLabel = gRes.label;
    }
  }

  if (
    config.roles.unverifiedId &&
    target.roles.cache.has(config.roles.unverifiedId)
  ) {
    await target.roles
      .remove(
        config.roles.unverifiedId,
        `Voice verified by ${staff.user.tag}`
      )
      .catch(() => null);
  }

  // Optionally disconnect from verification voice room so they can join main VCs
  if (
    config.settings.disconnectOnVerify &&
    target.voice.channelId &&
    (target.voice.channelId === config.channels.waitingRoomId ||
      config.channels.verifyRoomIds.includes(target.voice.channelId))
  ) {
    await target.voice
      .disconnect(`Voice verification completed by ${staff.user.tag}`)
      .catch(() => null);
  }

  // Update queue card to Verified
  await upsertQueueCard(target, config, 'verified', minAccountAgeDays, {
    detail: `Approved by <@${staff.id}>${genderLabel ? ` (${genderLabel})` : ''}${
      note ? `\nNote: ${note}` : ''
    }`,
    sourceMessage,
  });

  // DM the user
  if (config.settings.dmOnVerify) {
    const dmEmbed = new EmbedBuilder()
      .setColor(EMBED_COLORS.SUCCESS)
      .setTitle(`✅ You're Verified in ${target.guild.name}!`)
      .setDescription(
        'Your voice verification is complete and all Backstage rooms & channels are now unlocked. Welcome in!'
      )
      .setTimestamp();
    await target.send({ embeds: [dmEmbed] }).catch(() => null);
  }

  // Polished Welcome Embed in main chat (if configured)
  if (config.channels.welcomeChannelId) {
    const welcomeChannel = await fetchTextChannel(
      target.guild,
      config.channels.welcomeChannelId
    );
    if (welcomeChannel) {
      const selfRolesCh = target.guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && /self-roles/i.test(c.name)
      );
      const mediaCh = target.guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && /media-clips/i.test(c.name)
      );

      const quickLinks = [
        selfRolesCh ? `🪄 Grab your rank & roles in <#${selfRolesCh.id}>` : null,
        config.channels.lfpId
          ? `🎮 Find a squad in <#${config.channels.lfpId}>`
          : null,
        mediaCh ? `🖼️ Drop clips & setups in <#${mediaCh.id}>` : null,
        gender === 'girl' && config.channels.girlsChatId
          ? `🌸 Girls Only Lounge unlocked in <#${config.channels.girlsChatId}>`
          : null,
      ]
        .filter(Boolean)
        .join('\n');

      const welcomeEmbed = new EmbedBuilder()
        .setColor(EMBED_COLORS.WELCOME)
        .setAuthor({
          name: `Welcome to ${target.guild.name}!`,
          iconURL: target.guild.iconURL({ size: 128 }) ?? undefined,
        })
        .setDescription(
          [
            `🎉 Everyone welcome <@${target.id}>${
              genderLabel ? ` (${genderLabel})` : ''
            } — officially **Voice Verified**!`,
            quickLinks ? `\n${quickLinks}` : '',
          ].join('\n')
        )
        .setThumbnail(target.user.displayAvatarURL({ size: 256 }))
        .setFooter({ text: `Member #${target.guild.memberCount} • The Backstage` })
        .setTimestamp();

      await welcomeChannel
        .send({
          content: `👋 Welcome <@${target.id}>!`,
          embeds: [welcomeEmbed],
          allowedMentions: { users: [target.id] },
        })
        .catch(() => null);
    }
  }

  // Audit Log
  const logEmbed = new EmbedBuilder()
    .setColor(EMBED_COLORS.SUCCESS)
    .setTitle('✅ Member Voice Verified')
    .setThumbnail(target.user.displayAvatarURL({ size: 128 }))
    .addFields(
      { name: 'Member', value: `<@${target.id}> (${target.user.tag})`, inline: true },
      { name: 'Verified By', value: `<@${staff.id}> (${staff.user.tag})`, inline: true },
      {
        name: 'Account Age',
        value: `${getAccountAgeDays(target.user.createdTimestamp)} days`,
        inline: true,
      }
    )
    .setTimestamp();

  if (genderLabel) {
    logEmbed.addFields({ name: 'Gender Role', value: genderLabel, inline: true });
  }
  if (note) {
    logEmbed.addFields({ name: 'Staff Note', value: note, inline: false });
  }

  await writeVerificationLog(target.guild, config, logEmbed);

  return {
    ok: true,
    message: `✅ Verified <@${target.id}>${
      genderLabel ? ` as **${genderLabel}**` : ''
    }! All Backstage channels are now unlocked for them and the verification zone is hidden.`,
  };
}

export async function rejectMember(
  target: GuildMember,
  staff: GuildMember,
  config: GuildVerificationConfig,
  minAccountAgeDays: number,
  reason: string,
  kick: boolean,
  sourceMessage?: Message
): Promise<{ ok: boolean; message: string }> {
  const safeReason = reason.trim() || 'Failed voice verification';

  // DM before disconnecting/kicking
  if (config.settings.dmOnReject) {
    const dmEmbed = new EmbedBuilder()
      .setColor(EMBED_COLORS.DANGER)
      .setTitle(`❌ Verification Update — ${target.guild.name}`)
      .setDescription(
        kick
          ? `Your voice verification was not approved and you were removed from **${target.guild.name}**.\n\n**Reason:** ${safeReason}`
          : `Your voice verification was not approved at this time.\n\n**Reason:** ${safeReason}\n\nYou may try again later once resolved.`
      )
      .setTimestamp();
    await target.send({ embeds: [dmEmbed] }).catch(() => null);
  }

  let actionSummary = 'Disconnected from voice';
  if (kick) {
    if (!target.kickable) {
      return {
        ok: false,
        message: `Cannot kick <@${target.id}> due to role hierarchy. Disconnecting instead was skipped — check bot role position.`,
      };
    }
    await target.kick(`Voice verification rejected by ${staff.user.tag}: ${safeReason}`);
    actionSummary = 'Kicked from server';
  } else if (target.voice.channelId) {
    await target.voice
      .disconnect(`Voice verification rejected by ${staff.user.tag}: ${safeReason}`)
      .catch(() => null);
  }

  await upsertQueueCard(target, config, 'rejected', minAccountAgeDays, {
    detail: `Rejected by <@${staff.id}> (${actionSummary})\nReason: ${safeReason}`,
    sourceMessage,
  });

  const logEmbed = new EmbedBuilder()
    .setColor(EMBED_COLORS.DANGER)
    .setTitle('❌ Voice Verification Rejected')
    .setThumbnail(target.user.displayAvatarURL({ size: 128 }))
    .addFields(
      { name: 'Member', value: `<@${target.id}> (${target.user.tag})`, inline: true },
      { name: 'Reviewed By', value: `<@${staff.id}> (${staff.user.tag})`, inline: true },
      { name: 'Action', value: actionSummary, inline: true },
      { name: 'Reason', value: safeReason, inline: false }
    )
    .setTimestamp();

  await writeVerificationLog(target.guild, config, logEmbed);

  return {
    ok: true,
    message: `❌ Rejected <@${target.id}> (${actionSummary}). Logged to <#${config.channels.verificationLogsId}>.`,
  };
}

export async function unverifyMember(
  target: GuildMember,
  staff: GuildMember,
  config: GuildVerificationConfig,
  reason?: string
): Promise<{ ok: boolean; message: string }> {
  const safeReason = reason?.trim() || 'Re-verification requested by staff';

  if (target.roles.cache.has(config.roles.verifiedId)) {
    await target.roles.remove(
      config.roles.verifiedId,
      `Unverified by ${staff.user.tag}: ${safeReason}`
    );
  }

  // Also strip gender & Member roles so unverified accounts cannot access Girls Only or main rooms
  for (const extraRoleId of [
    config.roles.girlId,
    config.roles.boyId,
    config.roles.memberId,
  ]) {
    if (extraRoleId && target.roles.cache.has(extraRoleId)) {
      await target.roles
        .remove(extraRoleId, `Unverified by ${staff.user.tag}: ${safeReason}`)
        .catch(() => null);
    }
  }

  if (
    config.roles.unverifiedId &&
    !target.roles.cache.has(config.roles.unverifiedId)
  ) {
    await target.roles
      .add(
        config.roles.unverifiedId,
        `Unverified by ${staff.user.tag}: ${safeReason}`
      )
      .catch(() => null);
  }

  const logEmbed = new EmbedBuilder()
    .setColor(EMBED_COLORS.WARNING)
    .setTitle('🔄 Member Unverified')
    .addFields(
      { name: 'Member', value: `<@${target.id}> (${target.user.tag})`, inline: true },
      { name: 'Staff', value: `<@${staff.id}> (${staff.user.tag})`, inline: true },
      { name: 'Reason', value: safeReason, inline: false }
    )
    .setTimestamp();

  await writeVerificationLog(target.guild, config, logEmbed);

  return {
    ok: true,
    message: `🔄 Removed \`Verified\` from <@${target.id}>. They are now back behind the voice verification gate.`,
  };
}

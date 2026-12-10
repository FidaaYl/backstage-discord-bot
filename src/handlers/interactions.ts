import {
  ActionRowBuilder,
  ButtonInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  GuildMember,
  Interaction,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { CUSTOM_IDS, EMBED_COLORS } from '../config/constants.js';
import type { BotEnv } from '../config/env.js';
import { loadGuildConfig, loadStrikes, saveStrikes } from '../config/store.js';
import {
  addBannedKeyword,
  getBannedKeywordsRule,
  removeBannedKeyword,
} from '../services/automodService.js';
import {
  buildLfpCodeModal,
  buildLfpCreateModal,
  bumpLfpParty,
  createLfpParty,
  getActiveParty,
  handleLfpPartyAction,
  listOpenParties,
  updateLfpPartyCode,
} from '../services/lfpService.js';
import { runServerSetup } from '../services/serverSetup.js';
import { scheduleStatsUpdate, updateServerStats } from '../services/statsService.js';
import {
  approveMember,
  checkNotifyCooldown,
  GenderChoice,
  pullMemberToVerifyRoom,
  rejectMember,
  setMemberGender,
  unverifyMember,
  upsertQueueCard,
} from '../services/verificationService.js';
import {
  checkBotRoleHierarchy,
  isStaffMember,
  isVerifiedMember,
} from '../utils/permissions.js';

async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
  env: BotEnv
): Promise<void> {
  if (!interaction.guild || !(interaction.member instanceof GuildMember)) {
    await interaction.reply({
      content: 'This command can only be used inside a server.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const guild = interaction.guild;
  const actor = interaction.member;
  const config = loadGuildConfig();

  // /setup-server (Admin only)
  if (interaction.commandName === 'setup-server') {
    if (!actor.permissions.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({
        content: 'Only server Administrators can run `/setup-server`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const lockExisting =
      interaction.options.getBoolean('lock_existing') ?? true;
    const createStarterRooms =
      interaction.options.getBoolean('create_starter_rooms') ?? false;

    const report = await runServerSetup(guild, {
      lockExistingChannels: lockExisting,
      createStarterRooms,
      keepRulesAndStatsVisible: true,
    });

    const embed = new EmbedBuilder()
      .setColor(
        report.hierarchyIssues.length > 0
          ? EMBED_COLORS.WARNING
          : EMBED_COLORS.SUCCESS
      )
      .setTitle('🛠️ The Backstage — Setup Complete')
      .addFields(
        {
          name: 'Roles & Cleanup',
          value: [
            report.createdRoles.length
              ? `Created: ${report.createdRoles.join(', ')}`
              : null,
            report.reusedRoles.length
              ? `Linked: ${report.reusedRoles.join(', ')}`
              : null,
            report.cleanedRoles.length
              ? `Cleaned empty roles: ${report.cleanedRoles.length}`
              : null,
          ]
            .filter(Boolean)
            .join('\n') || 'None',
          inline: false,
        },
        {
          name: 'Channels Configured',
          value: [
            `Instructions: <#${report.config.channels.howToVerifyId}>`,
            `Waiting Room: <#${report.config.channels.waitingRoomId}>`,
            `Staff Queue: <#${report.config.channels.verifyQueueId}>`,
            `Verify Logs: <#${report.config.channels.verificationLogsId}>`,
            report.config.channels.automodLogsId
              ? `AutoMod Logs: <#${report.config.channels.automodLogsId}>`
              : null,
            report.config.channels.lfpId
              ? `LFP Channel: <#${report.config.channels.lfpId}>`
              : null,
          ]
            .filter(Boolean)
            .join('\n'),
          inline: false,
        },
        {
          name: 'Protection & Stats',
          value: [
            `Locked rooms: **${report.lockedChannels.length}**`,
            `24/7 Discord AutoMod rules: **${report.automodRulesConfigured}**`,
          ].join('\n'),
          inline: false,
        }
      )
      .setTimestamp();

    if (report.hierarchyIssues.length > 0) {
      embed.addFields({
        name: '⚠️ Action Required: Role Hierarchy',
        value: report.hierarchyIssues.map((i) => `• ${i.reason}`).join('\n'),
        inline: false,
      });
    }

    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (!config || config.guildId !== guild.id) {
    await interaction.reply({
      content:
        'Server configuration is not active yet. Run `/setup-server` (or `npm run setup`) first.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // /lfp-list — view all currently open LFP parties
  if (interaction.commandName === 'lfp-list') {
    if (!isVerifiedMember(actor, config)) {
      await interaction.reply({
        content: 'Complete Voice Verification first to view LFP parties.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const open = listOpenParties();
    if (open.length === 0) {
      await interaction.reply({
        content: `🎮 No open LFP parties right now — start one in ${
          config.channels.lfpId ? `<#${config.channels.lfpId}>` : '`/lfp`'
        }!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const lines = open.slice(0, 10).map((p) => {
      const jump = p.messageId
        ? `[Join](https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId})`
        : `<#${p.channelId}>`;
      const codeStr = p.code ? ` · 🔑 \`${p.code}\`` : '';
      return `• **${p.mode}** (${p.players.length}/${p.maxSize}) · \`${p.rank}\`${codeStr} — ${jump}`;
    });

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.LFP)
      .setTitle(`🎮 Active LFP Parties (${open.length})`)
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'The Backstage • Live LFP Board' })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  // /lfp — available to ALL Verified members & Staff!
  if (interaction.commandName === 'lfp') {
    if (!isVerifiedMember(actor, config)) {
      await interaction.reply({
        content: 'You must complete Voice Verification before creating an LFP party.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const mode = interaction.options.getString('mode', true);
    const code = interaction.options.getString('code') ?? '';
    const size = interaction.options.getInteger('size') ?? 5;
    const rank = interaction.options.getString('rank') ?? 'Any Rank';
    const note = interaction.options.getString('note') ?? '';
    const pingEvents = interaction.options.getBoolean('ping_events') ?? true;

    const fallbackChannel =
      interaction.channel?.type === ChannelType.GuildText
        ? (interaction.channel as TextChannel)
        : undefined;

    const res = await createLfpParty(actor, config, {
      mode,
      code,
      maxSize: size,
      rank,
      note,
      pingEvents,
      fallbackChannel,
    });
    await interaction.editReply({ content: res.message });
    return;
  }

  // All remaining commands require Staff / Admin permission
  if (!isStaffMember(actor, config)) {
    await interaction.reply({
      content: 'You need a Staff/Verifier role (or Administrator permission) to use this command.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // /refresh-stats
  if (interaction.commandName === 'refresh-stats') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const stats = await updateServerStats(guild, config, true);
    await interaction.editReply({
      content: `📊 Server Stats refreshed! **Members:** ${stats.total} | **Verified:** ${stats.verified} | **In Voice:** ${stats.inVoice}`,
    });
    return;
  }

  // /banword add|remove|list
  if (interaction.commandName === 'banword') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const word = interaction.options.getString('word', true);
      const res = await addBannedKeyword(guild, config, word);
      await interaction.editReply({ content: res.message });
      return;
    }

    if (sub === 'remove') {
      const word = interaction.options.getString('word', true);
      const res = await removeBannedKeyword(guild, config, word);
      await interaction.editReply({ content: res.message });
      return;
    }

    const rule = await getBannedKeywordsRule(guild, config);
    const words = rule?.triggerMetadata.keywordFilter ?? [];
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.PRIMARY)
      .setTitle(`🚫 24/7 Banned Keywords (${words.length})`)
      .setDescription(
        words.length > 0
          ? words.map((w) => `\`${w}\``).join(', ')
          : '*No banned keywords configured yet.*'
      )
      .setFooter({
        text: `Auto-Timeout: 5m • Auto-Ban at ${config.automod?.maxStrikesBeforeBan ?? 3} strikes`,
      });
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  // /strikes view|reset
  if (interaction.commandName === 'strikes') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const action = interaction.options.getString('action', true);
    const targetUser = interaction.options.getUser('member', true);
    const strikes = loadStrikes();
    const maxStrikes = config.automod?.maxStrikesBeforeBan ?? 3;

    if (action === 'reset') {
      delete strikes[targetUser.id];
      saveStrikes(strikes);
      await interaction.editReply({
        content: `✅ Reset AutoMod keyword strikes for <@${targetUser.id}> back to **0/${maxStrikes}**.`,
      });
      return;
    }

    const rec = strikes[targetUser.id];
    if (!rec || rec.count === 0) {
      await interaction.editReply({
        content: `✅ <@${targetUser.id}> has **0/${maxStrikes}** AutoMod strikes.`,
      });
      return;
    }

    const recentList = rec.history
      .slice(-5)
      .map((h) => `• \`${h.keyword}\` (${h.at.slice(0, 10)})`)
      .join('\n');
    await interaction.editReply({
      content: `🚨 <@${targetUser.id}> has **${rec.count}/${maxStrikes}** strikes:\n${recentList}`,
    });
    return;
  }

  // /verify-status
  if (interaction.commandName === 'verify-status') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await guild.members.fetch().catch(() => null);

    const waitingChannel = guild.channels.cache.get(config.channels.waitingRoomId);
    const waitingCount =
      waitingChannel?.type === ChannelType.GuildVoice
        ? waitingChannel.members.filter((m) => !isVerifiedMember(m, config)).size
        : 0;

    const verifiedRole = guild.roles.cache.get(config.roles.verifiedId);
    const unverifiedRole = guild.roles.cache.get(config.roles.unverifiedId);
    const issues = checkBotRoleHierarchy(
      guild,
      [verifiedRole, unverifiedRole].filter(
        (r): r is NonNullable<typeof r> => Boolean(r)
      )
    );

    const embed = new EmbedBuilder()
      .setColor(issues.length ? EMBED_COLORS.WARNING : EMBED_COLORS.PRIMARY)
      .setTitle('📊 The Backstage — Verification & System Status')
      .addFields(
        { name: 'Waiting in Lobby VC', value: `${waitingCount}`, inline: true },
        {
          name: 'Verified Members',
          value: `${verifiedRole?.members.size ?? 0}`,
          inline: true,
        },
        {
          name: 'Unverified Role Count',
          value: `${unverifiedRole?.members.size ?? 0}`,
          inline: true,
        },
        {
          name: 'Key Channels',
          value: [
            `Waiting Room: <#${config.channels.waitingRoomId}>`,
            `Staff Queue: <#${config.channels.verifyQueueId}>`,
            `Verify Logs: <#${config.channels.verificationLogsId}>`,
            config.channels.automodLogsId
              ? `AutoMod Logs: <#${config.channels.automodLogsId}>`
              : null,
            config.channels.lfpId ? `LFP: <#${config.channels.lfpId}>` : null,
          ]
            .filter(Boolean)
            .join('\n'),
          inline: false,
        }
      )
      .setTimestamp();

    if (issues.length > 0) {
      embed.addFields({
        name: '⚠️ Role Hierarchy Warning',
        value: issues.map((i) => `• ${i.reason}`).join('\n'),
      });
    } else {
      embed.addFields({
        name: 'Health Check',
        value: '✅ Bot role hierarchy, AutoMod, LFP & stats look healthy.',
      });
    }

    await interaction.editReply({ embeds: [embed] });
    return;
  }

  // Member-targeted staff commands: acknowledge IMMEDIATELY before fetching member
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('member', true);
  const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);

  if (!targetMember) {
    await interaction.editReply({
      content: 'Could not find that member in this server.',
    });
    return;
  }

  if (interaction.commandName === 'gender') {
    const choice = interaction.options.getString('role', true) as GenderChoice;
    const res = await setMemberGender(targetMember, actor, config, choice);
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.commandName === 'verify') {
    const gender = (interaction.options.getString('gender') ?? 'none') as GenderChoice;
    const note = interaction.options.getString('note') ?? undefined;
    const res = await approveMember(
      targetMember,
      actor,
      config,
      env.minAccountAgeDays,
      note,
      undefined,
      gender
    );
    scheduleStatsUpdate(guild, config);
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.commandName === 'pull') {
    const res = await pullMemberToVerifyRoom(
      targetMember,
      actor,
      config,
      env.minAccountAgeDays
    );
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.commandName === 'reject') {
    const reason = interaction.options.getString('reason', true);
    const kick = interaction.options.getBoolean('kick') ?? false;
    const res = await rejectMember(
      targetMember,
      actor,
      config,
      env.minAccountAgeDays,
      reason,
      kick
    );
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.commandName === 'unverify') {
    const reason = interaction.options.getString('reason') ?? undefined;
    const res = await unverifyMember(targetMember, actor, config, reason);
    scheduleStatsUpdate(guild, config);
    await interaction.editReply({ content: res.message });
  }
}

async function handleButtonInteraction(
  interaction: ButtonInteraction,
  env: BotEnv
): Promise<void> {
  if (!interaction.guild || !(interaction.member instanceof GuildMember)) {
    return;
  }

  const guild = interaction.guild;
  const actor = interaction.member;
  const config = loadGuildConfig();

  if (!config || config.guildId !== guild.id) {
    await interaction.reply({
      content: 'System is not configured yet.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // LFP Create Button -> open modal IMMEDIATELY (zero network calls before showModal!)
  if (interaction.customId === CUSTOM_IDS.LFP_CREATE_BTN) {
    if (!isVerifiedMember(actor, config)) {
      await interaction.reply({
        content: 'Complete Voice Verification first to create an LFP party.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.showModal(buildLfpCreateModal());
    return;
  }

  // LFP Update Code Button -> open code modal immediately for Host or Staff
  if (interaction.customId.startsWith(CUSTOM_IDS.LFP_CODE_PREFIX)) {
    const partyId = interaction.customId.slice(CUSTOM_IDS.LFP_CODE_PREFIX.length);
    const party = getActiveParty(partyId);
    if (!party || party.closed) {
      await interaction.reply({
        content: 'This LFP party is closed or no longer active.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (actor.id !== party.hostId && !isStaffMember(actor, config)) {
      await interaction.reply({
        content: 'Only the party host (or Staff) can update the party code.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.showModal(buildLfpCodeModal(partyId, party.code));
    return;
  }

  // LFP Bump Button -> re-showcase open party to #💬・main-chat & ping events
  if (interaction.customId.startsWith(CUSTOM_IDS.LFP_BUMP_PREFIX)) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const partyId = interaction.customId.slice(CUSTOM_IDS.LFP_BUMP_PREFIX.length);
    const res = await bumpLfpParty(
      partyId,
      actor,
      config,
      isStaffMember(actor, config)
    );
    await interaction.editReply({ content: res.reply });
    return;
  }

  // LFP Join / Leave / Close Buttons
  if (
    interaction.customId.startsWith(CUSTOM_IDS.LFP_JOIN_PREFIX) ||
    interaction.customId.startsWith(CUSTOM_IDS.LFP_LEAVE_PREFIX) ||
    interaction.customId.startsWith(CUSTOM_IDS.LFP_CLOSE_PREFIX)
  ) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let action: 'join' | 'leave' | 'close' = 'join';
    let partyId = '';
    if (interaction.customId.startsWith(CUSTOM_IDS.LFP_JOIN_PREFIX)) {
      action = 'join';
      partyId = interaction.customId.slice(CUSTOM_IDS.LFP_JOIN_PREFIX.length);
    } else if (interaction.customId.startsWith(CUSTOM_IDS.LFP_LEAVE_PREFIX)) {
      action = 'leave';
      partyId = interaction.customId.slice(CUSTOM_IDS.LFP_LEAVE_PREFIX.length);
    } else {
      action = 'close';
      partyId = interaction.customId.slice(CUSTOM_IDS.LFP_CLOSE_PREFIX.length);
    }

    const res = await handleLfpPartyAction(
      action,
      partyId,
      actor,
      interaction.message,
      isStaffMember(actor, config)
    );
    await interaction.editReply({ content: res.reply });
    return;
  }

  // Unverified member clicking "Notify Staff" in #how-to-verify
  if (interaction.customId === CUSTOM_IDS.PING_STAFF) {
    if (isVerifiedMember(actor, config)) {
      await interaction.reply({
        content: 'You are already verified!',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (actor.voice.channelId !== config.channels.waitingRoomId) {
      await interaction.reply({
        content: `Please join <#${config.channels.waitingRoomId}> first, then click this button to notify Staff.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const waitSeconds = checkNotifyCooldown(actor.id);
    if (waitSeconds > 0) {
      await interaction.reply({
        content: `Staff was already notified. Please wait ${waitSeconds}s before pinging again.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    await upsertQueueCard(actor, config, 'waiting', env.minAccountAgeDays, {
      pingStaff: true,
      detail: 'Member clicked **Notify Staff** from #how-to-verify',
    });

    await interaction.editReply({
      content: `🔔 Staff has been notified! Stay connected in <#${config.channels.waitingRoomId}> and a verifier will pull you into a private room shortly.`,
    });
    return;
  }

  // Staff Queue buttons
  if (!isStaffMember(actor, config)) {
    await interaction.reply({
      content: 'Only Staff can use verification queue controls.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith(CUSTOM_IDS.QUEUE_PULL_PREFIX)) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_PULL_PREFIX.length);
    const target = await guild.members.fetch(userId).catch(() => null);
    if (!target) {
      await interaction.editReply({
        content: 'That member is no longer in the server.',
      });
      return;
    }

    console.log(`[verify] ${actor.user.tag} clicked Pull for ${target.user.tag}`);
    const res = await pullMemberToVerifyRoom(
      target,
      actor,
      config,
      env.minAccountAgeDays,
      interaction.message
    );
    await interaction.editReply({ content: res.message });
    return;
  }

  // Verify (Boy), Verify (Girl), or legacy Verify button
  if (
    interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_BOY_PREFIX) ||
    interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_GIRL_PREFIX) ||
    interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_PREFIX)
  ) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let userId = '';
    let gender: GenderChoice = 'none';
    if (interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_BOY_PREFIX)) {
      userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_APPROVE_BOY_PREFIX.length);
      gender = 'boy';
    } else if (interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_GIRL_PREFIX)) {
      userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_APPROVE_GIRL_PREFIX.length);
      gender = 'girl';
    } else {
      userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_APPROVE_PREFIX.length);
    }

    const target = await guild.members.fetch(userId).catch(() => null);
    if (!target) {
      await interaction.editReply({
        content: 'That member is no longer in the server.',
      });
      return;
    }

    console.log(
      `[verify] ${actor.user.tag} clicked Verify (${gender}) for ${target.user.tag}`
    );
    const res = await approveMember(
      target,
      actor,
      config,
      env.minAccountAgeDays,
      undefined,
      interaction.message,
      gender
    );
    scheduleStatsUpdate(guild, config);
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.customId.startsWith(CUSTOM_IDS.QUEUE_REJECT_PREFIX)) {
    const userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_REJECT_PREFIX.length);
    const modal = new ModalBuilder()
      .setCustomId(`${CUSTOM_IDS.REJECT_MODAL_PREFIX}${userId}`)
      .setTitle('Reject Voice Verification');

    const reasonInput = new TextInputBuilder()
      .setCustomId(CUSTOM_IDS.REJECT_REASON_INPUT)
      .setLabel('Reason for rejection')
      .setPlaceholder('e.g., No microphone, trolling, failed check')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(400);

    const actionInput = new TextInputBuilder()
      .setCustomId(CUSTOM_IDS.REJECT_ACTION_INPUT)
      .setLabel('Type "kick" to kick, or leave blank to keep')
      .setPlaceholder('Leave blank to just disconnect from VC')
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(20);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(reasonInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(actionInput)
    );

    await interaction.showModal(modal);
  }
}

async function handleModalSubmit(
  interaction: ModalSubmitInteraction,
  env: BotEnv
): Promise<void> {
  if (!interaction.guild || !(interaction.member instanceof GuildMember)) {
    return;
  }

  const config = loadGuildConfig();
  if (!config || config.guildId !== interaction.guild.id) {
    await interaction.reply({
      content: 'Server system is not configured.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // LFP Create Modal Submission
  if (interaction.customId === CUSTOM_IDS.LFP_CREATE_MODAL) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const mode = interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_MODE_INPUT);
    const code = interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_CODE_INPUT);
    const sizeRaw = Number(
      interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_SIZE_INPUT)
    );
    const rank = interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_RANK_INPUT);
    const note = interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_NOTE_INPUT);

    const fallbackChannel =
      interaction.channel?.type === ChannelType.GuildText
        ? (interaction.channel as TextChannel)
        : undefined;

    const res = await createLfpParty(interaction.member, config, {
      mode,
      code,
      maxSize: Number.isFinite(sizeRaw) ? sizeRaw : 5,
      rank,
      note,
      pingEvents: true,
      fallbackChannel,
    });
    await interaction.editReply({ content: res.message });
    return;
  }

  // LFP Update Code Modal Submission
  if (interaction.customId.startsWith(CUSTOM_IDS.LFP_CODE_MODAL_PREFIX)) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const partyId = interaction.customId.slice(
      CUSTOM_IDS.LFP_CODE_MODAL_PREFIX.length
    );
    const newCode = interaction.fields.getTextInputValue(CUSTOM_IDS.LFP_CODE_INPUT);
    const res = await updateLfpPartyCode(
      partyId,
      newCode,
      interaction.member,
      interaction.message ?? undefined,
      isStaffMember(interaction.member, config)
    );
    await interaction.editReply({ content: res.reply });
    return;
  }

  if (!interaction.customId.startsWith(CUSTOM_IDS.REJECT_MODAL_PREFIX)) {
    return;
  }

  const staff = interaction.member;
  if (!isStaffMember(staff, config)) {
    await interaction.reply({
      content: 'Only Staff can submit rejection decisions.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const userId = interaction.customId.slice(CUSTOM_IDS.REJECT_MODAL_PREFIX.length);
  const target = await interaction.guild.members.fetch(userId).catch(() => null);
  if (!target) {
    await interaction.editReply({
      content: 'That member has already left the server.',
    });
    return;
  }

  const reason = interaction.fields.getTextInputValue(CUSTOM_IDS.REJECT_REASON_INPUT);
  const actionRaw = interaction.fields
    .getTextInputValue(CUSTOM_IDS.REJECT_ACTION_INPUT)
    .trim()
    .toLowerCase();
  const shouldKick = actionRaw === 'kick' || actionRaw === 'yes';

  console.log(
    `[verify] ${staff.user.tag} rejected ${target.user.tag} (kick=${shouldKick})`
  );
  const res = await rejectMember(
    target,
    staff,
    config,
    env.minAccountAgeDays,
    reason,
    shouldKick,
    interaction.message ?? undefined
  );
  await interaction.editReply({ content: res.message });
}

export async function handleInteraction(
  interaction: Interaction,
  env: BotEnv
): Promise<void> {
  try {
    if (interaction.isChatInputCommand()) {
      await handleSlashCommand(interaction, env);
    } else if (interaction.isButton()) {
      await handleButtonInteraction(interaction, env);
    } else if (interaction.isModalSubmit()) {
      await handleModalSubmit(interaction, env);
    }
  } catch (err) {
    console.error('[interaction] Unhandled error:', err);
    const message =
      err instanceof Error
        ? `❌ Error: ${err.message}`
        : '❌ An unexpected error occurred while processing that action.';

    if (interaction.isRepliable()) {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: message }).catch(() => null);
      } else {
        await interaction
          .reply({ content: message, flags: MessageFlags.Ephemeral })
          .catch(() => null);
      }
    }
  }
}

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
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { CUSTOM_IDS, EMBED_COLORS } from '../config/constants.js';
import type { BotEnv } from '../config/env.js';
import { loadGuildConfig } from '../config/store.js';
import { runServerSetup } from '../services/serverSetup.js';
import {
  approveMember,
  checkNotifyCooldown,
  pullMemberToVerifyRoom,
  rejectMember,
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
  const staff = interaction.member;
  const config = loadGuildConfig();

  if (interaction.commandName === 'setup-server') {
    if (!staff.permissions.has(PermissionFlagsBits.Administrator)) {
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
    });

    const embed = new EmbedBuilder()
      .setColor(
        report.hierarchyIssues.length > 0
          ? EMBED_COLORS.WARNING
          : EMBED_COLORS.SUCCESS
      )
      .setTitle('🛠️ The Backstage — Voice Verification Setup Complete')
      .addFields(
        {
          name: 'Roles',
          value: [
            report.createdRoles.length
              ? `Created: ${report.createdRoles.join(', ')}`
              : null,
            report.reusedRoles.length
              ? `Linked: ${report.reusedRoles.join(', ')}`
              : null,
          ]
            .filter(Boolean)
            .join('\n') || 'None',
          inline: false,
        },
        {
          name: 'Verification Channels',
          value: [
            `Instructions: <#${report.config.channels.howToVerifyId}>`,
            `Waiting Room: <#${report.config.channels.waitingRoomId}>`,
            `Verify Rooms: ${report.config.channels.verifyRoomIds
              .map((id) => `<#${id}>`)
              .join(', ')}`,
            `Staff Queue: <#${report.config.channels.verifyQueueId}>`,
            `Audit Logs: <#${report.config.channels.verificationLogsId}>`,
          ].join('\n'),
          inline: false,
        },
        {
          name: 'Channel Lockdown',
          value: [
            `Locked for Verified: **${report.lockedChannels.length}** channel(s)/categories`,
            `Kept Private (skipped): **${report.skippedPrivateChannels.length}**`,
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

  // All other commands require active setup + Staff permission
  if (!config || config.guildId !== guild.id) {
    await interaction.reply({
      content:
        'Voice verification is not configured for this server yet. Run `/setup-server` (or `npm run setup`) first.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!isStaffMember(staff, config)) {
    await interaction.reply({
      content: 'You need the `Staff` role (or Administrator permission) to use this command.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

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
      [verifiedRole, unverifiedRole].filter((r): r is NonNullable<typeof r> => Boolean(r))
    );

    const embed = new EmbedBuilder()
      .setColor(issues.length ? EMBED_COLORS.WARNING : EMBED_COLORS.PRIMARY)
      .setTitle('📊 Voice Verification Status')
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
            `Logs: <#${config.channels.verificationLogsId}>`,
          ].join('\n'),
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
        value: '✅ Bot role hierarchy & channel links look healthy.',
      });
    }

    await interaction.editReply({ embeds: [embed] });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('member', true);
  const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);

  if (!targetMember) {
    await interaction.editReply({
      content: 'Could not find that member in this server.',
    });
    return;
  }

  if (interaction.commandName === 'verify') {
    const note = interaction.options.getString('note') ?? undefined;
    const res = await approveMember(
      targetMember,
      staff,
      config,
      env.minAccountAgeDays,
      note
    );
    await interaction.editReply({ content: res.message });
    return;
  }

  if (interaction.commandName === 'pull') {
    const res = await pullMemberToVerifyRoom(
      targetMember,
      staff,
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
      staff,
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
    const res = await unverifyMember(targetMember, staff, config, reason);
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
      content: 'Verification system is not configured yet.',
      flags: MessageFlags.Ephemeral,
    });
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
    // Acknowledge IMMEDIATELY before any REST fetches to avoid Discord's 3s timeout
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

  if (interaction.customId.startsWith(CUSTOM_IDS.QUEUE_APPROVE_PREFIX)) {
    // Acknowledge IMMEDIATELY before any REST fetches to avoid Discord's 3s timeout
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const userId = interaction.customId.slice(CUSTOM_IDS.QUEUE_APPROVE_PREFIX.length);
    const target = await guild.members.fetch(userId).catch(() => null);
    if (!target) {
      await interaction.editReply({
        content: 'That member is no longer in the server.',
      });
      return;
    }

    console.log(`[verify] ${actor.user.tag} clicked Verify for ${target.user.tag}`);
    const res = await approveMember(
      target,
      actor,
      config,
      env.minAccountAgeDays,
      undefined,
      interaction.message
    );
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

  if (!interaction.customId.startsWith(CUSTOM_IDS.REJECT_MODAL_PREFIX)) {
    return;
  }

  const config = loadGuildConfig();
  if (!config || config.guildId !== interaction.guild.id) {
    await interaction.reply({
      content: 'Verification system is not configured.',
      flags: MessageFlags.Ephemeral,
    });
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

  // Acknowledge IMMEDIATELY before fetching the target member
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

  console.log(`[verify] ${staff.user.tag} rejected ${target.user.tag} (kick=${shouldKick})`);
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

import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export const slashCommands = [
  new SlashCommandBuilder()
    .setName('setup-server')
    .setDescription(
      'Create/sync voice verification roles, channels, staff queue, and lock main rooms'
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((opt) =>
      opt
        .setName('lock_existing')
        .setDescription(
          'Lock existing public categories/channels behind the Verified role (default: true)'
        )
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('create_starter_rooms')
        .setDescription(
          'Create starter Backstage rooms (general, announcements, media, lounge VC) (default: false)'
        )
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Voice-verify a member and unlock all Backstage channels')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member who passed voice verification')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('note')
        .setDescription('Optional staff note recorded in verification logs')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('pull')
    .setDescription('Pull a waiting member into a private Verify Room')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member to move into a Verify Room')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('reject')
    .setDescription('Reject a member during voice verification')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member to reject')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('reason')
        .setDescription('Reason for rejection')
        .setRequired(true)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('kick')
        .setDescription('Also kick the member from the server (default: false)')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('unverify')
    .setDescription('Revoke a member’s Verified role and send them back to verification')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member to unverify')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('reason')
        .setDescription('Reason for removing Verified role')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('verify-status')
    .setDescription('View live verification queue stats and bot configuration health'),
].map((cmd) => cmd.toJSON());

import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export const slashCommands = [
  new SlashCommandBuilder()
    .setName('setup-server')
    .setDescription(
      'Create/sync verification, LFP, live Server Stats, Gender roles, and AutoMod'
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
          'Create starter Backstage rooms if missing (default: false)'
        )
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Voice-verify a member, set gender role, and unlock all channels')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member who passed voice verification')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('gender')
        .setDescription('Assign Gender role during verification')
        .setRequired(false)
        .addChoices(
          { name: '☁️ Boy', value: 'boy' },
          { name: '🌸 Girl', value: 'girl' },
          { name: 'Skip / None', value: 'none' }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName('note')
        .setDescription('Optional staff note recorded in verification logs')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('gender')
    .setDescription('Assign or update a member’s Gender role (Boy / Girl)')
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Member to update')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('role')
        .setDescription('Gender role to assign')
        .setRequired(true)
        .addChoices(
          { name: '☁️ Boy', value: 'boy' },
          { name: '🌸 Girl', value: 'girl' },
          { name: 'Remove Gender Role', value: 'none' }
        )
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

  new SlashCommandBuilder()
    .setName('lfp')
    .setDescription('Create a live Looking For Party (LFP) squad post')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Game or mode (e.g., Valorant Comp, 5 Stack, Unrated)')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('code')
        .setDescription('Party Code / Lobby Code or Riot ID (e.g., ABC123)')
        .setRequired(false)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('size')
        .setDescription('Total party size (2 to 5)')
        .setMinValue(2)
        .setMaxValue(5)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('rank')
        .setDescription('Rank range (e.g., Gold - Diamond, Any Rank)')
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('note')
        .setDescription('Server region, mic requirement, or notes')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('ping_events')
        .setDescription('Ping @Valorant Events (default: true, 3-min cooldown)')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('lfp-list')
    .setDescription('View all currently open LFP parties across The Backstage'),

  new SlashCommandBuilder()
    .setName('banword')
    .setDescription('Manage 24/7 Discord AutoMod banned keywords (Staff only)')
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a banned word or wildcard (e.g., badword or *badword*)')
        .addStringOption((opt) =>
          opt.setName('word').setDescription('Keyword to ban').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a word from the banned keywords list')
        .addStringOption((opt) =>
          opt.setName('word').setDescription('Keyword to remove').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List all active banned keywords')
    ),

  new SlashCommandBuilder()
    .setName('strikes')
    .setDescription('View or reset a member’s AutoMod keyword ban strikes (Staff)')
    .addStringOption((opt) =>
      opt
        .setName('action')
        .setDescription('Action to perform')
        .setRequired(true)
        .addChoices(
          { name: 'View strikes', value: 'view' },
          { name: 'Reset strikes to 0', value: 'reset' }
        )
    )
    .addUserOption((opt) =>
      opt
        .setName('member')
        .setDescription('Target member')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('refresh-stats')
    .setDescription('Refresh live Server Stats voice counters immediately (Staff)'),
].map((cmd) => cmd.toJSON());

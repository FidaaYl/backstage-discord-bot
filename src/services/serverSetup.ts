import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CategoryChannel,
  ChannelType,
  EmbedBuilder,
  Guild,
  GuildBasedChannel,
  OverwriteResolvable,
  PermissionFlagsBits,
  Role,
  TextChannel,
  VoiceChannel,
} from 'discord.js';
import {
  CATEGORY_NAMES,
  CHANNEL_NAMES,
  CUSTOM_IDS,
  EMBED_COLORS,
  ROLE_COLORS,
  ROLE_NAMES,
} from '../config/constants.js';
import {
  GuildVerificationConfig,
  loadGuildConfig,
  saveGuildConfig,
} from '../config/store.js';
import { checkBotRoleHierarchy, HierarchyIssue } from '../utils/permissions.js';
import { ensureAutoModRules } from './automodService.js';
import { ensureLfpCreatorPanel } from './lfpService.js';
import { updateServerStats } from './statsService.js';

export interface SetupOptions {
  createStarterRooms: boolean;
  lockExistingChannels: boolean;
  grandfatherExistingMembers?: boolean;
  keepRulesAndStatsVisible?: boolean;
}

export interface SetupReport {
  config: GuildVerificationConfig;
  createdRoles: string[];
  reusedRoles: string[];
  cleanedRoles: string[];
  linkedStaffRoles: string[];
  createdChannels: string[];
  reusedChannels: string[];
  lockedChannels: string[];
  keptPublicChannels: string[];
  skippedPrivateChannels: string[];
  grandfatheredMembers: number;
  automodRulesConfigured: number;
  hierarchyIssues: HierarchyIssue[];
}

function detectExistingStaffRoles(guild: Guild, excludeIds: Set<string>): Role[] {
  const staffPattern = /\b(owner|co-owner|admin|moderator|mod|staff|developer|devloper|verifier)\b/i;
  return [...guild.roles.cache.values()].filter(
    (r) =>
      !r.managed &&
      r.id !== guild.roles.everyone.id &&
      !excludeIds.has(r.id) &&
      staffPattern.test(r.name)
  );
}

async function ensureRole(
  guild: Guild,
  preferredId: string | undefined,
  name: string,
  color: number,
  permissions: bigint[] = [],
  report: { created: string[]; reused: string[] }
): Promise<Role> {
  if (preferredId) {
    const byId = guild.roles.cache.get(preferredId);
    if (byId) {
      report.reused.push(byId.name);
      return byId;
    }
  }

  const byName = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === name.toLowerCase()
  );
  if (byName) {
    report.reused.push(byName.name);
    return byName;
  }

  const created = await guild.roles.create({
    name,
    color,
    permissions,
    reason: 'The Backstage Voice Verification automated setup',
  });
  report.created.push(created.name);
  return created;
}

async function ensureCategory(
  guild: Guild,
  preferredId: string | undefined,
  name: string,
  permissionOverwrites: OverwriteResolvable[],
  report: { created: string[]; reused: string[] },
  position?: number
): Promise<CategoryChannel> {
  let existing: GuildBasedChannel | undefined;
  if (preferredId) {
    existing = guild.channels.cache.get(preferredId);
  }
  if (!existing) {
    existing = guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildCategory &&
        c.name.toLowerCase() === name.toLowerCase()
    );
  }

  if (existing && existing.type === ChannelType.GuildCategory) {
    await existing.permissionOverwrites.set(
      permissionOverwrites,
      'Syncing verification category permissions'
    );
    if (typeof position === 'number') {
      await existing.setPosition(position).catch(() => null);
    }
    report.reused.push(existing.name);
    return existing;
  }

  const created = await guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites,
    position,
    reason: 'The Backstage Voice Verification automated setup',
  });
  report.created.push(created.name);
  return created;
}

async function ensureTextChannel(
  guild: Guild,
  parent: CategoryChannel,
  preferredId: string | undefined,
  name: string,
  topic: string,
  permissionOverwrites: OverwriteResolvable[],
  report: { created: string[]; reused: string[] },
  rateLimitPerUser = 0
): Promise<TextChannel> {
  let existing: GuildBasedChannel | undefined;
  if (preferredId) {
    existing = guild.channels.cache.get(preferredId);
  }
  if (!existing) {
    existing = guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        c.name.toLowerCase() === name.toLowerCase() &&
        c.parentId === parent.id
    );
  }

  if (existing && existing.type === ChannelType.GuildText) {
    await existing.edit({
      parent: parent.id,
      topic,
      rateLimitPerUser,
      permissionOverwrites,
      reason: 'Syncing verification text channel',
    });
    report.reused.push(`#${existing.name}`);
    return existing;
  }

  const created = await guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent: parent.id,
    topic,
    rateLimitPerUser,
    permissionOverwrites,
    reason: 'The Backstage Voice Verification automated setup',
  });
  report.created.push(`#${created.name}`);
  return created;
}

async function ensureVoiceChannel(
  guild: Guild,
  parent: CategoryChannel,
  preferredId: string | undefined,
  name: string,
  permissionOverwrites: OverwriteResolvable[],
  report: { created: string[]; reused: string[] },
  userLimit = 0
): Promise<VoiceChannel> {
  let existing: GuildBasedChannel | undefined;
  if (preferredId) {
    existing = guild.channels.cache.get(preferredId);
  }
  if (!existing) {
    existing = guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildVoice &&
        c.name.toLowerCase() === name.toLowerCase() &&
        c.parentId === parent.id
    );
  }

  if (existing && existing.type === ChannelType.GuildVoice) {
    await existing.edit({
      parent: parent.id,
      userLimit,
      permissionOverwrites,
      reason: 'Syncing voice channel',
    });
    report.reused.push(existing.name);
    return existing;
  }

  const created = await guild.channels.create({
    name,
    type: ChannelType.GuildVoice,
    parent: parent.id,
    userLimit,
    permissionOverwrites,
    reason: 'The Backstage automated setup',
  });
  report.created.push(created.name);
  return created;
}

export async function ensureGirlsWelcomePanel(channel: TextChannel): Promise<void> {
  const botId = channel.client.user.id;
  const guildIcon = channel.guild.iconURL({ size: 256 });
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.GIRLS)
    .setAuthor({
      name: `${channel.guild.name} • Private Safe Space`,
      iconURL: guildIcon ?? undefined,
    })
    .setTitle('🌸 Welcome to the Girls Only Lounge')
    .setDescription(
      [
        'This private category is exclusively for **voice-verified female members** (`🌸・Girl`).',
        '',
        '**Your Private Rooms**',
        '💬 **#🌸・girls-chat** — Hang out, chat, and connect freely.',
        '🖼️ **#🖼️・girls-media** — Clips, setups, outfits, memes, and photos.',
        '🎙️ **〔🌸〕Girls Lounge** — Chill private voice room.',
        '🎮 **〔🌸〕Girls 5-Stack** — Private 5-player squad room for Valorant & games.',
        '',
        '> 🔒 *Privacy first: what’s shared in Girls Only stays in Girls Only.*',
      ].join('\n')
    )
    .setFooter({ text: 'The Backstage • Verified Girls Only' });

  if (guildIcon) {
    embed.setThumbnail(guildIcon);
  }

  const recent = await channel.messages.fetch({ limit: 15 });
  const existing = recent.find(
    (m) =>
      m.author.id === botId &&
      m.embeds.some((e) => e.title?.includes('Girls Only Lounge'))
  );

  if (existing) {
    await existing.edit({ embeds: [embed] });
  } else {
    const sent = await channel.send({ embeds: [embed] });
    await sent.pin().catch(() => null);
  }
}

export async function ensureBotGuidePanel(
  channel: TextChannel,
  lfpChannelId?: string
): Promise<void> {
  const botId = channel.client.user.id;
  const guildIcon = channel.guild.iconURL({ size: 256 });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.PRIMARY)
    .setAuthor({
      name: `${channel.guild.name} • Command Center`,
      iconURL: guildIcon ?? undefined,
    })
    .setTitle('🤖 Backstage Guard — Quick Guide')
    .setDescription(
      [
        'Use this channel for bot commands so `#💬・main-chat` stays clean.',
        '',
        '**🎮 Member Commands**',
        `• \`/lfp\` — Create a live Looking For Party squad card${
          lfpChannelId ? ` in <#${lfpChannelId}>` : ''
        } (with Party Code, Rank & VC link)`,
        '• `/lfp-list` — View all open LFP parties live right now',
        '',
        '**🛡️ Staff & Verifier Commands**',
        '• `/verify` · `/pull` · `/reject` · `/unverify` — Voice Verification controls',
        '• `/gender` — Assign or update a member’s `☁️・Boy` / `🌸・Girl` role',
        '• `/banword add|remove|list` — Manage 24/7 Discord AutoMod banned keywords',
        '• `/strikes` — View or reset a member’s 3-strike AutoMod count',
        '• `/verify-status` · `/refresh-stats` — System health & live Server Stats',
      ].join('\n')
    )
    .setFooter({ text: 'The Backstage • Backstage Guard 24/7' });

  if (guildIcon) {
    embed.setThumbnail(guildIcon);
  }

  const recent = await channel.messages.fetch({ limit: 15 });
  const existing = recent.find(
    (m) =>
      m.author.id === botId &&
      m.embeds.some((e) => e.title?.includes('Backstage Guard — Quick Guide'))
  );

  if (existing) {
    await existing.edit({ embeds: [embed] });
  } else {
    const sent = await channel.send({ embeds: [embed] });
    await sent.pin().catch(() => null);
  }
}

export async function ensureHowToVerifyPanel(
  channel: TextChannel,
  waitingRoomId: string,
  guildName: string
): Promise<void> {
  const botId = channel.client.user.id;
  const guildIcon = channel.guild.iconURL({ size: 256 });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.PRIMARY)
    .setAuthor({
      name: `${guildName} • Entry Gate`,
      iconURL: guildIcon ?? undefined,
    })
    .setTitle('🎙️ Voice Verification Required')
    .setDescription(
      [
        'To keep **The Backstage** safe, friendly, and troll-free, every new member completes a quick **15-second voice check** before entering.',
        '',
        '**How to Unlock the Server**',
        `1️⃣ **Join <#${waitingRoomId}>** and stay connected.`,
        '2️⃣ **Wait for Staff** — a verifier is alerted automatically and will pull you into a private **Verify Room**.',
        '3️⃣ **Say hello on mic** — quick voice check so Staff can verify you and assign your role.',
        '4️⃣ **Instant Unlock** — gain access to **Chat, Voice, Valorant LFP, Self-Roles**, and **Girls Only** *(for verified females)*!',
        '',
        '> 🔔 Already sitting in the Waiting Room? Tap the button below to nudge online Staff.',
      ].join('\n')
    )
    .setFooter({ text: 'The Backstage • Voice Verification System' });

  if (guildIcon) {
    embed.setThumbnail(guildIcon);
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(CUSTOM_IDS.PING_STAFF)
      .setLabel('Notify Staff (I am in Waiting Room)')
      .setEmoji('🔔')
      .setStyle(ButtonStyle.Primary)
  );

  const recent = await channel.messages.fetch({ limit: 15 });
  const existingPanel = recent.find(
    (msg) =>
      msg.author.id === botId &&
      msg.components.some(
        (r) =>
          'components' in r &&
          r.components.some(
            (c) => 'customId' in c && c.customId === CUSTOM_IDS.PING_STAFF
          )
      )
  );

  if (existingPanel) {
    await existingPanel.edit({ embeds: [embed], components: [row] });
  } else {
    await channel.send({ embeds: [embed], components: [row] });
  }
}

export async function runServerSetup(
  guild: Guild,
  options: SetupOptions
): Promise<SetupReport> {
  await guild.roles.fetch();
  await guild.channels.fetch();

  const existingConfig = loadGuildConfig();
  const prev = existingConfig?.guildId === guild.id ? existingConfig : null;

  const roleReport = { created: [] as string[], reused: [] as string[] };
  const cleanedRoles: string[] = [];
  const channelReport = { created: [] as string[], reused: [] as string[] };
  const lockedChannels: string[] = [];
  const keptPublicChannels: string[] = [];
  const skippedPrivateChannels: string[] = [];

  const botMember = guild.members.me ?? (await guild.members.fetchMe());
  const everyoneId = guild.roles.everyone.id;
  const keepRulesAndStats = options.keepRulesAndStatsVisible ?? true;

  // 0. Clean up stray empty "new role" entries
  await guild.members.fetch().catch(() => null);
  for (const r of guild.roles.cache.values()) {
    if (
      r.name.toLowerCase() === 'new role' &&
      !r.managed &&
      r.editable &&
      r.members.size === 0
    ) {
      await r
        .delete('Cleaning up unused empty "new role" during Backstage setup')
        .then(() => cleanedRoles.push(`${r.name} (${r.id})`))
        .catch(() => null);
    }
  }

  // 1. Ensure Core Verification Roles
  const staffRole = await ensureRole(
    guild,
    prev?.roles.staffId,
    ROLE_NAMES.STAFF,
    ROLE_COLORS.STAFF,
    [
      PermissionFlagsBits.MoveMembers,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.DeafenMembers,
      PermissionFlagsBits.ManageMessages,
    ],
    roleReport
  );

  const verifiedRole = await ensureRole(
    guild,
    prev?.roles.verifiedId,
    ROLE_NAMES.VERIFIED,
    ROLE_COLORS.VERIFIED,
    [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.UseExternalEmojis,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.UseVAD,
      PermissionFlagsBits.Stream,
    ],
    roleReport
  );

  // Ensure existing Verified role also has Speak + UseVAD + basic chat permissions
  if (
    !verifiedRole.permissions.has(PermissionFlagsBits.UseVAD) ||
    !verifiedRole.permissions.has(PermissionFlagsBits.Speak)
  ) {
    await verifiedRole
      .setPermissions(
        [
          ...verifiedRole.permissions.toArray(),
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.UseExternalEmojis,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD,
          PermissionFlagsBits.Stream,
        ],
        'Ensuring Verified members can speak with Voice Activity and chat'
      )
      .catch(() => null);
  }

  const unverifiedRole = await ensureRole(
    guild,
    prev?.roles.unverifiedId,
    ROLE_NAMES.UNVERIFIED,
    ROLE_COLORS.UNVERIFIED,
    [],
    roleReport
  );

  // Auto-link existing server staff roles (Owner, Co-Owner, DEVLOPER, Admin, etc.)
  const extraStaffRoles = detectExistingStaffRoles(
    guild,
    new Set([staffRole.id, verifiedRole.id, unverifiedRole.id])
  );
  const allStaffRoles = [staffRole, ...extraStaffRoles];
  const allStaffRoleIds = new Set(allStaffRoles.map((r) => r.id));

  const staffFullOverwrites = (allowFlags: bigint[]): OverwriteResolvable[] =>
    allStaffRoles.map((r) => ({
      id: r.id,
      allow: allowFlags,
    }));

  // 2. Ensure Verification Category (visible to @everyone / Unverified + Staff, HIDDEN from Verified)
  const verificationCategoryOverwrites: OverwriteResolvable[] = [
    {
      id: everyoneId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
      ],
    },
    {
      id: verifiedRole.id,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
    },
    ...staffFullOverwrites([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.MoveMembers,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.DeafenMembers,
      PermissionFlagsBits.ManageMessages,
    ]),
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.MoveMembers,
        PermissionFlagsBits.ManageChannels,
      ],
    },
  ];

  // Put Verification category near the top (pos 1, right below SERVER STATS)
  const verificationCategory = await ensureCategory(
    guild,
    prev?.categories.verificationId,
    CATEGORY_NAMES.VERIFICATION,
    verificationCategoryOverwrites,
    channelReport,
    1
  );

  const howToVerifyChannel = await ensureTextChannel(
    guild,
    verificationCategory,
    prev?.channels.howToVerifyId,
    CHANNEL_NAMES.HOW_TO_VERIFY,
    'Start here to complete voice verification and unlock The Backstage.',
    [
      {
        id: everyoneId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.CreatePrivateThreads,
        ],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      ...staffFullOverwrites([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ]),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
    ],
    channelReport
  );

  const verificationChatChannel = await ensureTextChannel(
    guild,
    verificationCategory,
    prev?.channels.verificationChatId,
    CHANNEL_NAMES.VERIFICATION_CHAT,
    'Lobby chat for unverified members waiting for a voice check.',
    [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
        deny: [
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.MentionEveryone,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.CreatePrivateThreads,
        ],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      ...staffFullOverwrites([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.EmbedLinks,
      ]),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
        ],
      },
    ],
    channelReport,
    10
  );

  const waitingRoomChannel = await ensureVoiceChannel(
    guild,
    verificationCategory,
    prev?.channels.waitingRoomId,
    CHANNEL_NAMES.WAITING_ROOM,
    [
      {
        id: everyoneId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
        deny: [
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.Stream,
          PermissionFlagsBits.UseSoundboard,
          PermissionFlagsBits.UseExternalSounds,
        ],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      ...staffFullOverwrites([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.MoveMembers,
        PermissionFlagsBits.MuteMembers,
        PermissionFlagsBits.DeafenMembers,
      ]),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.MoveMembers,
        ],
      },
    ],
    channelReport
  );

  const verifyRoomOverwrites: OverwriteResolvable[] = [
    {
      id: everyoneId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.UseVAD,
      ],
      deny: [
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Stream,
        PermissionFlagsBits.UseSoundboard,
        PermissionFlagsBits.UseExternalSounds,
      ],
    },
    {
      id: unverifiedRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.UseVAD,
      ],
      deny: [
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Stream,
        PermissionFlagsBits.UseSoundboard,
        PermissionFlagsBits.UseExternalSounds,
      ],
    },
    {
      id: verifiedRole.id,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
    },
    ...staffFullOverwrites([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.UseVAD,
      PermissionFlagsBits.MoveMembers,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.DeafenMembers,
    ]),
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.MoveMembers,
      ],
    },
  ];

  const verifyRoom1 = await ensureVoiceChannel(
    guild,
    verificationCategory,
    prev?.channels.verifyRoomIds?.[0],
    CHANNEL_NAMES.VERIFY_ROOM_1,
    verifyRoomOverwrites,
    channelReport
  );

  const verifyRoom2 = await ensureVoiceChannel(
    guild,
    verificationCategory,
    prev?.channels.verifyRoomIds?.[1],
    CHANNEL_NAMES.VERIFY_ROOM_2,
    verifyRoomOverwrites,
    channelReport
  );

  // 3. Ensure Staff Verification Category (Staff & Admins only)
  const staffCategoryOverwrites: OverwriteResolvable[] = [
    {
      id: everyoneId,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: verifiedRole.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: unverifiedRole.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    ...staffFullOverwrites([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.AttachFiles,
    ]),
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages,
      ],
    },
  ];

  const staffCategory = await ensureCategory(
    guild,
    prev?.categories.staffVerifyId,
    CATEGORY_NAMES.STAFF_VERIFY,
    staffCategoryOverwrites,
    channelReport
  );

  const verifyQueueChannel = await ensureTextChannel(
    guild,
    staffCategory,
    prev?.channels.verifyQueueId,
    CHANNEL_NAMES.VERIFY_QUEUE,
    'Live queue of members waiting for voice verification. Pull, Verify, or Reject directly from here.',
    staffCategoryOverwrites,
    channelReport
  );

  const verificationLogsChannel = await ensureTextChannel(
    guild,
    staffCategory,
    prev?.channels.verificationLogsId,
    CHANNEL_NAMES.VERIFICATION_LOGS,
    'Read-only audit log of all voice verification approvals, rejections, and unverifications.',
    [
      {
        id: everyoneId,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: unverifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      ...allStaffRoles.map((r) => ({
        id: r.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages],
      })),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.EmbedLinks,
        ],
      },
    ],
    channelReport
  );

  const automodLogsChannel = await ensureTextChannel(
    guild,
    staffCategory,
    prev?.channels.automodLogsId,
    CHANNEL_NAMES.AUTOMOD_LOGS,
    '24/7 Discord AutoMod alerts, keyword violations, and 3-strike Auto-Ban logs.',
    [
      {
        id: everyoneId,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: unverifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      ...allStaffRoles.map((r) => ({
        id: r.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages],
      })),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.EmbedLinks,
        ],
      },
    ],
    channelReport
  );

  // 3b. Ensure #🎮・lfp + clean missing CHAT rooms inside CHAT category
  const chatCategory = guild.channels.cache.find(
    (c): c is CategoryChannel =>
      c.type === ChannelType.GuildCategory && /\bchat\b/i.test(c.name)
  );
  let lfpChannel: TextChannel | undefined;
  const verifiedChatOverwrites: OverwriteResolvable[] = [
    {
      id: everyoneId,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: unverifiedRole.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: verifiedRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AddReactions,
      ],
    },
    ...staffFullOverwrites([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.ManageMessages,
    ]),
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];

  if (chatCategory) {
    lfpChannel = await ensureTextChannel(
      guild,
      chatCategory,
      prev?.channels.lfpId,
      CHANNEL_NAMES.LFP,
      'Looking For Party (LFP) — create or join Valorant & gaming squads live!',
      verifiedChatOverwrites,
      channelReport
    );
    await ensureLfpCreatorPanel(lfpChannel);

    await ensureTextChannel(
      guild,
      chatCategory,
      undefined,
      CHANNEL_NAMES.MEDIA_CLIPS,
      'Share Valorant aces, clips, screenshots, setups, and memes.',
      verifiedChatOverwrites,
      channelReport
    );

    const botCommandsChannel = await ensureTextChannel(
      guild,
      chatCategory,
      undefined,
      CHANNEL_NAMES.BOT_COMMANDS,
      'Run bot slash commands, checks, and stats here to keep main chat clean.',
      verifiedChatOverwrites,
      channelReport
    );
    await ensureBotGuidePanel(botCommandsChannel, lfpChannel.id);

    await ensureTextChannel(
      guild,
      chatCategory,
      undefined,
      CHANNEL_NAMES.MUSIC,
      'Share tracks, playlists, and music bot requests.',
      verifiedChatOverwrites,
      channelReport
    );
  }

  // 3b-2. Polish VOICE category (fix header, add Public #1, Duo/Trio, clean 5 Stack #1/#2, AFK at bottom)
  const voiceCategory = guild.channels.cache.find(
    (c): c is CategoryChannel =>
      c.type === ChannelType.GuildCategory && /voice/i.test(c.name)
  );
  if (voiceCategory) {
    if (voiceCategory.name !== CATEGORY_NAMES.VOICE_CLEAN) {
      await voiceCategory
        .setName(CATEGORY_NAMES.VOICE_CLEAN, 'Polishing Voice category header')
        .catch(() => null);
    }

    const verifiedVoiceOverwrites: OverwriteResolvable[] = [
      {
        id: everyoneId,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: unverifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: verifiedRole.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD,
          PermissionFlagsBits.Stream,
        ],
      },
      ...staffFullOverwrites([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.UseVAD,
        PermissionFlagsBits.MoveMembers,
        PermissionFlagsBits.MuteMembers,
        PermissionFlagsBits.DeafenMembers,
      ]),
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.MoveMembers,
        ],
      },
    ];

    const pub1 = await ensureVoiceChannel(
      guild,
      voiceCategory,
      undefined,
      CHANNEL_NAMES.VOICE_PUBLIC_1,
      verifiedVoiceOverwrites,
      channelReport,
      0
    );
    await pub1.setPosition(0).catch(() => null);

    // Clean up existing "5 stack" channels into consistent "〔🔊〕5 Stack #1" / "#2" with 5-user limit
    const existingFiveStacks = [...guild.channels.cache.values()]
      .filter(
        (c): c is VoiceChannel =>
          c.type === ChannelType.GuildVoice &&
          c.parentId === voiceCategory.id &&
          /5\s*stack/i.test(c.name)
      )
      .sort((a, b) => a.position - b.position);

    for (let i = 0; i < existingFiveStacks.length; i++) {
      const targetName = `〔🔊〕5 Stack #${i + 1}`;
      await existingFiveStacks[i]
        .edit({
          name: targetName,
          userLimit: 5,
          permissionOverwrites: verifiedVoiceOverwrites,
          reason: 'Standardizing 5 Stack voice room naming and 5-player cap',
        })
        .catch(() => null);
    }

    await ensureVoiceChannel(
      guild,
      voiceCategory,
      undefined,
      CHANNEL_NAMES.VOICE_DUO_TRIO,
      verifiedVoiceOverwrites,
      channelReport,
      3
    );

    // Ensure AFK channel sits at bottom and disables Speak
    const afkCh = guild.channels.cache.find(
      (c): c is VoiceChannel =>
        c.type === ChannelType.GuildVoice &&
        c.parentId === voiceCategory.id &&
        /afk/i.test(c.name)
    );
    if (afkCh) {
      await afkCh.permissionOverwrites
        .edit(
          verifiedRole.id,
          { ViewChannel: true, Connect: true, Speak: false },
          { reason: 'Keeping AFK room silent' }
        )
        .catch(() => null);
      const voiceKidsCount = guild.channels.cache.filter(
        (c) => c.parentId === voiceCategory.id && c.type === ChannelType.GuildVoice
      ).size;
      await afkCh.setPosition(Math.max(0, voiceKidsCount - 1)).catch(() => null);
    }
  }

  // 3b-3. Ensure GIRLS ONLY Category (strictly for verified females with 🌸・Girl role!)
  const boyRoleEarly = guild.roles.cache.find((r) => /boy/i.test(r.name));
  const girlRoleEarly = guild.roles.cache.find((r) => /girl/i.test(r.name));
  let girlsOnlyCategory: CategoryChannel | undefined;
  let girlsChatChannel: TextChannel | undefined;

  if (girlRoleEarly) {
    const girlsOverwrites: OverwriteResolvable[] = [
      {
        id: everyoneId,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: unverifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: verifiedRole.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      ...(boyRoleEarly
        ? [
            {
              id: boyRoleEarly.id,
              deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
            },
          ]
        : []),
      {
        id: girlRoleEarly.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD,
          PermissionFlagsBits.Stream,
        ],
      },
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];

    girlsOnlyCategory = await ensureCategory(
      guild,
      prev?.categories.girlsOnlyId,
      CATEGORY_NAMES.GIRLS_ONLY,
      girlsOverwrites,
      channelReport,
      5
    );

    girlsChatChannel = await ensureTextChannel(
      guild,
      girlsOnlyCategory,
      prev?.channels.girlsChatId,
      CHANNEL_NAMES.GIRLS_CHAT,
      'Private chat exclusively for voice-verified female members of The Backstage.',
      girlsOverwrites,
      channelReport
    );
    await ensureGirlsWelcomePanel(girlsChatChannel);

    await ensureTextChannel(
      guild,
      girlsOnlyCategory,
      undefined,
      CHANNEL_NAMES.GIRLS_MEDIA,
      'Private media, clips, setups, and photos for verified female members.',
      girlsOverwrites,
      channelReport
    );

    await ensureVoiceChannel(
      guild,
      girlsOnlyCategory,
      undefined,
      CHANNEL_NAMES.GIRLS_LOUNGE,
      girlsOverwrites,
      channelReport,
      0
    );

    await ensureVoiceChannel(
      guild,
      girlsOnlyCategory,
      undefined,
      CHANNEL_NAMES.GIRLS_5STACK,
      girlsOverwrites,
      channelReport,
      5
    );
  }

  // 3c. Ensure Live Server Stats voice counters inside SERVER STATS
  const statsCategory = guild.channels.cache.find(
    (c): c is CategoryChannel =>
      c.type === ChannelType.GuildCategory && /server\s*stats/i.test(c.name)
  );
  let statsMembersId = prev?.channels.statsMembersId;
  let statsVerifiedId = prev?.channels.statsVerifiedId;
  let statsVoiceId = prev?.channels.statsVoiceId;

  if (statsCategory) {
    const statOverwrites: OverwriteResolvable[] = [
      {
        id: everyoneId,
        allow: [PermissionFlagsBits.ViewChannel],
        deny: [PermissionFlagsBits.Connect],
      },
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      },
    ];

    // Reuse existing "Members: ..." voice channel if present
    let membersCh =
      (statsMembersId
        ? guild.channels.cache.get(statsMembersId)
        : undefined) ??
      guild.channels.cache.find(
        (c) =>
          c.parentId === statsCategory.id &&
          c.type === ChannelType.GuildVoice &&
          /members:/i.test(c.name)
      );
    if (!membersCh) {
      membersCh = await ensureVoiceChannel(
        guild,
        statsCategory,
        undefined,
        `👥 Members: ${guild.memberCount}`,
        statOverwrites,
        channelReport
      );
    } else if (membersCh.type === ChannelType.GuildVoice) {
      await membersCh.permissionOverwrites
        .set(statOverwrites, 'Syncing stats channel overwrites')
        .catch(() => null);
    }
    statsMembersId = membersCh.id;

    let verifiedCh =
      (statsVerifiedId
        ? guild.channels.cache.get(statsVerifiedId)
        : undefined) ??
      guild.channels.cache.find(
        (c) =>
          c.parentId === statsCategory.id &&
          c.type === ChannelType.GuildVoice &&
          /verified:/i.test(c.name)
      );
    if (!verifiedCh) {
      verifiedCh = await ensureVoiceChannel(
        guild,
        statsCategory,
        undefined,
        '✅ Verified: 0',
        statOverwrites,
        channelReport
      );
    }
    statsVerifiedId = verifiedCh.id;

    let voiceCh =
      (statsVoiceId ? guild.channels.cache.get(statsVoiceId) : undefined) ??
      guild.channels.cache.find(
        (c) =>
          c.parentId === statsCategory.id &&
          c.type === ChannelType.GuildVoice &&
          /in\s*voice:/i.test(c.name)
      );
    if (!voiceCh) {
      voiceCh = await ensureVoiceChannel(
        guild,
        statsCategory,
        undefined,
        '🎙️ In Voice: 0',
        statOverwrites,
        channelReport
      );
    }
    statsVoiceId = voiceCh.id;
  }

  // 3d. Configure 24/7 Discord Native AutoMod (Banned Keywords + Mention Spam)
  const automodResult = await ensureAutoModRules(
    guild,
    automodLogsChannel.id,
    extraStaffRoles.map((r) => r.id)
  );

  // Post / update instructions panel
  await ensureHowToVerifyPanel(howToVerifyChannel, waitingRoomChannel.id, guild.name);

  // 4. Grandfather existing human members FIRST so current community never flickers out
  let grandfatheredMembers = 0;
  if (options.grandfatherExistingMembers) {
    const members = await guild.members.fetch();
    for (const member of members.values()) {
      if (member.user.bot) continue;
      if (member.roles.cache.has(verifiedRole.id)) continue;
      try {
        await member.roles.add(
          verifiedRole,
          'Grandfathering existing Backstage member during Voice Verification rollout'
        );
        grandfatheredMembers++;
      } catch (err) {
        console.warn(
          `[grandfather] Could not add Verified to ${member.user.tag}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  // 5. Lock existing public categories & channels behind Verified role
  const protectedCategoryIds = new Set([
    verificationCategory.id,
    staffCategory.id,
    ...(girlsOnlyCategory ? [girlsOnlyCategory.id] : []),
  ]);
  const protectedChannelIds = new Set([
    howToVerifyChannel.id,
    verificationChatChannel.id,
    waitingRoomChannel.id,
    verifyRoom1.id,
    verifyRoom2.id,
    verifyQueueChannel.id,
    verificationLogsChannel.id,
    automodLogsChannel.id,
    ...(lfpChannel ? [lfpChannel.id] : []),
  ]);

  let detectedWelcomeChannelId = prev?.channels.welcomeChannelId;

  if (options.lockExistingChannels) {
    await guild.channels.fetch();

    // Identify SERVER STATS category & rules channels that should remain visible before verification
    const publicAllowedCategoryIds = new Set<string>();
    const publicAllowedChannelIds = new Set<string>();

    if (keepRulesAndStats) {
      for (const ch of guild.channels.cache.values()) {
        if (
          ch.type === ChannelType.GuildCategory &&
          /server\s*stats/i.test(ch.name)
        ) {
          publicAllowedCategoryIds.add(ch.id);
        }
        if (
          ch.type === ChannelType.GuildText &&
          /rules/i.test(ch.name) &&
          !protectedChannelIds.has(ch.id)
        ) {
          publicAllowedChannelIds.add(ch.id);
        }
      }
      // Include children of SERVER STATS
      for (const ch of guild.channels.cache.values()) {
        if (ch.parentId && publicAllowedCategoryIds.has(ch.parentId)) {
          publicAllowedChannelIds.add(ch.id);
        }
      }
    }

    for (const channel of guild.channels.cache.values()) {
      if (protectedCategoryIds.has(channel.id) || protectedChannelIds.has(channel.id)) {
        continue;
      }
      if (channel.parentId && protectedCategoryIds.has(channel.parentId)) {
        continue;
      }
      if (channel.isThread() || !('permissionOverwrites' in channel)) {
        continue;
      }

      // Keep SERVER STATS and Rules visible before verification
      if (
        publicAllowedCategoryIds.has(channel.id) ||
        publicAllowedChannelIds.has(channel.id)
      ) {
        if (channel.type === ChannelType.GuildText) {
          await channel.permissionOverwrites.edit(
            everyoneId,
            { ViewChannel: true, ReadMessageHistory: true, SendMessages: false },
            { reason: 'Keeping Rules readable before Voice Verification' }
          );
          await channel.permissionOverwrites.edit(
            unverifiedRole.id,
            { ViewChannel: true, ReadMessageHistory: true, SendMessages: false },
            { reason: 'Keeping Rules readable for Unverified members' }
          );
        }
        keptPublicChannels.push(channel.name);
        continue;
      }

      // Preserve existing private/admin/ticket channels so we NEVER leak them to Verified
      const everyoneOverwrite = channel.permissionOverwrites.cache.get(everyoneId);
      const verifiedOverwrite = channel.permissionOverwrites.cache.get(verifiedRole.id);
      const parentChannel = channel.parentId
        ? guild.channels.cache.get(channel.parentId)
        : null;
      const parentIsPrivate = Boolean(
        parentChannel &&
          'permissionOverwrites' in parentChannel &&
          parentChannel.permissionOverwrites.cache
            .get(everyoneId)
            ?.deny.has(PermissionFlagsBits.ViewChannel) &&
          !parentChannel.permissionOverwrites.cache
            .get(verifiedRole.id)
            ?.allow.has(PermissionFlagsBits.ViewChannel) &&
          !publicAllowedCategoryIds.has(parentChannel.id)
      );

      const alreadyHiddenFromEveryone = Boolean(
        everyoneOverwrite?.deny.has(PermissionFlagsBits.ViewChannel)
      );
      const alreadyAllowsVerified = Boolean(
        verifiedOverwrite?.allow.has(PermissionFlagsBits.ViewChannel)
      );

      if ((alreadyHiddenFromEveryone && !alreadyAllowsVerified) || parentIsPrivate) {
        skippedPrivateChannels.push(channel.name);
        continue;
      }

      const isVoiceLike =
        channel.type === ChannelType.GuildVoice ||
        channel.type === ChannelType.GuildStageVoice;

      // CRITICAL: Remove any existing ViewChannel/Connect allow-bypass on non-staff roles
      // (e.g., auto-assigned "Member" role from Sapphire) so unverified users can't bypass the gate!
      for (const ow of channel.permissionOverwrites.cache.values()) {
        if (
          ow.id === everyoneId ||
          ow.id === verifiedRole.id ||
          ow.id === unverifiedRole.id ||
          ow.id === botMember.id ||
          allStaffRoleIds.has(ow.id)
        ) {
          continue;
        }
        const role = guild.roles.cache.get(ow.id);
        if (role && !role.managed && ow.allow.has(PermissionFlagsBits.ViewChannel)) {
          await channel.permissionOverwrites.edit(
            ow.id,
            isVoiceLike
              ? { ViewChannel: null, Connect: null }
              : { ViewChannel: null },
            { reason: 'Preventing non-verified role bypass on locked channel' }
          );
        }
      }

      await channel.permissionOverwrites.edit(
        everyoneId,
        isVoiceLike
          ? { ViewChannel: false, Connect: false }
          : { ViewChannel: false },
        { reason: 'Locking server behind Voice Verification (@everyone hidden)' }
      );

      await channel.permissionOverwrites.edit(
        unverifiedRole.id,
        isVoiceLike
          ? { ViewChannel: false, Connect: false }
          : { ViewChannel: false },
        { reason: 'Locking server behind Voice Verification (Unverified hidden)' }
      );

      await channel.permissionOverwrites.edit(
        verifiedRole.id,
        isVoiceLike
          ? {
              ViewChannel: true,
              Connect: true,
              Speak: !/afk/i.test(channel.name),
              UseVAD: true,
              Stream: !/afk/i.test(channel.name),
            }
          : { ViewChannel: true },
        { reason: 'Unlocking channel for Verified members' }
      );

      for (const sRole of allStaffRoles) {
        await channel.permissionOverwrites.edit(
          sRole.id,
          isVoiceLike
            ? { ViewChannel: true, Connect: true }
            : { ViewChannel: true },
          { reason: 'Ensuring Staff access' }
        );
      }

      lockedChannels.push(channel.name);
    }
  }

  // Auto-detect main chat / general channel outside verification for welcome messages
  if (!detectedWelcomeChannelId) {
    const candidate = guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        !protectedChannelIds.has(c.id) &&
        (!c.parentId || !protectedCategoryIds.has(c.parentId)) &&
        /(main-chat|general|lounge|chat)/i.test(c.name) &&
        !/staff/i.test(c.name)
    );
    if (candidate) {
      detectedWelcomeChannelId = candidate.id;
    }
  }

  const boyRole = guild.roles.cache.find((r) => /boy/i.test(r.name));
  const girlRole = guild.roles.cache.find((r) => /girl/i.test(r.name));
  const memberRole = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === ROLE_NAMES.MEMBER.toLowerCase()
  );
  const valorantEventsRole = guild.roles.cache.find((r) =>
    /valorant\s*events/i.test(r.name)
  );

  const config: GuildVerificationConfig = {
    guildId: guild.id,
    roles: {
      staffId: staffRole.id,
      extraStaffIds: extraStaffRoles.map((r) => r.id),
      verifiedId: verifiedRole.id,
      unverifiedId: unverifiedRole.id,
      boyId: boyRole?.id,
      girlId: girlRole?.id,
      memberId: memberRole?.id,
      valorantEventsId: valorantEventsRole?.id,
    },
    categories: {
      verificationId: verificationCategory.id,
      staffVerifyId: staffCategory.id,
      girlsOnlyId: girlsOnlyCategory?.id,
      statsCategoryId: statsCategory?.id,
      chatCategoryId: chatCategory?.id,
    },
    channels: {
      howToVerifyId: howToVerifyChannel.id,
      verificationChatId: verificationChatChannel.id,
      waitingRoomId: waitingRoomChannel.id,
      verifyRoomIds: [verifyRoom1.id, verifyRoom2.id],
      verifyQueueId: verifyQueueChannel.id,
      verificationLogsId: verificationLogsChannel.id,
      automodLogsId: automodLogsChannel.id,
      lfpId: lfpChannel?.id,
      girlsChatId: girlsChatChannel?.id,
      statsMembersId,
      statsVerifiedId,
      statsVoiceId,
      welcomeChannelId: detectedWelcomeChannelId,
    },
    automod: {
      bannedKeywordsRuleId: automodResult.bannedKeywordsRuleId,
      mentionSpamRuleId: automodResult.mentionSpamRuleId,
      maxStrikesBeforeBan: prev?.automod?.maxStrikesBeforeBan ?? 3,
    },
    settings: prev?.settings ?? {
      pingStaffOnJoin: true,
      disconnectOnVerify: false,
      dmOnVerify: true,
      dmOnReject: true,
    },
    updatedAt: new Date().toISOString(),
  };

  saveGuildConfig(config);

  // Immediately sync live Server Stats counts
  await updateServerStats(guild, config, true);

  const hierarchyIssues = checkBotRoleHierarchy(guild, [
    verifiedRole,
    unverifiedRole,
  ]);

  return {
    config,
    createdRoles: roleReport.created,
    reusedRoles: roleReport.reused,
    cleanedRoles,
    linkedStaffRoles: extraStaffRoles.map((r) => r.name),
    createdChannels: channelReport.created,
    reusedChannels: channelReport.reused,
    lockedChannels,
    keptPublicChannels,
    skippedPrivateChannels,
    grandfatheredMembers,
    automodRulesConfigured:
      (automodResult.bannedKeywordsRuleId ? 1 : 0) +
      (automodResult.mentionSpamRuleId ? 1 : 0),
    hierarchyIssues,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Guild,
  GuildMember,
  Message,
  ModalBuilder,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  CUSTOM_IDS,
  EMBED_COLORS,
  VALORANT_AGENT_CLASSES,
  VALORANT_RANK_NAMES,
} from '../config/constants.js';
import type { GuildVerificationConfig } from '../config/store.js';

export interface LfpParty {
  id: string;
  hostId: string;
  mode: string;
  code: string;
  maxSize: number;
  rank: string;
  note: string;
  voiceChannelId?: string;
  channelId: string;
  messageId?: string;
  broadcastChannelId?: string;
  broadcastMessageId?: string;
  players: string[];
  closed: boolean;
  createdAt: number;
  lastBumpedAt?: number;
}

const PARTIES_PATH = path.resolve(process.cwd(), 'data', 'parties.json');
const PARTY_TTL_MS = 6 * 60 * 60 * 1000; // Auto-expire after 6 hours
const BUMP_COOLDOWN_MS = 5 * 60 * 1000;
const EVENTS_PING_COOLDOWN_MS = 3 * 60 * 1000;

function loadPersistedParties(): Map<string, LfpParty> {
  const map = new Map<string, LfpParty>();
  try {
    if (!fs.existsSync(PARTIES_PATH)) return map;
    const raw = JSON.parse(fs.readFileSync(PARTIES_PATH, 'utf8')) as LfpParty[];
    const now = Date.now();
    for (const p of raw) {
      if (!p.closed && now - p.createdAt < PARTY_TTL_MS) {
        map.set(p.id, p);
      }
    }
  } catch {
    // ignore corrupt/missing file
  }
  return map;
}

function persistParties(map: Map<string, LfpParty>): void {
  try {
    fs.mkdirSync(path.dirname(PARTIES_PATH), { recursive: true });
    const now = Date.now();
    const list = [...map.values()].filter(
      (p) => !p.closed && now - p.createdAt < PARTY_TTL_MS
    );
    fs.writeFileSync(PARTIES_PATH, JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // non-fatal
  }
}

const activeParties = loadPersistedParties();
let lastEventsPingAt = 0;

export function getActiveParty(partyId: string): LfpParty | undefined {
  return activeParties.get(partyId);
}

export function listOpenParties(): LfpParty[] {
  const now = Date.now();
  return [...activeParties.values()]
    .filter((p) => !p.closed && now - p.createdAt < PARTY_TTL_MS)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function getMemberGameBadges(guild: Guild, userId: string): string {
  const member = guild.members.cache.get(userId);
  if (!member) return '';
  const badges: string[] = [];

  for (const rankName of VALORANT_RANK_NAMES) {
    const found = member.roles.cache.find(
      (r) => r.name.toLowerCase() === rankName.toLowerCase()
    );
    if (found) {
      badges.push(found.name);
      break;
    }
  }

  for (const cls of VALORANT_AGENT_CLASSES) {
    const found = member.roles.cache.find(
      (r) => r.name.toLowerCase() === cls.toLowerCase()
    );
    if (found) {
      badges.push(found.name);
      break;
    }
  }

  return badges.length > 0 ? ` • \`${badges.join(' | ')}\`` : '';
}

function buildSlotBar(filled: number, max: number): string {
  const filledBlocks = '🟩'.repeat(Math.min(filled, max));
  const emptyBlocks = '⬜'.repeat(Math.max(0, max - filled));
  return `${filledBlocks}${emptyBlocks}  **${filled} / ${max}**`;
}

export function buildLfpCreateModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(CUSTOM_IDS.LFP_CREATE_MODAL)
    .setTitle('🎮 Create LFP Party');

  const modeInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_MODE_INPUT)
    .setLabel('Game / Mode')
    .setPlaceholder('e.g., Valorant Comp, 5 Stack, Unrated, Swiftplay')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(60);

  const codeInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_CODE_INPUT)
    .setLabel('Party Code / Lobby Code (optional)')
    .setPlaceholder('e.g., ABC123 or RiotID#TAG')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(40);

  const sizeInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_SIZE_INPUT)
    .setLabel('Total Party Size (2 to 5)')
    .setPlaceholder('5')
    .setValue('5')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(2);

  const rankInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_RANK_INPUT)
    .setLabel('Rank Range')
    .setPlaceholder('e.g., Gold - Diamond, Plat+, or Any Rank')
    .setValue('Any Rank')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(50);

  const noteInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_NOTE_INPUT)
    .setLabel('Server / Notes (optional)')
    .setPlaceholder('e.g., Paris / Frankfurt, mic required, chill vibes')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(200);

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(modeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(codeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(sizeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(rankInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(noteInput)
  );

  return modal;
}

export function buildLfpCodeModal(
  partyId: string,
  currentCode = ''
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`${CUSTOM_IDS.LFP_CODE_MODAL_PREFIX}${partyId}`)
    .setTitle('🔑 Set / Update Party Code');

  const codeInput = new TextInputBuilder()
    .setCustomId(CUSTOM_IDS.LFP_CODE_INPUT)
    .setLabel('Party Code / Lobby Code')
    .setPlaceholder('e.g., ABC123 or RiotID#TAG (leave blank to clear)')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(40);

  if (currentCode) {
    codeInput.setValue(currentCode);
  }

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(codeInput)
  );
  return modal;
}

export function buildLfpPanelComponents(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(CUSTOM_IDS.LFP_CREATE_BTN)
      .setLabel('Create LFP Party')
      .setEmoji('➕')
      .setStyle(ButtonStyle.Danger)
  );
}

export async function ensureLfpCreatorPanel(channel: TextChannel): Promise<void> {
  const botId = channel.client.user.id;
  const guildIcon = channel.guild.iconURL({ size: 256 });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.LFP)
    .setAuthor({
      name: `${channel.guild.name} • Squad Finder`,
      iconURL: guildIcon ?? undefined,
    })
    .setTitle('🎮 Looking For Party (LFP)')
    .setDescription(
      [
        'Build a **Valorant** or gaming squad in seconds — every new party is **automatically showcased** to the community so your slots fill fast!',
        '',
        '**How it works**',
        '1️⃣ Click **➕ Create LFP Party** below *(or run `/lfp`)*',
        '2️⃣ Enter your **Mode**, **Party Code**, **Size (2–5)**, and **Rank**',
        '3️⃣ Sit in a VC *(e.g. `〔🔊〕5 Stack #1`)* so it links automatically',
        '4️⃣ Teammates tap **✋ Join** — once full, everyone gets pinged with your code!',
        '',
        '> Need to refresh your lobby code or pull 1 more player? Use **🔑 Code** or **📢 Bump** right on your party card, or run `/lfp-list` to see all open parties.',
      ].join('\n')
    )
    .setFooter({ text: 'The Backstage • Live LFP System' });

  if (guildIcon) {
    embed.setThumbnail(guildIcon);
  }

  const recent = await channel.messages.fetch({ limit: 20 });
  const existing = recent.find(
    (m) =>
      m.author.id === botId &&
      m.components.some(
        (r) =>
          'components' in r &&
          r.components.some(
            (c) => 'customId' in c && c.customId === CUSTOM_IDS.LFP_CREATE_BTN
          )
      )
  );

  if (existing) {
    await existing.edit({ embeds: [embed], components: [buildLfpPanelComponents()] });
  } else {
    const sent = await channel.send({
      embeds: [embed],
      components: [buildLfpPanelComponents()],
    });
    await sent.pin().catch(() => null);
  }
}

function buildPartyEmbed(guild: Guild, party: LfpParty): EmbedBuilder {
  const isFull = party.players.length >= party.maxSize;
  const openSpots = Math.max(0, party.maxSize - party.players.length);
  const hostMember = guild.members.cache.get(party.hostId);
  const hostName = hostMember?.displayName ?? 'Host';
  const hostAvatar = hostMember?.user.displayAvatarURL({ size: 128 });

  const statusLine = party.closed
    ? '🔒 **Party Closed**'
    : isFull
      ? '✅ **SQUAD FULL — Ready to Queue!**'
      : `🟢 **Looking for +${openSpots}**`;

  const rosterLines = party.players.map((uid, idx) => {
    const icon = uid === party.hostId ? '👑' : `\`${idx + 1}\``;
    const badges = getMemberGameBadges(guild, uid);
    return `${icon} <@${uid}>${badges}`;
  });

  for (let i = party.players.length; i < party.maxSize; i++) {
    rosterLines.push(`\`${i + 1}\` *Open slot — click ✋ Join*`);
  }

  const descParts: string[] = [
    `${statusLine}  ·  ${buildSlotBar(party.players.length, party.maxSize)}`,
  ];

  if (!party.closed && party.code) {
    descParts.push('', '**🔑 Party Code** *(1-click copy)*', `\`\`\`text\n${party.code}\n\`\`\``);
  }

  const embed = new EmbedBuilder()
    .setColor(
      party.closed
        ? EMBED_COLORS.NEUTRAL
        : isFull
          ? EMBED_COLORS.SUCCESS
          : EMBED_COLORS.LFP
    )
    .setAuthor({
      name: `${hostName} • LFP Squad`,
      iconURL: hostAvatar,
    })
    .setTitle(`🎮 ${party.mode}`)
    .setDescription(descParts.join('\n'))
    .addFields(
      { name: '🏆 Rank', value: `\`${party.rank || 'Any Rank'}\``, inline: true },
      {
        name: '🔊 Voice Room',
        value: party.voiceChannelId
          ? `<#${party.voiceChannelId}>`
          : '*Not linked yet*',
        inline: true,
      },
      {
        name: '👥 Squad Roster',
        value: rosterLines.join('\n'),
        inline: false,
      }
    )
    .setFooter({ text: `Party #${party.id} • The Backstage LFP` })
    .setTimestamp(party.createdAt);

  if (hostAvatar) {
    embed.setThumbnail(hostAvatar);
  }

  if (party.note) {
    embed.addFields({ name: '📝 Notes', value: `> ${party.note}`, inline: false });
  }

  return embed;
}

function buildPartyButtons(party: LfpParty): ActionRowBuilder<ButtonBuilder> {
  const isFull = party.players.length >= party.maxSize;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_JOIN_PREFIX}${party.id}`)
      .setLabel(isFull ? 'Full' : 'Join')
      .setEmoji('✋')
      .setStyle(ButtonStyle.Success)
      .setDisabled(party.closed || isFull),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_LEAVE_PREFIX}${party.id}`)
      .setLabel('Leave')
      .setEmoji('🚪')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(party.closed),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_CODE_PREFIX}${party.id}`)
      .setLabel(party.code ? 'Code' : 'Add Code')
      .setEmoji('🔑')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(party.closed),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_BUMP_PREFIX}${party.id}`)
      .setLabel('Bump')
      .setEmoji('📢')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(party.closed || isFull),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_CLOSE_PREFIX}${party.id}`)
      .setLabel('Close')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(party.closed)
  );
}

function buildMainChatShowcaseEmbed(guild: Guild, party: LfpParty): EmbedBuilder {
  const isFull = party.players.length >= party.maxSize;
  const openSpots = Math.max(0, party.maxSize - party.players.length);
  const host = guild.members.cache.get(party.hostId);

  const lines = [
    party.closed
      ? '🔒 **Closed**'
      : isFull
        ? '✅ **SQUAD FULL!**'
        : `🟢 **Need +${openSpots}** · ${buildSlotBar(party.players.length, party.maxSize)}`,
    `🏆 **Rank:** \`${party.rank || 'Any Rank'}\`${
      party.voiceChannelId ? `  ·  🔊 <#${party.voiceChannelId}>` : ''
    }`,
  ];

  if (!party.closed && party.code) {
    lines.push(`🔑 **Party Code:** \`${party.code}\``);
  }
  if (party.note) {
    lines.push(`📝 ${party.note}`);
  }

  return new EmbedBuilder()
    .setColor(
      party.closed
        ? EMBED_COLORS.NEUTRAL
        : isFull
          ? EMBED_COLORS.SUCCESS
          : EMBED_COLORS.LFP
    )
    .setAuthor({
      name: `${host?.displayName ?? 'A member'} started an LFP Party!`,
      iconURL: host?.user.displayAvatarURL({ size: 64 }),
    })
    .setTitle(`🎮 ${party.mode}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: `Party #${party.id} • Join in #🎮・lfp` })
    .setTimestamp(party.createdAt);
}

function buildMainChatJumpRow(
  guildId: string,
  party: LfpParty
): ActionRowBuilder<ButtonBuilder> | null {
  if (!party.messageId) return null;
  const jumpUrl = `https://discord.com/channels/${guildId}/${party.channelId}/${party.messageId}`;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel(
        party.closed
          ? 'View Closed Party'
          : party.players.length >= party.maxSize
            ? 'Squad Full'
            : 'Join Party in #🎮・lfp'
      )
      .setEmoji('🎮')
      .setStyle(ButtonStyle.Link)
      .setURL(jumpUrl)
  );
}

async function syncMainChatBroadcast(
  guild: Guild,
  party: LfpParty
): Promise<void> {
  if (!party.broadcastChannelId || !party.broadcastMessageId) return;
  const ch =
    guild.channels.cache.get(party.broadcastChannelId) ??
    (await guild.channels.fetch(party.broadcastChannelId).catch(() => null));
  if (!ch || ch.type !== ChannelType.GuildText) return;

  const msg = await ch.messages
    .fetch(party.broadcastMessageId)
    .catch(() => null);
  if (!msg) return;

  const jumpRow = buildMainChatJumpRow(guild.id, party);
  await msg
    .edit({
      embeds: [buildMainChatShowcaseEmbed(guild, party)],
      components: jumpRow ? [jumpRow] : [],
    })
    .catch(() => null);
}

export async function createLfpParty(
  host: GuildMember,
  config: GuildVerificationConfig,
  params: {
    mode: string;
    code?: string;
    maxSize: number;
    rank?: string;
    note?: string;
    pingEvents?: boolean;
    fallbackChannel?: TextChannel;
  }
): Promise<{ ok: boolean; message: string; party?: LfpParty }> {
  const clampedSize = Math.min(5, Math.max(2, Math.floor(params.maxSize || 5)));

  let targetChannel: TextChannel | null = null;
  if (config.channels.lfpId) {
    const ch =
      host.guild.channels.cache.get(config.channels.lfpId) ??
      (await host.guild.channels.fetch(config.channels.lfpId).catch(() => null));
    if (ch && ch.type === ChannelType.GuildText) {
      targetChannel = ch;
    }
  }
  targetChannel ??= params.fallbackChannel ?? null;

  if (!targetChannel) {
    return { ok: false, message: 'Could not find the `#🎮・lfp` channel.' };
  }

  const partyId = `${Date.now().toString(36).slice(-5)}${Math.floor(
    Math.random() * 90 + 10
  )}`;

  const party: LfpParty = {
    id: partyId,
    hostId: host.id,
    mode: params.mode.trim() || 'Valorant 5 Stack',
    code: params.code?.trim() || '',
    maxSize: clampedSize,
    rank: params.rank?.trim() || 'Any Rank',
    note: params.note?.trim() || '',
    voiceChannelId: host.voice.channelId ?? undefined,
    channelId: targetChannel.id,
    players: [host.id],
    closed: false,
    createdAt: Date.now(),
  };

  // Automatically alert @🎮 Valorant Events (with cooldown) so gamers see new LFP parties immediately
  let content: string | undefined;
  let allowedRoles: string[] = [];
  const shouldPing = params.pingEvents ?? true;
  if (
    shouldPing &&
    config.roles.valorantEventsId &&
    Date.now() - lastEventsPingAt >= EVENTS_PING_COOLDOWN_MS
  ) {
    content = `🎮 <@&${config.roles.valorantEventsId}> — <@${host.id}> needs **+${
      clampedSize - 1
    }** for **${party.mode}**!`;
    allowedRoles = [config.roles.valorantEventsId];
    lastEventsPingAt = Date.now();
  }

  const sent = await targetChannel.send({
    content,
    embeds: [buildPartyEmbed(host.guild, party)],
    components: [buildPartyButtons(party)],
    allowedMentions: { roles: allowedRoles, users: [host.id] },
  });

  party.messageId = sent.id;

  // Broadcast sleek live showcase card to #💬・main-chat so ALL verified members see the party!
  if (
    config.channels.welcomeChannelId &&
    config.channels.welcomeChannelId !== targetChannel.id
  ) {
    const mainChat =
      host.guild.channels.cache.get(config.channels.welcomeChannelId) ??
      (await host.guild.channels
        .fetch(config.channels.welcomeChannelId)
        .catch(() => null));
    if (mainChat && mainChat.type === ChannelType.GuildText) {
      const jumpRow = buildMainChatJumpRow(host.guild.id, party);
      const broadcastMsg = await mainChat
        .send({
          embeds: [buildMainChatShowcaseEmbed(host.guild, party)],
          components: jumpRow ? [jumpRow] : [],
        })
        .catch(() => null);
      if (broadcastMsg) {
        party.broadcastChannelId = mainChat.id;
        party.broadcastMessageId = broadcastMsg.id;
      }
    }
  }

  activeParties.set(partyId, party);
  persistParties(activeParties);

  return {
    ok: true,
    message: `🎮 Your LFP party (**${party.mode}**, 1/${party.maxSize}${
      party.code ? ` • Code: \`${party.code}\`` : ''
    }) is live in <#${targetChannel.id}> and showcased to the server!`,
    party,
  };
}

export async function updateLfpPartyCode(
  partyId: string,
  newCode: string,
  actor: GuildMember,
  message: Message | undefined,
  isStaff: boolean
): Promise<{ ok: boolean; reply: string }> {
  const party = activeParties.get(partyId);
  if (!party || party.closed) {
    return { ok: false, reply: 'This LFP party is closed or no longer active.' };
  }

  if (actor.id !== party.hostId && !isStaff) {
    return {
      ok: false,
      reply: 'Only the party host (or Staff) can update the party code.',
    };
  }

  party.code = newCode.trim();
  persistParties(activeParties);

  if (message) {
    await message
      .edit({
        embeds: [buildPartyEmbed(actor.guild, party)],
        components: [buildPartyButtons(party)],
      })
      .catch(() => null);
  }
  await syncMainChatBroadcast(actor.guild, party);

  return {
    ok: true,
    reply: party.code
      ? `🔑 Party code updated to \`${party.code}\`!`
      : '🔑 Party code cleared.',
  };
}

export async function bumpLfpParty(
  partyId: string,
  actor: GuildMember,
  config: GuildVerificationConfig,
  isStaff: boolean
): Promise<{ ok: boolean; reply: string }> {
  const party = activeParties.get(partyId);
  if (!party || party.closed) {
    return { ok: false, reply: 'This LFP party is closed or expired.' };
  }
  if (party.players.length >= party.maxSize) {
    return { ok: false, reply: 'Your squad is already full!' };
  }
  if (actor.id !== party.hostId && !isStaff) {
    return { ok: false, reply: 'Only the party host (or Staff) can bump this party.' };
  }

  const now = Date.now();
  const elapsed = now - (party.lastBumpedAt ?? party.createdAt);
  if (elapsed < BUMP_COOLDOWN_MS) {
    const secs = Math.ceil((BUMP_COOLDOWN_MS - elapsed) / 1000);
    return {
      ok: false,
      reply: `⏳ Please wait **${secs}s** before bumping this party again.`,
    };
  }

  party.lastBumpedAt = now;
  persistParties(activeParties);

  // Repost fresh showcase card in #💬・main-chat so everyone online sees the open slots
  if (config.channels.welcomeChannelId) {
    const mainChat =
      actor.guild.channels.cache.get(config.channels.welcomeChannelId) ??
      (await actor.guild.channels
        .fetch(config.channels.welcomeChannelId)
        .catch(() => null));
    if (mainChat && mainChat.type === ChannelType.GuildText) {
      const jumpRow = buildMainChatJumpRow(actor.guild.id, party);
      const pingText =
        config.roles.valorantEventsId &&
        now - lastEventsPingAt >= EVENTS_PING_COOLDOWN_MS
          ? `📢 <@&${config.roles.valorantEventsId}> — **+${
              party.maxSize - party.players.length
            }** still needed for **${party.mode}**!`
          : `📢 **+${party.maxSize - party.players.length}** still needed for **${party.mode}**!`;

      if (
        config.roles.valorantEventsId &&
        now - lastEventsPingAt >= EVENTS_PING_COOLDOWN_MS
      ) {
        lastEventsPingAt = now;
      }

      const newBroadcast = await mainChat
        .send({
          content: pingText,
          embeds: [buildMainChatShowcaseEmbed(actor.guild, party)],
          components: jumpRow ? [jumpRow] : [],
          allowedMentions: {
            roles: config.roles.valorantEventsId
              ? [config.roles.valorantEventsId]
              : [],
          },
        })
        .catch(() => null);

      if (newBroadcast) {
        party.broadcastChannelId = mainChat.id;
        party.broadcastMessageId = newBroadcast.id;
        persistParties(activeParties);
      }
    }
  }

  return {
    ok: true,
    reply: '📢 Bumped your LFP party to main chat so everyone online sees it!',
  };
}

export async function handleLfpPartyAction(
  action: 'join' | 'leave' | 'close',
  partyId: string,
  actor: GuildMember,
  message: Message,
  isStaff: boolean
): Promise<{ ok: boolean; reply: string }> {
  const party = activeParties.get(partyId);
  if (!party) {
    await message.edit({ components: [] }).catch(() => null);
    return {
      ok: false,
      reply:
        'This LFP party has expired or closed. Create a fresh party using **➕ Create LFP Party**!',
    };
  }

  if (party.closed) {
    return { ok: false, reply: 'This LFP party is already closed.' };
  }

  if (action === 'join') {
    if (party.players.includes(actor.id)) {
      return {
        ok: false,
        reply: party.code
          ? `You are already in this party!\n🔑 **Party Code:** \`${party.code}\``
          : 'You are already in this party!',
      };
    }
    if (party.players.length >= party.maxSize) {
      return { ok: false, reply: 'This party is already full!' };
    }

    party.players.push(actor.id);
    persistParties(activeParties);

    await message.edit({
      embeds: [buildPartyEmbed(actor.guild, party)],
      components: [buildPartyButtons(party)],
    });
    await syncMainChatBroadcast(actor.guild, party);

    if (party.players.length >= party.maxSize) {
      const mentions = party.players.map((id) => `<@${id}>`).join(' ');
      if (message.channel.isSendable()) {
        await message.channel
          .send({
            content: `✅ **LFP Squad FULL (${party.maxSize}/${party.maxSize})** for **${party.mode}**!\n${mentions}${
              party.code ? `\n🔑 **Party Code:** \`${party.code}\`` : ''
            }${party.voiceChannelId ? `\n🔊 **Voice:** <#${party.voiceChannelId}>` : ''}`,
            allowedMentions: { users: party.players },
          })
          .catch(() => null);
      }
      return {
        ok: true,
        reply: `🎉 You filled the final spot! Everyone has been pinged.${
          party.code ? `\n🔑 **Party Code:** \`${party.code}\`` : ''
        }`,
      };
    }

    return {
      ok: true,
      reply: `✅ Joined **${party.mode}** (${party.players.length}/${party.maxSize})!${
        party.code ? `\n🔑 **Party Code:** \`${party.code}\`` : ''
      }${party.voiceChannelId ? `\n🔊 **Voice:** <#${party.voiceChannelId}>` : ''}`,
    };
  }

  if (action === 'leave') {
    if (!party.players.includes(actor.id)) {
      return { ok: false, reply: 'You are not in this party.' };
    }

    party.players = party.players.filter((id) => id !== actor.id);

    if (party.players.length === 0) {
      party.closed = true;
      activeParties.delete(party.id);
    } else if (party.hostId === actor.id) {
      party.hostId = party.players[0];
    }
    persistParties(activeParties);

    await message.edit({
      embeds: [buildPartyEmbed(actor.guild, party)],
      components: [buildPartyButtons(party)],
    });
    await syncMainChatBroadcast(actor.guild, party);

    return { ok: true, reply: '🚪 You left the LFP party.' };
  }

  // Close party
  if (actor.id !== party.hostId && !isStaff) {
    return {
      ok: false,
      reply: 'Only the party host (or Staff) can close this party.',
    };
  }

  party.closed = true;
  activeParties.delete(party.id);
  persistParties(activeParties);

  await message.edit({
    embeds: [buildPartyEmbed(actor.guild, party)],
    components: [buildPartyButtons(party)],
  });
  await syncMainChatBroadcast(actor.guild, party);

  return { ok: true, reply: '🔒 LFP party closed.' };
}

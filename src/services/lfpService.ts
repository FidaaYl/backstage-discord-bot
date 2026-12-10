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
  players: string[];
  closed: boolean;
  createdAt: number;
}

const PARTIES_PATH = path.resolve(process.cwd(), 'data', 'parties.json');
const PARTY_TTL_MS = 6 * 60 * 60 * 1000; // Auto-expire LFP parties after 6 hours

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
    // non-fatal on read-only fs
  }
}

const activeParties = loadPersistedParties();
let lastEventsPingAt = 0;
const EVENTS_PING_COOLDOWN_MS = 5 * 60 * 1000;

export function getActiveParty(partyId: string): LfpParty | undefined {
  return activeParties.get(partyId);
}

function getMemberRankLabel(guild: Guild, userId: string): string {
  const member = guild.members.cache.get(userId);
  if (!member) return '';
  for (const rankName of VALORANT_RANK_NAMES) {
    const found = member.roles.cache.find(
      (r) => r.name.toLowerCase() === rankName.toLowerCase()
    );
    if (found) return ` • **${found.name}**`;
  }
  return '';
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
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.LFP)
    .setTitle('🎮 The Backstage — Looking For Party (LFP)')
    .setDescription(
      [
        'Need teammates for **Valorant** or any squad game? Create a live party card below!',
        '',
        '• Click **➕ Create LFP Party** (or run `/lfp`) and drop your **Party Code / Lobby Code** so teammates can join right away.',
        '• If you are already in a Voice Channel (e.g. `〔🔊〕5 stack`), your VC is linked automatically.',
        '• Host can click **🔑 Update Code** anytime if the lobby code changes.',
        '• Players click **✋ Join Party** — once the squad hits full capacity, everyone gets pinged with the party code!',
      ].join('\n')
    )
    .setFooter({ text: 'The Backstage • LFP Squad Finder' });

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
  const statusBadge = party.closed
    ? '🔒 Closed'
    : isFull
      ? '✅ FULL — Ready to Queue!'
      : `🟢 Open (${party.maxSize - party.players.length} spot${
          party.maxSize - party.players.length === 1 ? '' : 's'
        } left)`;

  const rosterLines = party.players.map((uid, idx) => {
    const crown = uid === party.hostId ? '👑 ' : `${idx + 1}. `;
    const rankTag = getMemberRankLabel(guild, uid);
    return `${crown}<@${uid}>${rankTag}`;
  });

  for (let i = party.players.length; i < party.maxSize; i++) {
    rosterLines.push(`${i + 1}. *Open slot...*`);
  }

  const embed = new EmbedBuilder()
    .setColor(
      party.closed
        ? EMBED_COLORS.NEUTRAL
        : isFull
          ? EMBED_COLORS.SUCCESS
          : EMBED_COLORS.LFP
    )
    .setTitle(`🎮 LFP — ${party.mode}`)
    .addFields(
      { name: 'Status', value: statusBadge, inline: true },
      { name: 'Rank', value: party.rank || 'Any Rank', inline: true },
      {
        name: 'Slots',
        value: `**${party.players.length} / ${party.maxSize}**`,
        inline: true,
      }
    )
    .setFooter({ text: `Party ID: ${party.id} • The Backstage LFP` })
    .setTimestamp(party.createdAt);

  if (!party.closed && party.code) {
    embed.addFields({
      name: '🔑 Party Code',
      value: `\`${party.code}\``,
      inline: true,
    });
  }

  if (party.voiceChannelId) {
    embed.addFields({
      name: '🔊 Voice Channel',
      value: `<#${party.voiceChannelId}>`,
      inline: true,
    });
  }

  embed.addFields({
    name: 'Squad Roster',
    value: rosterLines.join('\n'),
    inline: false,
  });

  if (party.note) {
    embed.addFields({ name: 'Notes', value: party.note, inline: false });
  }

  return embed;
}

function buildPartyButtons(party: LfpParty): ActionRowBuilder<ButtonBuilder> {
  const isFull = party.players.length >= party.maxSize;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_JOIN_PREFIX}${party.id}`)
      .setLabel(isFull ? 'Party Full' : 'Join Party')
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
      .setLabel(party.code ? 'Update Code' : 'Add Code')
      .setEmoji('🔑')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(party.closed),
    new ButtonBuilder()
      .setCustomId(`${CUSTOM_IDS.LFP_CLOSE_PREFIX}${party.id}`)
      .setLabel('Close')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(party.closed)
  );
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
    players: [host.id],
    closed: false,
    createdAt: Date.now(),
  };

  activeParties.set(partyId, party);
  persistParties(activeParties);

  let content: string | undefined;
  let allowedRoles: string[] = [];
  if (
    params.pingEvents &&
    config.roles.valorantEventsId &&
    Date.now() - lastEventsPingAt >= EVENTS_PING_COOLDOWN_MS
  ) {
    content = `<@&${config.roles.valorantEventsId}> — <@${host.id}> is looking for players!`;
    allowedRoles = [config.roles.valorantEventsId];
    lastEventsPingAt = Date.now();
  }

  await targetChannel.send({
    content,
    embeds: [buildPartyEmbed(host.guild, party)],
    components: [buildPartyButtons(party)],
    allowedMentions: { roles: allowedRoles, users: [host.id] },
  });

  return {
    ok: true,
    message: `🎮 Your LFP party (**${party.mode}**, 1/${party.maxSize}${
      party.code ? ` • Code: \`${party.code}\`` : ''
    }) is live in <#${targetChannel.id}>!`,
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

  return {
    ok: true,
    reply: party.code
      ? `🔑 Party code updated to \`${party.code}\`!`
      : '🔑 Party code cleared.',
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
          ? `You are already in this party! 🔑 Party Code: \`${party.code}\``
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

    if (party.players.length >= party.maxSize) {
      const mentions = party.players.map((id) => `<@${id}>`).join(' ');
      if (message.channel.isSendable()) {
        await message.channel
          .send({
            content: `✅ **LFP Party FULL (${party.maxSize}/${party.maxSize})** for **${party.mode}**! ${mentions}${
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

  return { ok: true, reply: '🔒 LFP party closed.' };
}

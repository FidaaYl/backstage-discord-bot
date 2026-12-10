import fs from 'node:fs';
import path from 'node:path';
import { ChannelType, Guild } from 'discord.js';
import { CATEGORY_NAMES, CHANNEL_NAMES, ROLE_NAMES } from './constants.js';

export interface GuildVerificationConfig {
  guildId: string;
  roles: {
    staffId: string;
    extraStaffIds?: string[];
    verifiedId: string;
    unverifiedId: string;
    boyId?: string;
    girlId?: string;
    memberId?: string;
    valorantEventsId?: string;
  };
  categories: {
    verificationId: string;
    staffVerifyId: string;
    girlsOnlyId?: string;
    statsCategoryId?: string;
    chatCategoryId?: string;
  };
  channels: {
    howToVerifyId: string;
    verificationChatId: string;
    waitingRoomId: string;
    verifyRoomIds: string[];
    verifyQueueId: string;
    verificationLogsId: string;
    automodLogsId?: string;
    lfpId?: string;
    girlsChatId?: string;
    statsMembersId?: string;
    statsVerifiedId?: string;
    statsVoiceId?: string;
    welcomeChannelId?: string;
  };
  automod?: {
    bannedKeywordsRuleId?: string;
    mentionSpamRuleId?: string;
    maxStrikesBeforeBan: number;
  };
  settings: {
    pingStaffOnJoin: boolean;
    disconnectOnVerify: boolean;
    dmOnVerify: boolean;
    dmOnReject: boolean;
  };
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const STRIKES_PATH = path.join(DATA_DIR, 'strikes.json');

export function loadGuildConfig(): GuildVerificationConfig | null {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      return null;
    }
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    return JSON.parse(raw) as GuildVerificationConfig;
  } catch (err) {
    console.error('[config] Failed to parse data/config.json:', err);
    return null;
  }
}

export function saveGuildConfig(config: GuildVerificationConfig): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const updated: GuildVerificationConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(updated, null, 2), 'utf8');
}

export function getConfigPath(): string {
  return CONFIG_PATH;
}

export interface StrikeRecord {
  count: number;
  lastOffenseAt: string;
  history: { keyword: string; at: string }[];
}

export type StrikesMap = Record<string, StrikeRecord>;

export function loadStrikes(): StrikesMap {
  try {
    if (!fs.existsSync(STRIKES_PATH)) return {};
    return JSON.parse(fs.readFileSync(STRIKES_PATH, 'utf8')) as StrikesMap;
  } catch {
    return {};
  }
}

export function saveStrikes(strikes: StrikesMap): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STRIKES_PATH, JSON.stringify(strikes, null, 2), 'utf8');
}

/**
 * Reconstructs GuildVerificationConfig directly from Discord roles & channels.
 * Enables stateless 24/7 cloud hosting without needing persistent local disk.
 */
export async function discoverGuildConfigFromDiscord(
  guild: Guild
): Promise<GuildVerificationConfig | null> {
  await guild.roles.fetch();
  await guild.channels.fetch();

  const staffRole = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === ROLE_NAMES.STAFF.toLowerCase()
  );
  const verifiedRole = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === ROLE_NAMES.VERIFIED.toLowerCase()
  );
  const unverifiedRole = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === ROLE_NAMES.UNVERIFIED.toLowerCase()
  );
  const boyRole = guild.roles.cache.find((r) => /boy/i.test(r.name));
  const girlRole = guild.roles.cache.find((r) => /girl/i.test(r.name));
  const memberRole = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === ROLE_NAMES.MEMBER.toLowerCase()
  );
  const valorantEventsRole = guild.roles.cache.find((r) =>
    /valorant\s*events/i.test(r.name)
  );

  const verificationCat = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      c.name.toLowerCase() === CATEGORY_NAMES.VERIFICATION.toLowerCase()
  );
  const staffCat = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      c.name.toLowerCase() === CATEGORY_NAMES.STAFF_VERIFY.toLowerCase()
  );
  const girlsCat = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      /girls\s*only/i.test(c.name)
  );
  const statsCat = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory && /server\s*stats/i.test(c.name)
  );
  const chatCat = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildCategory && /\bchat\b/i.test(c.name)
  );

  const findText = (name: string) =>
    guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        c.name.toLowerCase() === name.toLowerCase()
    );
  const findVoice = (name: string) =>
    guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildVoice &&
        c.name.toLowerCase() === name.toLowerCase()
    );

  const howToVerify = findText(CHANNEL_NAMES.HOW_TO_VERIFY);
  const verifyChat = findText(CHANNEL_NAMES.VERIFICATION_CHAT);
  const waitingRoom = findVoice(CHANNEL_NAMES.WAITING_ROOM);
  const verifyRoom1 = findVoice(CHANNEL_NAMES.VERIFY_ROOM_1);
  const verifyRoom2 = findVoice(CHANNEL_NAMES.VERIFY_ROOM_2);
  const verifyQueue = findText(CHANNEL_NAMES.VERIFY_QUEUE);
  const verifyLogs = findText(CHANNEL_NAMES.VERIFICATION_LOGS);
  const automodLogs = findText(CHANNEL_NAMES.AUTOMOD_LOGS);
  const lfpChannel = findText(CHANNEL_NAMES.LFP);
  const girlsChat = findText(CHANNEL_NAMES.GIRLS_CHAT);

  if (
    !staffRole ||
    !verifiedRole ||
    !unverifiedRole ||
    !verificationCat ||
    !staffCat ||
    !howToVerify ||
    !verifyChat ||
    !waitingRoom ||
    !verifyRoom1 ||
    !verifyQueue ||
    !verifyLogs
  ) {
    return null;
  }

  const staffPattern =
    /\b(owner|co-owner|admin|moderator|mod|staff|developer|devloper|verifier)\b/i;
  const extraStaffIds = [...guild.roles.cache.values()]
    .filter(
      (r) =>
        !r.managed &&
        r.id !== guild.roles.everyone.id &&
        r.id !== staffRole.id &&
        r.id !== verifiedRole.id &&
        r.id !== unverifiedRole.id &&
        staffPattern.test(r.name)
    )
    .map((r) => r.id);

  const welcomeChannel = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildText &&
      c.parentId !== verificationCat.id &&
      c.parentId !== staffCat.id &&
      /(main-chat|general|lounge)/i.test(c.name) &&
      !/staff/i.test(c.name)
  );

  // Discover stats voice channels inside SERVER STATS
  let statsMembersId: string | undefined;
  let statsVerifiedId: string | undefined;
  let statsVoiceId: string | undefined;
  if (statsCat) {
    for (const ch of guild.channels.cache.values()) {
      if (ch.parentId !== statsCat.id || ch.type !== ChannelType.GuildVoice) {
        continue;
      }
      if (/members:/i.test(ch.name)) statsMembersId = ch.id;
      else if (/verified:/i.test(ch.name)) statsVerifiedId = ch.id;
      else if (/in\s*voice:/i.test(ch.name)) statsVoiceId = ch.id;
    }
  }

  // Discover AutoMod rules if present
  const rules = await guild.autoModerationRules.fetch().catch(() => null);
  const bannedKeywordsRule = rules?.find((r) => /banned\s*keywords/i.test(r.name));
  const mentionSpamRule = rules?.find((r) => /mention\s*spam/i.test(r.name));

  const discovered: GuildVerificationConfig = {
    guildId: guild.id,
    roles: {
      staffId: staffRole.id,
      extraStaffIds,
      verifiedId: verifiedRole.id,
      unverifiedId: unverifiedRole.id,
      boyId: boyRole?.id,
      girlId: girlRole?.id,
      memberId: memberRole?.id,
      valorantEventsId: valorantEventsRole?.id,
    },
    categories: {
      verificationId: verificationCat.id,
      staffVerifyId: staffCat.id,
      girlsOnlyId: girlsCat?.id,
      statsCategoryId: statsCat?.id,
      chatCategoryId: chatCat?.id,
    },
    channels: {
      howToVerifyId: howToVerify.id,
      verificationChatId: verifyChat.id,
      waitingRoomId: waitingRoom.id,
      verifyRoomIds: [verifyRoom1.id, ...(verifyRoom2 ? [verifyRoom2.id] : [])],
      verifyQueueId: verifyQueue.id,
      verificationLogsId: verifyLogs.id,
      automodLogsId: automodLogs?.id,
      lfpId: lfpChannel?.id,
      girlsChatId: girlsChat?.id,
      statsMembersId,
      statsVerifiedId,
      statsVoiceId,
      welcomeChannelId: welcomeChannel?.id,
    },
    automod: {
      bannedKeywordsRuleId: bannedKeywordsRule?.id,
      mentionSpamRuleId: mentionSpamRule?.id,
      maxStrikesBeforeBan: 3,
    },
    settings: {
      pingStaffOnJoin: true,
      disconnectOnVerify: false,
      dmOnVerify: true,
      dmOnReject: true,
    },
    updatedAt: new Date().toISOString(),
  };

  saveGuildConfig(discovered);
  return discovered;
}

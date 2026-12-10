import {
  AutoModerationActionExecution,
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  ChannelType,
  EmbedBuilder,
  Guild,
  TextChannel,
} from 'discord.js';
import { AUTOMOD_RULE_NAMES, EMBED_COLORS } from '../config/constants.js';
import {
  GuildVerificationConfig,
  loadStrikes,
  saveStrikes,
} from '../config/store.js';

// Starter severe-keyword filter (Staff can customize live via /banword add|remove|list)
export const DEFAULT_BANNED_KEYWORDS: string[] = [
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'kys',
  'kill yourself',
  'discord.gg/*',
  '*free nitro*',
  '*steam-gift*',
];

export async function ensureAutoModRules(
  guild: Guild,
  automodLogsChannelId: string,
  exemptRoleIds: string[]
): Promise<{
  bannedKeywordsRuleId?: string;
  mentionSpamRuleId?: string;
}> {
  const existingRules = await guild.autoModerationRules.fetch();
  const safeExemptRoles = exemptRoleIds.slice(0, 20);

  // 1. Native 24/7 Banned Keywords Rule (Block + Alert + 5-min Timeout)
  let keywordRule = existingRules.find(
    (r) =>
      r.name === AUTOMOD_RULE_NAMES.BANNED_KEYWORDS ||
      r.triggerType === AutoModerationRuleTriggerType.Keyword
  );

  const keywordActions = [
    {
      type: AutoModerationActionType.BlockMessage,
      metadata: {
        customMessage:
          '🚫 Your message was blocked by The Backstage Keyword Filter. Repeated violations result in an automatic ban.',
      },
    },
    {
      type: AutoModerationActionType.SendAlertMessage,
      metadata: {
        channel: automodLogsChannelId,
      },
    },
    {
      type: AutoModerationActionType.Timeout,
      metadata: {
        durationSeconds: 300, // 5 minutes timeout natively by Discord 24/7
      },
    },
  ];

  if (keywordRule) {
    keywordRule = await keywordRule.edit({
      name: AUTOMOD_RULE_NAMES.BANNED_KEYWORDS,
      enabled: true,
      exemptRoles: safeExemptRoles,
      actions: keywordActions,
      reason: 'Syncing The Backstage 24/7 Keyword Ban AutoMod rule',
    });
  } else {
    keywordRule = await guild.autoModerationRules.create({
      name: AUTOMOD_RULE_NAMES.BANNED_KEYWORDS,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: {
        keywordFilter: DEFAULT_BANNED_KEYWORDS,
      },
      actions: keywordActions,
      exemptRoles: safeExemptRoles,
      enabled: true,
      reason: 'Creating The Backstage 24/7 Keyword Ban AutoMod rule',
    });
  }

  // 2. Native 24/7 Mention Spam Rule
  let mentionRule = existingRules.find(
    (r) =>
      r.name === AUTOMOD_RULE_NAMES.MENTION_SPAM ||
      r.triggerType === AutoModerationRuleTriggerType.MentionSpam
  );

  if (!mentionRule) {
    mentionRule = await guild.autoModerationRules
      .create({
        name: AUTOMOD_RULE_NAMES.MENTION_SPAM,
        eventType: AutoModerationRuleEventType.MessageSend,
        triggerType: AutoModerationRuleTriggerType.MentionSpam,
        triggerMetadata: {
          mentionTotalLimit: 5,
        },
        actions: [
          {
            type: AutoModerationActionType.BlockMessage,
            metadata: {
              customMessage: '🛡️ Mass-mention spam is not allowed in The Backstage.',
            },
          },
          {
            type: AutoModerationActionType.SendAlertMessage,
            metadata: {
              channel: automodLogsChannelId,
            },
          },
        ],
        exemptRoles: safeExemptRoles,
        enabled: true,
        reason: 'Creating The Backstage Mention Spam AutoMod rule',
      })
      .catch(() => undefined);
  }

  return {
    bannedKeywordsRuleId: keywordRule.id,
    mentionSpamRuleId: mentionRule?.id,
  };
}

export async function getBannedKeywordsRule(
  guild: Guild,
  config: GuildVerificationConfig
) {
  const rules = await guild.autoModerationRules.fetch();
  if (config.automod?.bannedKeywordsRuleId) {
    const byId = rules.get(config.automod.bannedKeywordsRuleId);
    if (byId) return byId;
  }
  return (
    rules.find((r) => r.name === AUTOMOD_RULE_NAMES.BANNED_KEYWORDS) ??
    rules.find((r) => r.triggerType === AutoModerationRuleTriggerType.Keyword) ??
    null
  );
}

export async function addBannedKeyword(
  guild: Guild,
  config: GuildVerificationConfig,
  keyword: string
): Promise<{ ok: boolean; message: string; keywords: string[] }> {
  const clean = keyword.trim().toLowerCase();
  if (!clean || clean.length > 60) {
    return {
      ok: false,
      message: 'Keyword must be between 1 and 60 characters.',
      keywords: [],
    };
  }

  const rule = await getBannedKeywordsRule(guild, config);
  if (!rule) {
    return {
      ok: false,
      message: 'AutoMod Keyword Ban rule not found. Run `/setup-server` first.',
      keywords: [],
    };
  }

  const current = [...(rule.triggerMetadata.keywordFilter ?? [])];
  if (current.some((w) => w.toLowerCase() === clean)) {
    return {
      ok: false,
      message: `\`${clean}\` is already in the banned keywords list.`,
      keywords: current,
    };
  }

  const updated = [...current, clean];
  await rule.edit({
    triggerMetadata: {
      ...rule.triggerMetadata,
      keywordFilter: updated,
    },
    reason: `Added banned keyword "${clean}" via /banword`,
  });

  return {
    ok: true,
    message: `🚫 Added \`${clean}\` to **24/7 Discord AutoMod** (${updated.length} total banned keywords).`,
    keywords: updated,
  };
}

export async function removeBannedKeyword(
  guild: Guild,
  config: GuildVerificationConfig,
  keyword: string
): Promise<{ ok: boolean; message: string; keywords: string[] }> {
  const clean = keyword.trim().toLowerCase();
  const rule = await getBannedKeywordsRule(guild, config);
  if (!rule) {
    return {
      ok: false,
      message: 'AutoMod Keyword Ban rule not found.',
      keywords: [],
    };
  }

  const current = [...(rule.triggerMetadata.keywordFilter ?? [])];
  const updated = current.filter((w) => w.toLowerCase() !== clean);
  if (updated.length === current.length) {
    return {
      ok: false,
      message: `\`${clean}\` was not found in the banned keywords list.`,
      keywords: current,
    };
  }

  await rule.edit({
    triggerMetadata: {
      ...rule.triggerMetadata,
      keywordFilter: updated,
    },
    reason: `Removed banned keyword "${clean}" via /banword`,
  });

  return {
    ok: true,
    message: `✅ Removed \`${clean}\` from banned keywords (${updated.length} remaining).`,
    keywords: updated,
  };
}

/**
 * Handles 3-strike Auto-BAN escalation when a user triggers the Banned Keywords AutoMod rule.
 * Note: Discord fires this event once per action (Block, Alert, Timeout) — we deduplicate by action type!
 */
export async function handleAutoModExecution(
  execution: AutoModerationActionExecution,
  config: GuildVerificationConfig
): Promise<void> {
  // Only count once per violation (on the BlockMessage action)
  if (execution.action.type !== AutoModerationActionType.BlockMessage) {
    return;
  }

  const targetRuleId = config.automod?.bannedKeywordsRuleId;
  if (targetRuleId && execution.ruleId !== targetRuleId) {
    return;
  }

  const guild = execution.guild;
  const userId = execution.userId;
  const matched = execution.matchedKeyword ?? 'banned keyword';
  const maxStrikes = config.automod?.maxStrikesBeforeBan ?? 3;

  const strikes = loadStrikes();
  const rec = strikes[userId] ?? { count: 0, lastOffenseAt: '', history: [] };
  rec.count += 1;
  rec.lastOffenseAt = new Date().toISOString();
  rec.history.push({ keyword: matched, at: rec.lastOffenseAt });
  strikes[userId] = rec;
  saveStrikes(strikes);

  const member = await guild.members.fetch(userId).catch(() => null);
  const logChannelId =
    config.channels.automodLogsId ?? config.channels.verificationLogsId;
  const logCh =
    guild.channels.cache.get(logChannelId) ??
    (await guild.channels.fetch(logChannelId).catch(() => null));

  let outcome = `Strike **${rec.count}/${maxStrikes}** (Blocked + 5m Timeout)`;

  if (rec.count >= maxStrikes && member) {
    if (member.bannable) {
      await member
        .send({
          content: `🔨 You have been **automatically banned** from **${guild.name}** after reaching **${maxStrikes}/${maxStrikes}** banned-keyword violations.`,
        })
        .catch(() => null);
      await member.ban({
        reason: `AutoMod Keyword Ban: reached ${rec.count}/${maxStrikes} strikes (last matched: "${matched}")`,
      });
      outcome = `🔨 **AUTO-BANNED** (reached ${rec.count}/${maxStrikes} strikes)`;
    } else {
      outcome = `⚠️ Reached ${rec.count}/${maxStrikes} strikes, but bot could not ban (role hierarchy).`;
    }
  } else if (member && rec.count === maxStrikes - 1) {
    await member
      .send({
        content: `⚠️ **Final Warning (${rec.count}/${maxStrikes})** in **${guild.name}**: Your message matched a banned keyword (\`${matched}\`). One more violation will result in an **automatic ban**.`,
      })
      .catch(() => null);
  }

  if (logCh && logCh.type === ChannelType.GuildText) {
    const embed = new EmbedBuilder()
      .setColor(rec.count >= maxStrikes ? EMBED_COLORS.DANGER : EMBED_COLORS.WARNING)
      .setTitle(
        rec.count >= maxStrikes
          ? '🔨 AutoMod 3-Strike Auto-Ban'
          : '🚨 AutoMod Keyword Violation'
      )
      .addFields(
        { name: 'Member', value: `<@${userId}> (${userId})`, inline: true },
        { name: 'Matched Keyword', value: `\`${matched}\``, inline: true },
        { name: 'Result', value: outcome, inline: false }
      )
      .setTimestamp();

    await (logCh as TextChannel).send({ embeds: [embed] }).catch(() => null);
  }
}

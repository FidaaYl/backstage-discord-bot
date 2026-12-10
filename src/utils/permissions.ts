import {
  Guild,
  GuildMember,
  PermissionFlagsBits,
  Role,
} from 'discord.js';
import type { GuildVerificationConfig } from '../config/store.js';

export function isStaffMember(
  member: GuildMember | null | undefined,
  config: GuildVerificationConfig | null
): boolean {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (config?.roles.staffId && member.roles.cache.has(config.roles.staffId)) {
    return true;
  }
  if (
    config?.roles.extraStaffIds?.some((id) => member.roles.cache.has(id))
  ) {
    return true;
  }
  return false;
}

export function isVerifiedMember(
  member: GuildMember | null | undefined,
  config: GuildVerificationConfig | null
): boolean {
  if (!member || !config) return false;
  if (member.user.bot) return true;
  if (isStaffMember(member, config)) return true;
  return member.roles.cache.has(config.roles.verifiedId);
}

export interface HierarchyIssue {
  roleName: string;
  roleId: string;
  reason: string;
}

/**
 * Checks whether the bot's highest role sits above the target roles so it can assign/remove them.
 */
export function checkBotRoleHierarchy(
  guild: Guild,
  rolesToManage: Role[]
): HierarchyIssue[] {
  const me = guild.members.me;
  if (!me) {
    return [
      {
        roleName: 'Bot',
        roleId: 'unknown',
        reason: 'Could not resolve the bot member inside the guild.',
      },
    ];
  }

  const botHighest = me.roles.highest;
  const issues: HierarchyIssue[] = [];

  for (const role of rolesToManage) {
    if (role.position >= botHighest.position) {
      issues.push({
        roleName: role.name,
        roleId: role.id,
        reason: `Bot role "${botHighest.name}" (pos ${botHighest.position}) must be dragged ABOVE "${role.name}" (pos ${role.position}) in Server Settings -> Roles.`,
      });
    }
  }

  return issues;
}

export function getAccountAgeDays(createdTimestamp: number): number {
  const ms = Date.now() - createdTimestamp;
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

export function formatDiscordTimestamp(
  ms: number,
  style: 'R' | 'F' | 'f' | 't' | 'd' = 'R'
): string {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

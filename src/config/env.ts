import dotenv from 'dotenv';

dotenv.config();

export interface BotEnv {
  token: string;
  clientId: string;
  guildId: string;
  createStarterRooms: boolean;
  lockExistingChannels: boolean;
  minAccountAgeDays: number;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || value.startsWith('your_')) {
    throw new Error(
      `Missing or placeholder environment variable "${name}". Copy .env.example to .env and fill in your real Discord credentials.`
    );
  }
  return value;
}

export function loadEnv(): BotEnv {
  const minAgeRaw = Number(process.env.MIN_ACCOUNT_AGE_DAYS ?? '7');
  return {
    token: requireEnv('DISCORD_TOKEN'),
    clientId: requireEnv('DISCORD_CLIENT_ID'),
    guildId: requireEnv('DISCORD_GUILD_ID'),
    createStarterRooms: process.env.CREATE_STARTER_ROOMS?.toLowerCase() === 'true',
    lockExistingChannels: process.env.LOCK_EXISTING_CHANNELS?.toLowerCase() !== 'false',
    minAccountAgeDays: Number.isFinite(minAgeRaw) && minAgeRaw >= 0 ? minAgeRaw : 7,
  };
}

export const ROLE_NAMES = {
  STAFF: '🎙️│Verifier',
  VERIFIED: '✅│Verified',
  UNVERIFIED: '⏳│Unverified',
  BOY: '☁️・Boy',
  GIRL: '🌸・Girl',
  MEMBER: 'Member',
  VALORANT_EVENTS: '🎮 Valorant Events',
} as const;

export const ROLE_COLORS = {
  STAFF: 0xe67e22,      // Warm amber for verifiers
  VERIFIED: 0x2ecc71,   // Emerald green for verified members
  UNVERIFIED: 0x95a5a6, // Muted slate for pending members
} as const;

export const CATEGORY_NAMES = {
  VERIFICATION: '┗⎯⎯|🎙️|VERIFICATION|🎙️|⎯⎯┑',
  STAFF_VERIFY: '┗⎯⎯|🛡️|VERIFY STAFF|🛡️|⎯⎯┑',
  GIRLS_ONLY: '┗⎯⎯|🌸|GIRLS ONLY|🌸|⎯⎯┑',
  VOICE_CLEAN: '┗⎯⎯⎯|🔊|VOICE|🔊|⎯⎯⎯┑',
  BACKSTAGE_MAIN: '┗⎯⎯|🎭|THE BACKSTAGE|🎭|⎯⎯┑',
} as const;

export const CHANNEL_NAMES = {
  HOW_TO_VERIFY: '🎙️・how-to-verify',
  VERIFICATION_CHAT: '💬・verify-chat',
  WAITING_ROOM: '〔🔊〕Waiting Room',
  VERIFY_ROOM_1: '〔🎙️〕Verify Room #1',
  VERIFY_ROOM_2: '〔🎙️〕Verify Room #2',
  VERIFY_QUEUE: '📋・verify-queue',
  VERIFICATION_LOGS: '📜・verify-logs',
  AUTOMOD_LOGS: '🚨・automod-logs',
  LFP: '🎮・lfp',
  MEDIA_CLIPS: '🖼️・media-clips',
  BOT_COMMANDS: '🤖・bot-commands',
  MUSIC: '🎵・music',
  GIRLS_CHAT: '🌸・girls-chat',
  GIRLS_MEDIA: '🖼️・girls-media',
  GIRLS_LOUNGE: '〔🌸〕Girls Lounge',
  GIRLS_5STACK: '〔🌸〕Girls 5-Stack',
  VOICE_PUBLIC_1: '〔🔊〕Public #1',
  VOICE_DUO_TRIO: '〔🔊〕Duo / Trio',
  // Optional starter rooms
  ANNOUNCEMENTS: '📌・announcements',
  GENERAL: '💬・main-chat',
  MEDIA: '🖼️・media',
  BACKSTAGE_LOUNGE: '〔🔊〕Backstage Lounge',
  STAGE_CHILL: '〔🔊〕Chill & Music',
} as const;

export const AUTOMOD_RULE_NAMES = {
  BANNED_KEYWORDS: '🚫 Backstage Banned Keywords',
  MENTION_SPAM: '🛡️ Backstage Mention Spam Protection',
} as const;

export const VALORANT_RANK_NAMES = [
  'Radiant',
  'Immortal',
  'Ascendent',
  'Ascendant',
  'Diamond',
  'Platinum',
  'Gold',
  'Silver',
  'Bronze',
  'Iron',
] as const;

export const VALORANT_AGENT_CLASSES = [
  'Duelist',
  'Controller',
  'Sentinel',
  'Initiator',
] as const;

export const EMBED_COLORS = {
  PRIMARY: 0x5865f2,
  SUCCESS: 0x2ecc71,
  WARNING: 0xf1c40f,
  DANGER: 0xe74c3c,
  NEUTRAL: 0x2b2d31,
  LFP: 0xff4655,     // Valorant crimson accent
  GIRLS: 0xf47fff,   // Soft sakura pink accent
  WELCOME: 0x2ecc71, // Emerald welcome accent
} as const;

export const CUSTOM_IDS = {
  // Voice Verification
  PING_STAFF: 'verify:ping-staff',
  QUEUE_PULL_PREFIX: 'verify:pull:',
  QUEUE_APPROVE_PREFIX: 'verify:approve:',
  QUEUE_APPROVE_BOY_PREFIX: 'verify:approve-boy:',
  QUEUE_APPROVE_GIRL_PREFIX: 'verify:approve-girl:',
  QUEUE_REJECT_PREFIX: 'verify:reject:',
  REJECT_MODAL_PREFIX: 'verify:reject-modal:',
  REJECT_REASON_INPUT: 'reason',
  REJECT_ACTION_INPUT: 'action',
  // LFP System
  LFP_CREATE_BTN: 'lfp:create',
  LFP_CREATE_MODAL: 'lfp:create-modal',
  LFP_JOIN_PREFIX: 'lfp:join:',
  LFP_LEAVE_PREFIX: 'lfp:leave:',
  LFP_CODE_PREFIX: 'lfp:code:',
  LFP_CODE_MODAL_PREFIX: 'lfp:code-modal:',
  LFP_BUMP_PREFIX: 'lfp:bump:',
  LFP_CLOSE_PREFIX: 'lfp:close:',
  LFP_MODE_INPUT: 'mode',
  LFP_CODE_INPUT: 'code',
  LFP_SIZE_INPUT: 'size',
  LFP_RANK_INPUT: 'rank',
  LFP_NOTE_INPUT: 'note',
} as const;

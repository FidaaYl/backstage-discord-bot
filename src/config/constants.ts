export const ROLE_NAMES = {
  STAFF: '🎙️│Verifier',
  VERIFIED: '✅│Verified',
  UNVERIFIED: '⏳│Unverified',
} as const;

export const ROLE_COLORS = {
  STAFF: 0xe67e22,      // Warm amber for verifiers
  VERIFIED: 0x2ecc71,   // Emerald green for verified members
  UNVERIFIED: 0x95a5a6, // Muted slate for pending members
} as const;

export const CATEGORY_NAMES = {
  VERIFICATION: '┗⎯⎯|🎙️|VERIFICATION|🎙️|⎯⎯┑',
  STAFF_VERIFY: '┗⎯⎯|🛡️|VERIFY STAFF|🛡️|⎯⎯┑',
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
  // Optional starter rooms
  ANNOUNCEMENTS: '📌・announcements',
  GENERAL: '💬・main-chat',
  MEDIA: '🖼️・media',
  BACKSTAGE_LOUNGE: '〔🔊〕Backstage Lounge',
  STAGE_CHILL: '〔🔊〕Chill & Music',
} as const;

export const EMBED_COLORS = {
  PRIMARY: 0x5865f2,
  SUCCESS: 0x2ecc71,
  WARNING: 0xf1c40f,
  DANGER: 0xe74c3c,
  NEUTRAL: 0x2b2d31,
} as const;

export const CUSTOM_IDS = {
  PING_STAFF: 'verify:ping-staff',
  QUEUE_PULL_PREFIX: 'verify:pull:',
  QUEUE_APPROVE_PREFIX: 'verify:approve:',
  QUEUE_REJECT_PREFIX: 'verify:reject:',
  REJECT_MODAL_PREFIX: 'verify:reject-modal:',
  REJECT_REASON_INPUT: 'reason',
  REJECT_ACTION_INPUT: 'action',
} as const;

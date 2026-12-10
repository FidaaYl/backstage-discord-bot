# The Backstage — Voice Verification Bot & Server Configurator

Automated Discord server configurator and live **Voice Verification** bot built for **The Backstage**.

## What It Builds Automatically

Running `npm run setup` (or `/setup-server` inside Discord) configures:

1. **Roles**:
   - `Staff` — Verifier role with permissions to pull members, verify, reject, and read staff queue/logs.
   - `Verified` — Unlocks all main Backstage rooms & channels and hides the verification category.
   - `Unverified` — Auto-assigned to every new member upon joining.

2. **`🔒 VERIFICATION` Category** *(Visible to newcomers & Staff; hidden once Verified)*:
   - `#how-to-verify` — Read-only instructions panel with a **🔔 Notify Staff** button (2-minute cooldown).
   - `#verification-chat` — Slowmode lobby chat for unverified members.
   - `🔊 Waiting Room` — Voice lobby where newcomers wait (speak muted for newcomers).
   - `🎙️ Verify Room 1` & `🎙️ Verify Room 2` — Private voice rooms (`Connect` blocked for newcomers; Staff pulls them in, where they can speak).

3. **`🛡️ STAFF VERIFY` Category** *(Visible ONLY to Staff & Admins)*:
   - `#verify-queue` — Live interactive queue cards whenever an unverified user enters `🔊 Waiting Room`, with one-click buttons:
     - **🎧 Pull to Verify Room** (moves user into your active Verify Room or first empty room)
     - **✅ Verify & Unlock** (grants `Verified`, removes `Unverified`, hides verification zone, welcomes user, logs audit entry)
     - **❌ Reject** (opens modal for reason + optional kick, logs audit entry)
   - `#verification-logs` — Read-only permanent audit log of all verifications, rejections, and unverifications.

4. **Server Lockdown**:
   - Automatically locks existing public categories/channels behind `Verified` while skipping existing private/admin channels so nothing private is accidentally exposed.

---

## Quick Setup (2 Minutes)

### 1. Create the Bot in Discord Developer Portal
1. Open [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application** (e.g. `Backstage Guard`).
2. Copy the **Application ID** (`DISCORD_CLIENT_ID`).
3. Go to **Bot** in the left sidebar:
   - Click **Reset Token** and copy your **Bot Token** (`DISCORD_TOKEN`).
   - Scroll to **Privileged Gateway Intents** and enable **SERVER MEMBERS INTENT**, then click **Save Changes**.
4. Go to **OAuth2 → URL Generator**:
   - Scopes: check `bot` and `applications.commands`.
   - Bot Permissions: check `Administrator` (needed for automated channel/role creation & locking).
   - Open the generated URL and invite the bot to **The Backstage**.

### 2. Copy Your Server ID
1. In Discord: **User Settings → Advanced → Developer Mode** (ON).
2. Right-click **The Backstage** server icon → **Copy Server ID** (`DISCORD_GUILD_ID`).

### 3. Configure `.env` and Run
```powershell
Copy-Item .env.example .env
# Edit .env with DISCORD_TOKEN, DISCORD_CLIENT_ID, and DISCORD_GUILD_ID

npm run check    # Verifies token, intents, and permissions
npm run setup    # Creates roles, channels, locks main rooms, deploys slash commands
npm start        # Runs the live voice verification bot
```

> **Important Discord Rule:** In **Server Settings → Roles**, make sure the bot's own role sits **above** `Verified` and `Unverified` so it can assign/remove them. `npm run setup` and `npm run check` automatically verify this for you.

---

## Staff Commands
- `/verify member:@user [note]` — Voice-verify a member and unlock the server
- `/pull member:@user` — Move a waiting user into your current Verify Room (or first free room)
- `/reject member:@user reason:... [kick:true|false]` — Reject verification with reason
- `/unverify member:@user [reason]` — Revoke `Verified` and return member to verification gate
- `/verify-status` — Live queue count, verified/unverified counts, and config health check
- `/setup-server [lock_existing] [create_starter_rooms]` — Re-sync server channels/permissions (Admin only)

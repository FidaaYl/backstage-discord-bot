import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDiscordTimestamp,
  getAccountAgeDays,
} from '../utils/permissions.js';
import { checkNotifyCooldown } from '../services/verificationService.js';

test('getAccountAgeDays computes non-negative days accurately', () => {
  const tenDaysAgo = Date.now() - 10 * 24 * 60 * 60 * 1000 - 5000;
  assert.equal(getAccountAgeDays(tenDaysAgo), 10);
  assert.equal(getAccountAgeDays(Date.now() + 60_000), 0);
});

test('formatDiscordTimestamp formats Discord unix tag', () => {
  assert.equal(formatDiscordTimestamp(1_700_000_000_000, 'R'), '<t:1700000000:R>');
});

test('checkNotifyCooldown allows first call and throttles immediate repeat', () => {
  const userId = 'test-user-123';
  assert.equal(checkNotifyCooldown(userId), 0);
  const remaining = checkNotifyCooldown(userId);
  assert.ok(remaining > 0 && remaining <= 120);
});

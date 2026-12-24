import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BYTES_PER_GB,
  checkProfileAccess,
  computeProfileStatus,
  MS_PER_DAY,
  ProfileStore,
  validateCreateInput,
} from "./profileStore";
import { BandwidthLimiter, BYTES_PER_MBPS, ThroughputTracker } from "./trafficControl";
import { uuidToBuffer } from "./vlessProtocol";

const DEFAULT_UUID = "c8f3b72a-9e4d-4a16-b58f-7d2e6c941a3b";

function makeTempStorePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vless-profiles-"));
  return path.join(dir, "profiles.json");
}

test("ProfileStore seeds default profile and persists across reloads", () => {
  const filePath = makeTempStorePath();
  const store1 = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  const initial = store1.list();
  assert.equal(initial.length, 1);
  assert.equal(initial[0].uuid, DEFAULT_UUID);

  const created = store1.create({
    name: "Client 10 Go",
    maxSpeedMbps: 2,
    dataLimitGb: 10,
    expiresAt: new Date(Date.now() + 7 * MS_PER_DAY).toISOString(),
  });
  assert.equal(created.maxSpeedMbps, 2);
  assert.equal(created.dataLimitBytes, 10 * BYTES_PER_GB);

  // Reload from disk
  const store2 = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  assert.equal(store2.list().length, 2);
  const matched = store2.findByUuidBytes(uuidToBuffer(created.uuid));
  assert.ok(matched);
  assert.equal(matched?.id, created.id);
});

test("ProfileStore enforces disabled, expired, and quota exceeded states", () => {
  const filePath = makeTempStorePath();
  const store = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  const now = Date.parse("2026-12-24T12:00:00.000Z");

  const profile = store.create({
    name: "Test Limits",
    maxSpeedMbps: 5,
    dataLimitGb: 1,
    expiresAt: "2026-12-25T12:00:00.000Z",
  });

  assert.equal(checkProfileAccess(profile, now).allowed, true);
  assert.equal(computeProfileStatus(profile, 1, now), "in_use");
  assert.equal(computeProfileStatus(profile, 0, now), "active");

  // Disable
  const disabled = store.update(profile.id, { enabled: false })!;
  assert.deepEqual(checkProfileAccess(disabled, now), { allowed: false, reason: "DISABLED" });
  assert.equal(computeProfileStatus(disabled, 0, now), "disabled");

  // Re-enable and expire
  const reenabled = store.update(profile.id, { enabled: true })!;
  const afterExpiry = Date.parse("2026-12-26T12:00:00.000Z");
  assert.deepEqual(checkProfileAccess(reenabled, afterExpiry), { allowed: false, reason: "EXPIRED" });
  assert.equal(computeProfileStatus(reenabled, 0, afterExpiry), "expired");

  // Extend expired profile starts from now
  const extended = store.extend(profile.id, 30, afterExpiry)!;
  assert.equal(Date.parse(extended.expiresAt!), afterExpiry + 30 * MS_PER_DAY);

  // Extending a future expiration adds onto the existing expiration date
  const extendedAgain = store.extend(profile.id, 10, afterExpiry)!;
  assert.equal(Date.parse(extendedAgain.expiresAt!), afterExpiry + 40 * MS_PER_DAY);

  // Quota exceeded
  store.recordTraffic(profile.id, BYTES_PER_GB, afterExpiry);
  const full = store.getById(profile.id)!;
  assert.deepEqual(checkProfileAccess(full, afterExpiry), {
    allowed: false,
    reason: "QUOTA_EXCEEDED",
  });
  assert.equal(computeProfileStatus(full, 0, afterExpiry), "quota_exceeded");

  // Delete
  assert.equal(store.delete(profile.id), true);
  assert.equal(store.getById(profile.id), undefined);
});

test("validateCreateInput rejects empty names and out-of-range limits", () => {
  assert.equal(validateCreateInput({ name: "   ", maxSpeedMbps: null, dataLimitGb: null, expiresAt: null }).ok, false);
  assert.equal(validateCreateInput({ name: "Ok", maxSpeedMbps: -2, dataLimitGb: null, expiresAt: null }).ok, false);
  assert.equal(validateCreateInput({ name: "Ok", maxSpeedMbps: 2, dataLimitGb: 0, expiresAt: null }).ok, false);
  const valid = validateCreateInput({ name: "Mobile", maxSpeedMbps: 2, dataLimitGb: 10, expiresAt: null });
  assert.equal(valid.ok, true);
});

test("BandwidthLimiter throttles traffic above maxSpeedMbps and passes unlimited", () => {
  const unlimited = new BandwidthLimiter(null, 1000);
  assert.equal(unlimited.consume(1_000_000, 1000), 0);

  // 2 Mb/s = 250,000 bytes/s
  const limiter = new BandwidthLimiter(2, 1000);
  // First 250,000 bytes fit in initial burst -> 0ms delay
  assert.equal(limiter.consume(2 * BYTES_PER_MBPS, 1000), 0);
  // Immediately sending another 125,000 bytes requires 500ms wait
  assert.equal(limiter.consume(BYTES_PER_MBPS, 1000), 500);
  // After updating limit to unlimited, delay drops to 0
  limiter.updateLimit(null, 1000);
  assert.equal(limiter.consume(500_000, 1000), 0);
});

test("ThroughputTracker calculates rolling bytes per second", () => {
  const tracker = new ThroughputTracker(2000);
  tracker.record(100_000, 1000);
  tracker.record(100_000, 1500);
  assert.equal(tracker.getBytesPerSecond(2000), 100_000);
  // After window expires
  assert.equal(tracker.getBytesPerSecond(5000), 0);
});

test("computeProfileStatus keeps profile in_use during the 15s grace window after short bursts", () => {
  const filePath = makeTempStorePath();
  const store = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  const profile = store.getPrimary()!;
  const t0 = Date.parse("2026-12-24T19:00:00.000Z");

  assert.equal(computeProfileStatus(profile, 0, t0), "active");
  store.markActive(profile.id, t0);
  const activeProfile = store.getById(profile.id)!;

  // 5 seconds later with 0 open sockets -> still in_use
  assert.equal(computeProfileStatus(activeProfile, 0, t0 + 5_000), "in_use");
  // 20 seconds later with 0 open sockets -> returns to idle active
  assert.equal(computeProfileStatus(activeProfile, 0, t0 + 20_000), "active");
});

test("ProfileStore tracks devices per profile, suspends per profile, and persists global blacklist", () => {
  const filePath = makeTempStorePath();
  const store1 = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  const primary = store1.getPrimary()!;
  const second = store1.create({
    name: "Second",
    maxSpeedMbps: null,
    dataLimitGb: null,
    expiresAt: null,
  });

  const t0 = Date.parse("2026-12-24T19:00:00.000Z");
  store1.markActive(primary.id, t0, "102.244.10.5", "v2rayNG/1.8");
  store1.recordTraffic(primary.id, 4096, t0 + 500, "102.244.10.5");

  const p1 = store1.getById(primary.id)!;
  assert.equal(p1.devices.length, 1);
  assert.equal(p1.devices[0].ip, "102.244.10.5");
  assert.equal(p1.devices[0].bytesUsed, 4096);
  assert.equal(store1.checkDeviceAccess(primary.id, "102.244.10.5").allowed, true);

  // Suspend on primary only
  store1.setDeviceSuspended(primary.id, "102.244.10.5", true);
  assert.deepEqual(store1.checkDeviceAccess(primary.id, "102.244.10.5"), {
    allowed: false,
    reason: "DEVICE_SUSPENDED",
  });
  // Still allowed on second profile until blacklisted globally
  assert.equal(store1.checkDeviceAccess(second.id, "102.244.10.5").allowed, true);

  // Blacklist globally -> blocked on all profiles
  store1.addToBlacklist({ ip: "102.244.10.5", profileId: primary.id, reason: "Abus" });
  assert.equal(store1.isBlacklisted("102.244.10.5"), true);
  assert.deepEqual(store1.checkDeviceAccess(second.id, "102.244.10.5"), {
    allowed: false,
    reason: "BLACKLISTED",
  });

  // Reload from disk and verify persistence
  const store2 = new ProfileStore({ filePath, defaultUuid: DEFAULT_UUID });
  assert.equal(store2.isBlacklisted("102.244.10.5"), true);
  assert.equal(store2.listBlacklist().length, 1);
  assert.equal(store2.getById(primary.id)!.devices[0].suspended, true);

  // Unblacklist
  assert.equal(store2.removeFromBlacklist("102.244.10.5"), true);
  assert.equal(store2.isBlacklisted("102.244.10.5"), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildProgressiveRecordingsDayFetchChunks,
  buildRecordingLoadingSlots,
  buildRecordingsDayFetchChunks,
  resolveOffsetRecordingsDayBounds,
  resolveRecordingsDayBounds,
  settleRecordingLoadingSlot,
} from "../../src/features/recordings/utils/day.js";

test("buildProgressiveRecordingsDayFetchChunks uses one newest slice and one day remainder", () => {
  assert.deepEqual(
    buildProgressiveRecordingsDayFetchChunks({
      bounds: { start: 0, end: 86_400 },
      before: 73_800,
    }),
    [
      { start: 72_000, end: 73_800 },
      { start: 0, end: 72_000 },
    ],
  );
});

test("buildRecordingsDayFetchChunks returns newest hourly slices first", () => {
  assert.deepEqual(
    buildRecordingsDayFetchChunks({
      bounds: { start: 0, end: 14_400 },
      before: 12_600,
    }),
    [
      { start: 10_800, end: 12_600 },
      { start: 7_200, end: 10_800 },
      { start: 3_600, end: 7_200 },
      { start: 0, end: 3_600 },
    ],
  );
});

test("recording loading slots create 24 rows per physical camera", () => {
  const slots = buildRecordingLoadingSlots({
    bounds: { start: 0, end: 86_400 },
    before: 86_400,
    contexts: [
      { entity: "camera.main", member: "A" },
      { entity: "camera.package", member: "B" },
    ],
  });

  assert.equal(slots.length, 48);
  assert.deepEqual(slots.slice(0, 2), [
    {
      start_time: 82_800,
      end_time: 86_400,
      _fvc_camera_entity: "camera.main",
      _fvc_group_member: "A",
      _fvc_loading: true,
    },
    {
      start_time: 82_800,
      end_time: 86_400,
      _fvc_camera_entity: "camera.package",
      _fvc_group_member: "B",
      _fvc_loading: true,
    },
  ]);
});

test("settleRecordingLoadingSlot removes only the resolved camera hour", () => {
  const slots = buildRecordingLoadingSlots({
    bounds: { start: 0, end: 7_200 },
    before: 7_200,
    contexts: [
      { entity: "camera.main", member: "A" },
      { entity: "camera.package", member: "B" },
    ],
  });

  const remaining = settleRecordingLoadingSlot(slots, {
    chunk: { start: 3_600, end: 7_200 },
    entity: "camera.main",
  });
  assert.equal(remaining.length, 3);
  assert.equal(
    remaining.some(
      (slot) =>
        slot.start_time === 3_600 &&
        slot._fvc_camera_entity === "camera.main",
    ),
    false,
  );
  assert.equal(
    remaining.some(
      (slot) =>
        slot.start_time === 3_600 &&
        slot._fvc_camera_entity === "camera.package",
    ),
    true,
  );
});

test("settleRecordingLoadingSlot clears every resolved hour in an aggregate range", () => {
  const slots = buildRecordingLoadingSlots({
    bounds: { start: 0, end: 10_800 },
    before: 10_800,
    contexts: [
      { entity: "camera.main", member: "A" },
      { entity: "camera.package", member: "B" },
    ],
  });

  const remaining = settleRecordingLoadingSlot(slots, {
    chunk: { start: 0, end: 7_200 },
    entity: "camera.main",
  });
  assert.deepEqual(
    remaining.map((slot) => [slot._fvc_camera_entity, slot.start_time]),
    [
      ["camera.main", 7_200],
      ["camera.package", 7_200],
      ["camera.package", 3_600],
      ["camera.package", 0],
    ],
  );
});

test("buildRecordingsDayFetchChunks can request a smaller newest slice first", () => {
  assert.deepEqual(
    buildRecordingsDayFetchChunks({
      bounds: { start: 0, end: 86_400 },
      before: 73_800,
      chunkSeconds: 21_600,
      newestChunkSeconds: 3_600,
    }),
    [
      { start: 70_200, end: 73_800 },
      { start: 48_600, end: 70_200 },
      { start: 27_000, end: 48_600 },
      { start: 5_400, end: 27_000 },
      { start: 0, end: 5_400 },
    ],
  );
});

test("buildRecordingsDayFetchChunks clamps requests to the selected day", () => {
  assert.deepEqual(
    buildRecordingsDayFetchChunks({
      bounds: { start: 100, end: 500 },
      before: 900,
      chunkSeconds: 180,
    }),
    [
      { start: 460, end: 500 },
      { start: 280, end: 460 },
      { start: 100, end: 280 },
    ],
  );
});

function makeEpochStub() {
  return (year, month, day, hour, minute, second) =>
    Number(
      `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}${String(second).padStart(2, "0")}`,
    );
}

test("resolveRecordingsDayBounds uses explicit timestamp parts for start and end of day", () => {
  const calls = [];
  const bounds = resolveRecordingsDayBounds({
    tsSec: 12345,
    getTzParts: (target) => {
      calls.push(target);
      return { year: 2026, month: 8, day: 1 };
    },
    toEpochSeconds: makeEpochStub(),
  });

  assert.deepEqual(calls, [12345]);
  assert.deepEqual(bounds, {
    start: 20260801000000,
    end: 20260801235959,
  });
});

test("resolveRecordingsDayBounds falls back to window end when timestamp is absent", () => {
  const calls = [];
  const bounds = resolveRecordingsDayBounds({
    fallbackSec: 67890,
    getTzParts: (target) => {
      calls.push(target);
      return { year: 2026, month: 7, day: 31 };
    },
    toEpochSeconds: makeEpochStub(),
    nowSec: 99999,
  });

  assert.deepEqual(calls, [67890]);
  assert.deepEqual(bounds, {
    start: 20260731000000,
    end: 20260731235959,
  });
});

test("resolveOffsetRecordingsDayBounds shifts from the fallback day using UTC noon anchoring", () => {
  const calls = [];
  const bounds = resolveOffsetRecordingsDayBounds({
    offsetDays: 1,
    fallbackSec: 5000,
    getTzParts: (target) => {
      calls.push(target);
      return { year: 2026, month: 1, day: 31 };
    },
    toEpochSeconds: makeEpochStub(),
  });

  assert.deepEqual(calls, [5000]);
  assert.deepEqual(bounds, {
    start: 20260201000000,
    end: 20260201235959,
  });
});

test("resolveOffsetRecordingsDayBounds falls back to now when no window end is available", () => {
  const calls = [];
  const bounds = resolveOffsetRecordingsDayBounds({
    offsetDays: -1,
    getTzParts: (target) => {
      calls.push(target);
      return { year: 2026, month: 3, day: 1 };
    },
    toEpochSeconds: makeEpochStub(),
    nowSec: 24680,
  });

  assert.deepEqual(calls, [24680]);
  assert.deepEqual(bounds, {
    start: 20260228000000,
    end: 20260228235959,
  });
});

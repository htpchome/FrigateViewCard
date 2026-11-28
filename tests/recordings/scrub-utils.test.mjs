import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildRecordingScrubDecorations,
  formatRecordingScrubTime,
  isRecordingSeekTargetInRange,
  isRecordingSeekVerified,
  resolveClosestRecordingAlertStart,
  resolveRecordingSeekExecutionPlan,
  resolveRecordingScrubTarget,
  resolveRecordingSeekOutcome,
  resolveRecordingSeekTimeout,
} from "../../src/features/recordings/utils/scrub.js";

test("formatRecordingScrubTime formats minute and hour ranges", () => {
  assert.equal(formatRecordingScrubTime(5), "0:05");
  assert.equal(formatRecordingScrubTime(125), "2:05");
  assert.equal(formatRecordingScrubTime(3723), "1:02:03");
});

test("buildRecordingScrubDecorations creates labels and tick markup", () => {
  const decorations = buildRecordingScrubDecorations({
    start: 100,
    end: 1900,
    alerts: [],
  });

  assert.equal(decorations.span, 1800);
  assert.equal(decorations.labelStart, "0:00");
  assert.equal(decorations.labelEnd, "30:00");
  assert.equal(decorations.labelNow, "0:00 / 30:00");
  assert.match(
    decorations.tickMarkup,
    /recording-scrub-tick" style="left:33\.33333333333333%"><span class="recording-scrub-tick-label">10:00<\/span>/,
  );
  assert.match(
    decorations.tickMarkup,
    /recording-scrub-tick" style="left:66\.66666666666666%"><span class="recording-scrub-tick-label">20:00<\/span>/,
  );
  assert.equal(decorations.markerMarkup, "");
});

test("buildRecordingScrubDecorations creates alert and detection marker markup", () => {
  const decorations = buildRecordingScrubDecorations({
    start: 100,
    end: 300,
    alerts: [
      { start: 120, end: 130, severity: "alert" },
      { start: 160, end: 161, severity: "detection" },
    ],
  });

  assert.match(
    decorations.markerMarkup,
    /recording-scrub-alert" data-recording-alert-index="0" style="left:10%;width:5%"/,
  );
  assert.match(
    decorations.markerMarkup,
    /recording-scrub-detection" data-recording-alert-index="1" style="left:30%;width:0\.75%"/,
  );
});

test("buildRecordingScrubDecorations paints unavailable recording ranges", () => {
  const decorations = buildRecordingScrubDecorations({
    start: 100,
    end: 200,
    availableRanges: [
      { start: 100, end: 140 },
      { start: 160, end: 200 },
    ],
    unavailableLabel: "No footage",
  });

  assert.deepEqual(decorations.unavailableRanges, [
    { start: 140, end: 160 },
  ]);
  assert.match(
    decorations.unavailableMarkup,
    /recording-scrub-unavailable" style="left:40%;width:20%" title="No footage"/,
  );
});

test("buildRecordingScrubDecorations labels adjacent recording extensions", () => {
  const decorations = buildRecordingScrubDecorations({
    start: 700,
    end: 4900,
    recordingStart: 1000,
    recordingEnd: 4600,
  });

  assert.equal(decorations.span, 4200);
  assert.equal(decorations.labelStart, "-5:00");
  assert.equal(decorations.labelEnd, "+5:00");
  assert.equal(decorations.labelNow, "0:00 / 1:00:00");
  assert.match(decorations.tickMarkup, />0:00<\/span>/);
  assert.match(decorations.tickMarkup, />10:00<\/span>/);
  assert.match(decorations.tickMarkup, />1:00:00<\/span>/);
});

test("resolveClosestRecordingAlertStart snaps to the start of short alerts", () => {
  assert.equal(
    resolveClosestRecordingAlertStart(110, [{ start: 100, end: 115 }], 5),
    100,
  );
});

test("resolveClosestRecordingAlertStart avoids snapping inside long alerts", () => {
  assert.equal(
    resolveClosestRecordingAlertStart(110, [{ start: 100, end: 130 }], 5),
    null,
  );
});

test("resolveClosestRecordingAlertStart snaps to the nearest alert within threshold", () => {
  assert.equal(
    resolveClosestRecordingAlertStart(
      150,
      [
        { start: 120, end: 125 },
        { start: 160, end: 165 },
      ],
      12,
    ),
    160,
  );
});

test("resolveRecordingScrubTarget clamps ratio and returns relative target", () => {
  assert.deepEqual(
    resolveRecordingScrubTarget({
      ratio: 1.5,
      start: 100,
      end: 200,
      alerts: [],
    }),
    {
      absTarget: 200,
      relTarget: 100,
    },
  );
});

test("resolveRecordingScrubTarget snaps to alert starts when appropriate", () => {
  assert.deepEqual(
    resolveRecordingScrubTarget({
      ratio: 0.12,
      start: 100,
      end: 300,
      alerts: [{ start: 120, end: 130 }],
    }),
    {
      absTarget: 120,
      relTarget: 20,
    },
  );
});

test("resolveRecordingScrubTarget cannot target missing footage", () => {
  assert.deepEqual(
    resolveRecordingScrubTarget({
      ratio: 0.5,
      start: 100,
      end: 200,
      availableRanges: [
        { start: 100, end: 140 },
        { start: 170, end: 200 },
      ],
    }),
    {
      absTarget: 140,
      relTarget: 40,
    },
  );
});

test("resolveRecordingSeekTimeout extends timeout for Firefox and Edge", () => {
  assert.equal(resolveRecordingSeekTimeout({ isFirefox: true }), 4200);
  assert.equal(resolveRecordingSeekTimeout({ isEdge: true }), 4200);
  assert.equal(resolveRecordingSeekTimeout({}), 2500);
});

test("isRecordingSeekTargetInRange matches seekable windows with tolerance", () => {
  const seekable = {
    length: 2,
    start(index) {
      return index === 0 ? 5 : 20;
    },
    end(index) {
      return index === 0 ? 10 : 30;
    },
  };

  assert.equal(
    isRecordingSeekTargetInRange({
      targetSec: 10.2,
      seekable,
      toleranceSec: 0.25,
    }),
    true,
  );
  assert.equal(
    isRecordingSeekTargetInRange({
      targetSec: 19,
      seekable,
      toleranceSec: 0.25,
    }),
    false,
  );
});

test("resolveRecordingSeekExecutionPlan only uses fastSeek when platform allows it", () => {
  assert.deepEqual(
    resolveRecordingSeekExecutionPlan({
      hasFastSeek: true,
      isEdge: false,
      isIOS: false,
    }),
    { shouldUseFastSeek: true },
  );
  assert.deepEqual(
    resolveRecordingSeekExecutionPlan({
      hasFastSeek: true,
      isEdge: true,
      isIOS: false,
    }),
    { shouldUseFastSeek: false },
  );
  assert.deepEqual(
    resolveRecordingSeekExecutionPlan({
      hasFastSeek: true,
      isEdge: false,
      isIOS: true,
    }),
    { shouldUseFastSeek: false },
  );
});

test("isRecordingSeekVerified checks current time against the target tolerance", () => {
  assert.equal(
    isRecordingSeekVerified({ currentTime: 9.2, targetSec: 10.5 }),
    true,
  );
  assert.equal(
    isRecordingSeekVerified({ currentTime: 8.8, targetSec: 10.5 }),
    false,
  );
});

test("resolveRecordingSeekOutcome resumes on Firefox-family browsers without fallback", () => {
  assert.deepEqual(
    resolveRecordingSeekOutcome({
      isFirefox: true,
      seekOk: false,
      currentTime: 0,
      relTarget: 50,
      absTarget: 150,
      start: 100,
      end: 200,
      resumeAfterScrub: true,
    }),
    {
      shouldResumePlayback: true,
      shouldFallback: false,
      blockedByFallbackLoading: false,
      fallbackStart: null,
      fallbackEnd: null,
    },
  );
});

test("resolveRecordingSeekOutcome builds fallback window when seek misses target", () => {
  assert.deepEqual(
    resolveRecordingSeekOutcome({
      seekOk: true,
      currentTime: 10,
      relTarget: 20,
      absTarget: 120.9,
      start: 100,
      end: 160,
    }),
    {
      shouldResumePlayback: false,
      shouldFallback: true,
      blockedByFallbackLoading: false,
      fallbackStart: 120,
      fallbackEnd: 180,
    },
  );
});

test("resolveRecordingSeekOutcome suppresses fallback when one is already loading", () => {
  assert.deepEqual(
    resolveRecordingSeekOutcome({
      seekOk: false,
      currentTime: 0,
      relTarget: 20,
      absTarget: 120,
      start: 100,
      end: 160,
      isFallbackLoading: true,
    }),
    {
      shouldResumePlayback: false,
      shouldFallback: false,
      blockedByFallbackLoading: true,
      fallbackStart: null,
      fallbackEnd: null,
    },
  );
});

test("resolveRecordingSeekOutcome resumes playback when seek succeeds within tolerance", () => {
  assert.deepEqual(
    resolveRecordingSeekOutcome({
      seekOk: true,
      currentTime: 19,
      relTarget: 20,
      absTarget: 120,
      start: 100,
      end: 160,
      resumeAfterScrub: true,
    }),
    {
      shouldResumePlayback: true,
      shouldFallback: false,
      blockedByFallbackLoading: false,
      fallbackStart: null,
      fallbackEnd: null,
    },
  );
});

test("resolveRecordingSeekOutcome keeps a slow in-range seek on its current source", () => {
  assert.deepEqual(
    resolveRecordingSeekOutcome({
      seekOk: false,
      currentTime: 10,
      relTarget: 20,
      absTarget: 120,
      start: 100,
      end: 160,
      resumeAfterScrub: true,
      targetInSeekableRange: true,
    }),
    {
      shouldResumePlayback: true,
      shouldFallback: false,
      blockedByFallbackLoading: false,
      fallbackStart: null,
      fallbackEnd: null,
    },
  );
});

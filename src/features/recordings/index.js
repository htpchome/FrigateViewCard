export {
  buildPreparedRecordingsDayResult,
  buildRecordingsDayCacheKey,
  mergeRecordingDayChunks,
  normalizeFetchedRecordingsAvailability,
  resolveCommittedRecordingsDayState,
  resolveFailedRecordingsAvailabilityState,
  resolveFetchedRecordingsAvailabilityState,
  resolvePreparedRecordingsDayTransition,
  resolveCachedRecordingsAvailability,
} from "./utils/availability.js";

export {
  resolveRecordingsBrowseNavContextState,
  resolveRecordingsBrowseNavProbePlan,
  resolveRecordingsBrowseNavState,
} from "./utils/browse-nav.js";

export {
  buildRecordingsDayFetchChunks,
  buildRecordingLoadingSlots,
  resolveOffsetRecordingsDayBounds,
  resolveRecordingsDayBounds,
  settleRecordingLoadingSlot,
} from "./utils/day.js";

export {
  buildRecordingPlaybackPlan,
  resolveRecordingPlaybackAlignment,
  shouldPreferRecordingHls,
} from "./utils/playback.js";

export {
  buildRecordingScrubDecorations,
  formatRecordingScrubTime,
  isRecordingSeekTargetInRange,
  isRecordingSeekVerified,
  resolveClosestRecordingAlertStart,
  resolveRecordingSeekExecutionPlan,
  resolveRecordingScrubTarget,
  resolveRecordingSeekOutcome,
  resolveRecordingSeekTimeout,
} from "./utils/scrub.js";

export { RecordingScrubController } from "./scrub.ctrl.js";

export { buildRecordingsListMarkup } from "./recordings.tmpl.js";

export {
  recordingAvailableDuration,
  RECORDING_AVAILABILITY_JOIN_TOLERANCE_SECONDS,
  RECORDING_SEGMENT_EXTENSION_SECONDS,
  resolveClosestRecordingAvailableTime,
  resolveRecordingAvailableRanges,
  resolveRecordingMediaTime,
  resolveRecordingHourlyRows,
  resolveRecordingSegmentTimelineRange,
  resolveRecordingTimelineTime,
  resolveRecordingUnavailableRanges,
  splitRecordingsHourly,
} from "./utils/segment.js";

export { RecordingsSwipeController } from "./swipe.ctrl.js";
export { RecordingsBrowseNavController } from "./browse-nav.ctrl.js";

export {
  disposeRecordingsDayCache,
  ensureRecordingsDayCache,
  RECORDINGS_DAY_CACHE_MAX_ENTRIES,
  RecordingsDayCache,
  resetRecordingsDayCache,
} from "./day-cache.js";

export {
  RECORDINGS_SWIPE_EMPTY_HTML,
  resolvePreparedRecordingsDayNavigationState,
  resolvePreparedRecordingsIncomingState,
  resolveRecordingsSwipeStageMetrics,
  resolveRecordingsSwipeStageTransforms,
} from "./utils/swipe.js";

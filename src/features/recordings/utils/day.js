export function resolveRecordingsDayBounds({
  tsSec = null,
  fallbackSec = null,
  getTzParts = () => ({}),
  toEpochSeconds = () => 0,
  nowSec = Date.now() / 1000,
}) {
  const target = Math.floor(tsSec || fallbackSec || nowSec);
  const parts = getTzParts(target);
  const start = toEpochSeconds(parts.year, parts.month, parts.day, 0, 0, 0);
  const end = toEpochSeconds(parts.year, parts.month, parts.day, 23, 59, 59);
  return { start, end };
}

export function resolveOffsetRecordingsDayBounds({
  offsetDays = 0,
  fallbackSec = null,
  getTzParts = () => ({}),
  toEpochSeconds = () => 0,
  nowSec = Date.now() / 1000,
}) {
  const base = getTzParts(fallbackSec || nowSec);
  const shifted = new Date(
    Date.UTC(base.year, base.month - 1, base.day + offsetDays, 12, 0, 0),
  );
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();

  return {
    start: toEpochSeconds(year, month, day, 0, 0, 0),
    end: toEpochSeconds(year, month, day, 23, 59, 59),
  };
}

export function buildRecordingsDayFetchChunks({
  bounds = null,
  before = null,
  chunkSeconds = 60 * 60,
  newestChunkSeconds = null,
} = {}) {
  const dayStart = Math.floor(Number(bounds?.start));
  const dayEnd = Math.floor(Number(bounds?.end));
  if (!Number.isFinite(dayStart) || !Number.isFinite(dayEnd)) return [];
  if (dayEnd <= dayStart) return [];

  const requestedBefore = Number(before);
  const effectiveEnd = Math.min(
    dayEnd,
    Number.isFinite(requestedBefore) && requestedBefore > dayStart
      ? Math.floor(requestedBefore)
      : dayEnd,
  );
  if (effectiveEnd <= dayStart) return [];

  const sliceSeconds = Math.max(60, Math.floor(Number(chunkSeconds) || 0));
  const requestedNewestSlice = Number(newestChunkSeconds);
  if (Number.isFinite(requestedNewestSlice) && requestedNewestSlice > 0) {
    const newestSliceSeconds = Math.max(
      60,
      Math.min(sliceSeconds, Math.floor(requestedNewestSlice)),
    );
    const chunks = [];
    let end = effectiveEnd;
    let start = Math.max(dayStart, end - newestSliceSeconds);
    chunks.push({ start, end });
    end = start;
    while (end > dayStart) {
      start = Math.max(dayStart, end - sliceSeconds);
      chunks.push({ start, end });
      end = start;
    }
    return chunks;
  }

  const chunks = [];
  for (let start = dayStart; start < effectiveEnd; start += sliceSeconds) {
    chunks.push({
      start,
      end: Math.min(effectiveEnd, start + sliceSeconds),
    });
  }
  return chunks.reverse();
}

export function buildProgressiveRecordingsDayFetchChunks(options = {}) {
  const hourlyChunks = buildRecordingsDayFetchChunks(options);
  if (hourlyChunks.length <= 1) return hourlyChunks;

  const newest = hourlyChunks[0];
  const oldest = hourlyChunks.at(-1);
  return [
    newest,
    {
      start: oldest.start,
      end: newest.start,
    },
  ].filter((chunk) => chunk.end > chunk.start);
}

export function buildRecordingLoadingSlots({
  bounds = null,
  before = null,
  contexts = [],
} = {}) {
  const chunks = buildRecordingsDayFetchChunks({ bounds, before });
  return chunks.flatMap((chunk) =>
    contexts.map((context) => ({
      start_time: chunk.start,
      end_time: chunk.end,
      _fvc_camera_entity: String(context?.entity || ""),
      _fvc_group_member: String(context?.member || ""),
      _fvc_loading: true,
    })),
  );
}

export function settleRecordingLoadingSlot(
  slots = [],
  { chunk = null, entity = "" } = {},
) {
  if (!chunk) return Array.isArray(slots) ? slots : [];
  const targetEntity = String(entity || "");
  const targetStart = Math.floor(Number(chunk.start));
  const targetEnd = Math.floor(Number(chunk.end));
  return (Array.isArray(slots) ? slots : []).filter(
    (slot) =>
      String(slot?._fvc_camera_entity || "") !== targetEntity ||
      Math.floor(Number(slot?.start_time)) < targetStart ||
      Math.floor(Number(slot?.end_time)) > targetEnd,
  );
}

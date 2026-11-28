import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis.window || { customCards: [] };
globalThis.window.customCards = globalThis.window.customCards || [];
globalThis.document = globalThis.document || {
  createElement: () => ({
    style: {},
    setAttribute() {},
    removeAttribute() {},
    appendChild() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  }),
  head: { appendChild() {} },
};
globalThis.customElements = globalThis.customElements || {
  define() {},
  get() {
    return undefined;
  },
};
globalThis.HTMLElement =
  globalThis.HTMLElement ||
  class {
    attachShadow() {
      return {
        addEventListener() {},
        removeEventListener() {},
        querySelector() {
          return null;
        },
        querySelectorAll() {
          return [];
        },
      };
    }
  };
globalThis.HTMLImageElement = globalThis.HTMLImageElement || class {};

const { FrigateViewCard } = await import("../../src/card/FrigateViewCard.js");
const {
  RecordingsBrowseNavController,
  RecordingsDayCache,
  resetRecordingsDayCache,
} = await import("../../src/features/recordings/index.js");

const createDayCache = (entries = []) => {
  const cache = new RecordingsDayCache();
  for (const [key, value] of entries) {
    if (Object.hasOwn(value, "recordings")) {
      cache.setRecordings(key, value.recordings, {
        fetchedAt: value.fetchedAt,
      });
    } else if (Object.hasOwn(value, "available")) {
      cache.setAvailability(key, value.available);
    }
  }
  return cache;
};

function createBrowseNavContext({
  clientId = "client-a",
  camera = "front",
  currentBounds = { start: 100, end: 100 },
  todayBounds = { start: 200, end: 200 },
  prevBounds = { start: 0, end: 99 },
  nextBounds = { start: 101, end: 199 },
  hasPrev = true,
  hasNext = false,
} = {}) {
  const prev = { disabled: null };
  const next = { disabled: null };
  const probes = [];

  return {
    prev,
    next,
    probes,
    ctx: {
      _tab: "recordings",
      _recordingsNavUpdateToken: 0,
      _$(selector) {
        if (selector === "#rec-day-prev") return prev;
        if (selector === "#rec-day-next") return next;
        return null;
      },
      _pageShellRegionElement(_regionKey, selector) {
        if (selector === "#rec-day-prev") return prev;
        if (selector === "#rec-day-next") return next;
        return null;
      },
      _cc() {
        return { clientId, cam: camera };
      },
      _recordingsDayBounds(tsSec = null) {
        return tsSec == null ? currentBounds : todayBounds;
      },
      _recordingsOffsetDayBounds(offsetDays = 0) {
        if (offsetDays < 0) return prevBounds;
        if (offsetDays > 0) return nextBounds;
        return currentBounds;
      },
      async _hasRecordingsInBounds(bounds) {
        probes.push(bounds);
        if (bounds === prevBounds) return hasPrev;
        if (bounds === nextBounds) return hasNext;
        return false;
      },
    },
  };
}

function createCommitContext({
  clientId = "client-a",
  camera = "front",
  recordings = [{ id: 1 }],
  swipeActive = false,
} = {}) {
  const dayCache = new RecordingsDayCache();
  const calls = [];
  const removedClasses = [];
  const list = {
    classList: {
      remove: (...tokens) => {
        removedClasses.push(...tokens);
      },
      contains: (token) => swipeActive && token === "recordings-swipe-active",
    },
  };

  return {
    dayCache,
    calls,
    list,
    removedClasses,
    ctx: {
      _followNowWindow: true,
      _winStart: 0,
      _winEnd: 0,
      _exhausted: true,
      _recordings: [],
      _recordingsDayCache: dayCache,
      _recordingsSwipeController: {
        clearListState(targetList = null) {
          (targetList || list)?.classList?.remove?.("recordings-swipe-active");
        },
      },
      _cc() {
        return { clientId, cam: camera };
      },
      _$(selector) {
        return selector === "#list" ? list : null;
      },
      _clearRecordingsSwipeListState:
        FrigateViewCard.prototype._clearRecordingsSwipeListState,
      _pruneNonActiveCamWindowCaches() {
        calls.push(["prune"]);
      },
      _cacheActiveCamSlice(tab, recs) {
        calls.push(["cacheActiveCamSlice", tab, recs]);
      },
      _renderListLabel(ts) {
        calls.push(["renderListLabel", ts]);
      },
      _renderList() {
        calls.push(["renderList"]);
      },
    },
    recordings,
  };
}

function createNavigateContext({
  tab = "recordings",
  direction = 1,
  prep = { hasData: true, bounds: { start: 100, end: 200 }, recs: [{ id: 1 }] },
  stage = null,
} = {}) {
  const calls = [];

  const swipeController = {
    bounceArea(dir) {
      calls.push(["bounce", dir]);
    },
    createStage(dir, incomingHtml) {
      calls.push(["createStage", dir, incomingHtml]);
      return stage;
    },
    async animateStageTo(...args) {
      calls.push(["animate", ...args]);
    },
    clearListState() {
      calls.push(["clearListState"]);
    },
  };

  return {
    calls,
    direction,
    ctx: {
      _tab: tab,
      _recordingsDayNavAnimating: false,
      _recordingsSwipeController: swipeController,
      async _prepareRecordingsDayTransition(dir) {
        calls.push(["prepare", dir]);
        return prep;
      },
      _recordingsViewRows(recordings) {
        calls.push(["viewRows", recordings]);
        return recordings;
      },
      _recordingsListMarkup(recordings) {
        calls.push(["listMarkup", recordings]);
        return `rows:${recordings.length}`;
      },
      async _updateRecordingsBrowseNav() {
        calls.push(["updateBrowseNav"]);
      },
      async _commitRecordingsDayTransition(bounds, recs) {
        calls.push(["commit", bounds, recs]);
      },
    },
  };
}

test("_updateRecordingsBrowseNav disables both buttons without camera context", async () => {
  const { ctx, prev, next, probes } = createBrowseNavContext({
    clientId: "",
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.hasRecordingsInBounds = async (bounds) => {
    probes.push(bounds);
    return false;
  };

  await controller.updateBrowseNav();

  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, true);
  assert.deepEqual(probes, []);
});

test("_updateRecordingsBrowseNav probes previous and next days before today", async () => {
  const prevBounds = { start: 0, end: 99 };
  const nextBounds = { start: 101, end: 199 };
  const { ctx, prev, next, probes } = createBrowseNavContext({
    currentBounds: { start: 50, end: 100 },
    todayBounds: { start: 150, end: 200 },
    prevBounds,
    nextBounds,
    hasPrev: true,
    hasNext: false,
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.hasRecordingsInBounds = async (bounds) => {
    probes.push(bounds);
    if (bounds === prevBounds) return true;
    if (bounds === nextBounds) return false;
    return false;
  };

  await controller.updateBrowseNav();

  assert.deepEqual(probes, [prevBounds, nextBounds]);
  assert.equal(prev.disabled, false);
  assert.equal(next.disabled, true);
});

test("_updateRecordingsBrowseNav skips next-day probing on today", async () => {
  const prevBounds = { start: 0, end: 199 };
  const nextBounds = { start: 201, end: 299 };
  const { ctx, prev, next, probes } = createBrowseNavContext({
    currentBounds: { start: 100, end: 200 },
    todayBounds: { start: 100, end: 200 },
    prevBounds,
    nextBounds,
    hasPrev: false,
    hasNext: true,
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.hasRecordingsInBounds = async (bounds) => {
    probes.push(bounds);
    if (bounds === prevBounds) return false;
    if (bounds === nextBounds) return true;
    return false;
  };

  await controller.updateBrowseNav();

  assert.deepEqual(probes, [prevBounds]);
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, true);
});

test("hasRecordingsInBounds syncs cache hits and fetches uncached availability", async () => {
  const dayCache = createDayCache([
    ["client-a|front|0|99", { recordings: [{ id: 1 }] }],
  ]);
  const host = {
    _recordingsDayCache: dayCache,
    _ws: async ({ before }) => {
      if (before === 199) return [{ id: 2 }];
      return [];
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  assert.equal(
    await controller.hasRecordingsInBounds(
      { start: 0, end: 99 },
      "client-a",
      "front",
    ),
    true,
  );
  assert.equal(dayCache.getAvailability("client-a|front|0|99"), true);
  assert.equal(
    await controller.hasRecordingsInBounds(
      { start: 100, end: 199 },
      "client-a",
      "front",
    ),
    true,
  );
  assert.deepEqual(dayCache.getRecordings("client-a|front|100|199"), [
    { id: 2 },
  ]);
  assert.equal(dayCache.getAvailability("client-a|front|100|199"), true);
});

test("prepareDayTransition reuses cached transitions and fetches uncached day data", async () => {
  const cachedBounds = { start: 0, end: 99 };
  const fetchedBounds = { start: 100, end: 199 };
  const dayCache = createDayCache([
    ["client-a|front|0|99", { recordings: [{ id: "cached" }] }],
  ]);
  const calls = [];
  const host = {
    _recordingsDayCache: dayCache,
    _recordingsOffsetDayBounds: (direction) =>
      direction < 0 ? cachedBounds : fetchedBounds,
    _recordingsDayBounds: () => ({ start: 200, end: 299 }),
    _cc: () => ({ clientId: "client-a", cam: "front" }),
    _ws: async ({ before }) => {
      calls.push(["ws", before]);
      return before === 199 ? [{ id: "fetched" }] : [];
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  assert.deepEqual(await controller.prepareDayTransition(-1), {
    hasData: true,
    bounds: cachedBounds,
    recs: [{ id: "cached" }],
  });
  assert.deepEqual(calls, []);

  assert.deepEqual(await controller.prepareDayTransition(1), {
    hasData: true,
    bounds: fetchedBounds,
    recs: [{ id: "fetched" }],
  });
  assert.deepEqual(calls, [["ws", 199]]);
  assert.deepEqual(dayCache.getRecordings("client-a|front|100|199"), [
    { id: "fetched" },
  ]);
  assert.equal(dayCache.getAvailability("client-a|front|100|199"), true);
});

test("fetchRecordingsInBounds deduplicates concurrent day requests", async () => {
  const bounds = { start: 100, end: 199 };
  let releaseRequest;
  let requestCount = 0;
  const pendingRequest = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async () => {
      requestCount += 1;
      return await pendingRequest;
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  const first = controller.fetchRecordingsInBounds(
    bounds,
    "client-a",
    "front",
  );
  const second = controller.fetchRecordingsInBounds(
    bounds,
    "client-a",
    "front",
  );

  assert.equal(requestCount, 1);
  releaseRequest([{ id: "recording-1" }]);

  assert.deepEqual(await first, [{ id: "recording-1" }]);
  assert.deepEqual(await second, [{ id: "recording-1" }]);
  assert.equal(host._recordingsDayRequestCache.size, 0);
  assert.deepEqual(
    host._recordingsDayCache.getRecordings("client-a|front|100|199"),
    [{ id: "recording-1" }],
  );
});

test("an in-flight day request cannot repopulate a reset cache", async () => {
  const bounds = { start: 100, end: 199 };
  let releaseRequest;
  const pendingRequest = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async () => await pendingRequest,
  };
  const staleCache = host._recordingsDayCache;
  const controller = new RecordingsBrowseNavController(host);
  const request = controller.fetchRecordingsInBounds(
    bounds,
    "client-a",
    "front",
  );

  const replacement = resetRecordingsDayCache(host);
  releaseRequest([{ id: "late-recording" }]);

  assert.deepEqual(await request, [{ id: "late-recording" }]);
  assert.equal(staleCache.size, 0);
  assert.equal(replacement.size, 0);
  assert.equal(
    replacement.hasRecordings("client-a|front|100|199"),
    false,
  );
});

test("fetchRecordingsInBoundsProgressively paints newest slices before completing the day", async () => {
  const bounds = { start: 100, end: 400 };
  const requests = [];
  const paints = [];
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async ({ after, before }) => {
      requests.push([after, before]);
      if (after === 300) {
        return [{ id: "newest", start_time: 350, end_time: 390 }];
      }
      if (after === 200) {
        return [{ id: "middle", start_time: 250, end_time: 290 }];
      }
      return [{ id: "oldest", start_time: 150, end_time: 190 }];
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  const recordings = await controller.fetchRecordingsInBoundsProgressively(
    bounds,
    "client-a",
    "front",
    {
      before: 400,
      chunkSeconds: 100,
      newestChunkSeconds: 100,
      onProgress: (partial, state) => {
        paints.push({
          ids: partial.map((recording) => recording.id),
          complete: state.complete,
        });
      },
    },
  );

  assert.deepEqual(requests, [
    [300, 400],
    [200, 300],
    [100, 200],
  ]);
  assert.deepEqual(paints, [
    { ids: ["newest"], complete: false },
    { ids: ["middle", "newest"], complete: false },
    { ids: ["oldest", "middle", "newest"], complete: true },
  ]);
  assert.deepEqual(
    recordings.map((recording) => recording.id),
    ["oldest", "middle", "newest"],
  );
  assert.deepEqual(
    host._recordingsDayCache.getRecordings("client-a|front|100|400"),
    recordings,
  );
  assert.equal(
    host._recordingsDayCache.getAvailability("client-a|front|100|400"),
    true,
  );
  assert.equal(
    Number.isFinite(
      host._recordingsDayCache.getFetchedAt("client-a|front|100|400"),
    ),
    true,
  );
  assert.equal(host._recordingsDayRequestCache.size, 0);
});

test("fetchRecordingsInBoundsProgressively replays completed slices to a returning consumer", async () => {
  const bounds = { start: 0, end: 7_200 };
  let releaseNewest;
  let releaseOldest;
  let markOldestStarted;
  const oldestStarted = new Promise((resolve) => {
    markOldestStarted = resolve;
  });
  const newestRequest = new Promise((resolve) => {
    releaseNewest = resolve;
  });
  const oldestRequest = new Promise((resolve) => {
    releaseOldest = resolve;
  });
  let requestCount = 0;
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async () => {
      requestCount += 1;
      if (requestCount === 1) return await newestRequest;
      markOldestStarted();
      return await oldestRequest;
    },
  };
  const controller = new RecordingsBrowseNavController(host);
  const firstPaints = [];
  const returningPaints = [];
  let markNewestPainted;
  const newestPainted = new Promise((resolve) => {
    markNewestPainted = resolve;
  });
  const first = controller.fetchRecordingsInBoundsProgressively(
    bounds,
    "client-a",
    "front",
    {
      before: 7_200,
      onProgress: (items, state) => {
        firstPaints.push({
          ids: items.map((item) => item.id),
          start: state.chunk?.start,
        });
        if (state.chunk?.start === 3_600) markNewestPainted();
      },
    },
  );

  releaseNewest([{ id: "newest", start_time: 3_700, end_time: 7_100 }]);
  await Promise.all([oldestStarted, newestPainted]);

  const returning = controller.fetchRecordingsInBoundsProgressively(
    bounds,
    "client-a",
    "front",
    {
      before: 7_200,
      onProgress: (items, state) => {
        returningPaints.push({
          ids: items.map((item) => item.id),
          start: state.chunk?.start,
        });
      },
    },
  );

  assert.deepEqual(returningPaints, [
    { ids: ["newest"], start: 3_600 },
  ]);

  releaseOldest([{ id: "oldest", start_time: 100, end_time: 3_500 }]);
  await Promise.all([first, returning]);

  assert.deepEqual(firstPaints, [
    { ids: ["newest"], start: 3_600 },
    { ids: ["oldest", "newest"], start: 0 },
  ]);
  assert.deepEqual(returningPaints, firstPaints);
});

test("fetchRecordingsInBoundsProgressively keeps painted data when an older slice fails", async () => {
  const bounds = { start: 100, end: 300 };
  const paints = [];
  let requestCount = 0;
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async () => {
      requestCount += 1;
      if (requestCount > 1) throw new Error("offline");
      return [{ id: "newest", start_time: 250, end_time: 290 }];
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  const recordings = await controller.fetchRecordingsInBoundsProgressively(
    bounds,
    "client-a",
    "front",
    {
      before: 300,
      chunkSeconds: 100,
      newestChunkSeconds: 100,
      onProgress: (partial) => paints.push(partial),
    },
  );

  assert.deepEqual(recordings, [
    { id: "newest", start_time: 250, end_time: 290 },
  ]);
  assert.equal(paints.length, 1);
  assert.equal(
    host._recordingsDayCache.hasRecordings("client-a|front|100|300"),
    false,
  );
  assert.equal(host._recordingsDayRequestCache.size, 0);
});

test("fetchRecordingsInBoundsProgressively rejects when the newest slice fails", async () => {
  const bounds = { start: 100, end: 300 };
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsDayRequestCache: new Map(),
    _ws: async () => {
      throw new Error("offline");
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  await assert.rejects(
    controller.fetchRecordingsInBoundsProgressively(
      bounds,
      "client-a",
      "front",
      { before: 300, chunkSeconds: 100, newestChunkSeconds: 100 },
    ),
    /offline/,
  );
  assert.equal(host._recordingsDayCache.size, 0);
  assert.equal(host._recordingsDayRequestCache.size, 0);
});

test("prepareDayTransition preserves the empty bounce state when loading fails", async () => {
  const bounds = { start: 100, end: 199 };
  const host = {
    _recordingsDayCache: new RecordingsDayCache(),
    _recordingsOffsetDayBounds: () => bounds,
    _recordingsDayBounds: () => ({ start: 200, end: 299 }),
    _cc: () => ({ clientId: "client-a", cam: "front" }),
    _ws: async () => {
      throw new Error("offline");
    },
  };
  const controller = new RecordingsBrowseNavController(host);

  assert.deepEqual(await controller.prepareDayTransition(-1), {
    hasData: false,
    bounds,
    recs: [],
  });
});

test("scheduleBrowseNavUpdate waits for current rows and coalesces repeated renders", async () => {
  const bounds = { start: 100, end: 199 };
  const previous = { disabled: false };
  const next = { disabled: false };
  let updateCount = 0;
  const host = {
    _tab: "recordings",
    _winEnd: 150,
    _recordingsDayCache: new RecordingsDayCache(),
    _cc: () => ({ clientId: "client-a", cam: "front" }),
    _recordingsDayBounds: () => bounds,
    _pageShellRegionElement: (_region, selector) =>
      selector === "#rec-day-prev" ? previous : next,
  };
  const controller = new RecordingsBrowseNavController(host);
  controller.updateBrowseNav = async () => {
    updateCount += 1;
  };

  controller.prepareBrowseNav();
  assert.equal(previous.disabled, true);
  assert.equal(next.disabled, true);
  assert.equal(controller.scheduleBrowseNavUpdate(), false);

  host._recordingsDayCache.setRecordings("client-a|front|100|199", []);
  assert.equal(controller.scheduleBrowseNavUpdate(), true);
  assert.equal(controller.scheduleBrowseNavUpdate(), false);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(updateCount, 1);
  assert.equal(controller.scheduleBrowseNavUpdate(), false);
});

test("_commitRecordingsDayTransition updates caches and render state with camera context", async () => {
  const bounds = { start: 100, end: 200 };
  const {
    ctx,
    calls,
    dayCache,
    recordings,
    removedClasses,
  } = createCommitContext({
    clientId: "client-a",
    camera: "front",
    recordings: [{ id: 1 }],
    swipeActive: true,
  });
  const controller = new RecordingsBrowseNavController(ctx);

  await controller.commitDayTransition(bounds, recordings);

  assert.equal(ctx._followNowWindow, false);
  assert.equal(ctx._winStart, 100);
  assert.equal(ctx._winEnd, 200);
  assert.equal(ctx._exhausted, false);
  assert.equal(ctx._lastRenderedListHtml, "");
  assert.deepEqual(ctx._recordings, recordings);
  assert.deepEqual(
    dayCache.getRecordings("client-a|front|100|200"),
    recordings,
  );
  assert.equal(dayCache.getAvailability("client-a|front|100|200"), true);
  assert.deepEqual(removedClasses, ["recordings-swipe-active"]);
  assert.deepEqual(calls, [
    ["prune"],
    ["cacheActiveCamSlice", "recordings", recordings],
    ["renderListLabel", 200],
    ["renderList"],
  ]);
});

test("_commitRecordingsDayTransition skips cache writes without camera context", async () => {
  const bounds = { start: 300, end: 400 };
  const { ctx, calls, dayCache, removedClasses } =
    createCommitContext({
      clientId: "",
      camera: "front",
      recordings: null,
      swipeActive: true,
    });
  const controller = new RecordingsBrowseNavController(ctx);

  await controller.commitDayTransition(bounds, null);

  assert.equal(ctx._followNowWindow, false);
  assert.equal(ctx._winStart, 300);
  assert.equal(ctx._winEnd, 400);
  assert.equal(ctx._exhausted, false);
  assert.deepEqual(ctx._recordings, []);
  assert.equal(dayCache.size, 0);
  assert.deepEqual(removedClasses, ["recordings-swipe-active"]);
  assert.deepEqual(calls, [
    ["prune"],
    ["cacheActiveCamSlice", "recordings", []],
    ["renderListLabel", 400],
    ["renderList"],
  ]);
});

test("_commitRecordingsDayTransition clears swipe-active state across repeated day transitions", async () => {
  const firstBounds = { start: 100, end: 200 };
  const secondBounds = { start: 200, end: 300 };
  const { ctx, removedClasses } = createCommitContext({
    clientId: "client-a",
    camera: "front",
    recordings: [{ id: 1 }],
    swipeActive: true,
  });
  const controller = new RecordingsBrowseNavController(ctx);

  await controller.commitDayTransition(firstBounds, [{ id: 1 }]);
  await controller.commitDayTransition(secondBounds, [{ id: 2 }]);

  assert.deepEqual(removedClasses, [
    "recordings-swipe-active",
    "recordings-swipe-active",
  ]);
});

test("_navigateRecordingsDayAnimated bounces and refreshes browse nav when no data is prepared", async () => {
  const bounds = { start: 100, end: 200 };
  const { ctx, calls, direction } = createNavigateContext({
    direction: -1,
    prep: { hasData: false, bounds, recs: [] },
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.prepareDayTransition = async (dir) => {
    calls.push(["prepare", dir]);
    return { hasData: false, bounds, recs: [] };
  };
  controller.updateBrowseNav = async () => {
    calls.push(["updateBrowseNav"]);
  };

  const result = await controller.navigateDayAnimated(direction);

  assert.equal(result, false);
  assert.equal(ctx._recordingsDayNavAnimating, false);
  assert.deepEqual(calls, [
    ["prepare", -1],
    ["bounce", -1],
    ["updateBrowseNav"],
  ]);
});

test("_navigateRecordingsDayAnimated commits immediately when no swipe stage is created", async () => {
  const bounds = { start: 100, end: 200 };
  const recs = [{ id: 1 }];
  const { ctx, calls, direction } = createNavigateContext({
    direction: 1,
    prep: { hasData: true, bounds, recs },
    stage: null,
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.prepareDayTransition = async (dir) => {
    calls.push(["prepare", dir]);
    return { hasData: true, bounds, recs };
  };

  const result = await controller.navigateDayAnimated(direction);

  assert.equal(result, true);
  assert.equal(ctx._recordingsDayNavAnimating, false);
  assert.deepEqual(calls, [
    ["prepare", 1],
    ["viewRows", recs],
    ["listMarkup", recs],
    ["createStage", 1, "rows:1"],
    ["commit", bounds, recs],
  ]);
});

test("_navigateRecordingsDayAnimated animates and commits when a swipe stage is created", async () => {
  const bounds = { start: 100, end: 200 };
  const recs = [{ id: 1 }];
  const stage = { width: 240 };
  const { ctx, calls, direction } = createNavigateContext({
    direction: 1,
    prep: { hasData: true, bounds, recs },
    stage,
  });
  const controller = new RecordingsBrowseNavController(ctx);
  controller.prepareDayTransition = async (dir) => {
    calls.push(["prepare", dir]);
    return { hasData: true, bounds, recs };
  };
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => {
    cb();
    return 1;
  };

  try {
    const result = await controller.navigateDayAnimated(direction);

    assert.equal(result, true);
    assert.equal(ctx._recordingsDayNavAnimating, false);
    assert.deepEqual(calls, [
      ["prepare", 1],
      ["viewRows", recs],
      ["listMarkup", recs],
      ["createStage", 1, "rows:1"],
      ["animate", stage, -240, 320, "cubic-bezier(0.28, 0.02, 0.18, 1)"],
      ["commit", bounds, recs],
    ]);
  } finally {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  }
});

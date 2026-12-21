import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PopupMediaLoaderController,
  bindPopupMediaSizing,
  bindPopupVideoReadiness,
  resolvePopupMediaSizing,
} from "../src/features/popup/media-loader.ctrl.js";
import { POPUP_MEDIA_PLAYBACK_WINDOW } from "../src/features/popup/media.js";
import { FrigateMediaResolverController } from "../src/integrations/frigate/media-resolver.ctrl.js";

test("popup media sizing caps ultra-tall initial viewports at 4:3", () => {
  assert.deepEqual(
    resolvePopupMediaSizing({ videoWidth: 1920, videoHeight: 1080 }),
    {
      aspectRatio: "1920 / 1080",
      maxWidth: "124.444dvh",
      initialHeightCapped: false,
    },
  );
  assert.deepEqual(
    resolvePopupMediaSizing({ naturalWidth: 1080, naturalHeight: 1920 }),
    {
      aspectRatio: "4 / 3",
      maxWidth: "93.333dvh",
      initialHeightCapped: true,
    },
  );
  assert.equal(resolvePopupMediaSizing({ videoWidth: 0, videoHeight: 0 }), null);
});

test("popup media sizing keeps the viewer and custom controls at one width", () => {
  const values = new Map();
  const controlValues = new Map();
  const listeners = new Map();
  const classes = new Set();
  const viewer = {
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
    },
    style: {
      setProperty: (name, value) => values.set(name, value),
      removeProperty: (name) => values.delete(name),
    },
  };
  const controls = {
    style: {
      setProperty: (name, value) => controlValues.set(name, value),
      removeProperty: (name) => controlValues.delete(name),
    },
  };
  const media = {
    videoWidth: 0,
    videoHeight: 0,
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => {
      if (listeners.get(name) === listener) listeners.delete(name);
    },
  };
  const cleanup = bindPopupMediaSizing({ viewer, media, controls });
  assert.equal(values.has("--popup-media-aspect-ratio"), false);
  assert.equal(controlValues.has("--popup-media-max-width"), false);
  assert.equal(classes.has("popup-media-ratio-ready"), false);

  media.videoWidth = 4;
  media.videoHeight = 3;
  listeners.get("loadedmetadata")();
  assert.equal(values.get("--popup-media-aspect-ratio"), "4 / 3");
  assert.equal(values.get("--popup-media-max-width"), "93.333dvh");
  assert.equal(controlValues.get("--popup-media-max-width"), "93.333dvh");
  assert.equal(classes.has("popup-media-ratio-ready"), true);
  assert.equal(classes.has("popup-media-height-capped"), false);

  media.videoWidth = 9;
  media.videoHeight = 16;
  listeners.get("resize")();
  assert.equal(values.get("--popup-media-aspect-ratio"), "4 / 3");
  assert.equal(values.get("--popup-media-max-width"), "93.333dvh");
  assert.equal(classes.has("popup-media-height-capped"), true);

  cleanup();
  assert.equal(values.size, 0);
  assert.equal(controlValues.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(classes.size, 0);
});

test("popup video remains in one loading state until playable", () => {
  const classes = new Set();
  const listeners = new Map();
  const viewer = {
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
    },
  };
  const video = {
    readyState: 0,
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => {
      if (listeners.get(name) === listener) listeners.delete(name);
    },
  };

  const cleanup = bindPopupVideoReadiness({ viewer, video });
  assert.equal(classes.has("popup-media-loading"), true);

  listeners.get("loadeddata")();
  assert.equal(classes.has("popup-media-loading"), false);

  cleanup();
  assert.equal(listeners.size, 0);
});

test("showClipById routes signed iOS event VOD through the shared source loader", async () => {
  const host = {
    _findEventById: (id) => ({
      id,
      camera: "front_door",
      has_clip: true,
      start_time: 10.25,
      end_time: 13.5,
    }),
    _cc: () => ({ clientId: "fixture" }),
    _signed: async (path) => `${path}?authSig=test`,
  };
  host._frigateMediaResolverController = new FrigateMediaResolverController(host);
  const controller = new PopupMediaLoaderController(host, {
    isIOS: true,
    isEventPrePostRollEnabled: () => false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => ({ options }),
  });
  let rendered = null;
  controller.renderPopupMedia = (payload) => {
    rendered = payload;
  };
  let sourceAttempt = null;
  controller._getHlsJsCtor = async () => ({ isSupported: () => true });
  controller.tryRecordingSource = async (video, src, options) => {
    sourceAttempt = { video, src, options };
    return true;
  };

  await controller.showClipById("event-1", { mediaType: "alert" });

  assert.equal(rendered.playingId, "event-1");
  assert.equal(rendered.mediaType, "alert");
  assert.equal(rendered.infoEvent.id, "event-1");
  assert.equal(sourceAttempt.src, "/api/frigate/fixture/vod/front_door/start/10.25/end/13.5/index.m3u8?authSig=test");
  assert.equal(rendered.mediaElement.options.src, undefined);
  assert.equal(sourceAttempt.video, rendered.mediaElement);
  assert.equal(sourceAttempt.options.hlsCtorPromise instanceof Promise, true);
  assert.equal(rendered.mediaElement.options.controls, false);
  assert.equal(rendered.mediaElement.options.preload, "auto");
  assert.equal(rendered.mediaElement.options.allowRemotePlayback, true);
  assert.equal(rendered.onMediaError, null);
});

test("selecting a new direct clip ignores a signature for the previous clip", async () => {
  const pending = new Map();
  const host = {
    _cc: () => ({ clientId: "fixture" }),
    _signed: (path) => new Promise((resolve) => pending.set(path, resolve)),
  };
  host._frigateMediaResolverController = new FrigateMediaResolverController(host);
  const controller = new PopupMediaLoaderController(host, {
    isIOS: false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => ({ options }),
  });
  const rendered = [];
  controller.renderPopupMedia = ({ playingId }) => rendered.push(playingId);

  const first = controller.showClip({ id: "first", camera: "front" });
  const second = controller.showClip({ id: "second", camera: "front" });
  const firstPath = "/api/frigate/fixture/notifications/first/clip.mp4";
  const secondPath = "/api/frigate/fixture/notifications/second/clip.mp4";
  pending.get(secondPath)(`${secondPath}?authSig=test`);
  assert.equal(await second, true);
  pending.get(firstPath)(`${firstPath}?authSig=test`);
  assert.equal(await first, false);
  assert.deepEqual(rendered, ["second"]);
});

for (const method of ["showClip", "showClipById"]) {
  test(`${method} routes desktop Safari HLS clips through the shared source loader`, async () => {
    const event = {
      id: "safari-event",
      camera: "front_door",
      has_clip: true,
    };
    const host = {
      _findEventById: () => event,
      _media: (id, file) => `/media/${id}/${file}`,
      _isSafari: () => true,
      _supportsNativeHlsPlayback: () => true,
    };
    const controller = new PopupMediaLoaderController(host, {
      isIOS: false,
      buildVideoOptionsForView: (_view, options) => options,
      createVideoElement: (options) => ({ options }),
    });
    let rendered = null;
    controller.renderPopupMedia = (payload) => {
      rendered = payload;
    };
    let sourceAttempt = null;
    controller._getHlsJsCtor = async () => ({ isSupported: () => true });
    controller.tryRecordingSource = async (_video, src) => {
      sourceAttempt = src;
      return true;
    };

    await controller[method](method === "showClip" ? event : event.id);

    assert.equal(
      sourceAttempt.includes("/safari-event/index.m3u8"),
      true,
    );
    assert.equal(rendered.mediaElement.options.src, undefined);
    assert.equal(rendered.mediaElement.options.allowRemotePlayback, true);
  });
}

test("Chromium keeps MP4 without probing native HLS", async () => {
  const event = { id: "chromium-event", has_clip: true };
  const host = {
    _findEventById: () => event,
    _media: (id, file) => `/media/${id}/${file}`,
    _isSafari: () => false,
    _supportsNativeHlsPlayback: () => {
      throw new Error("Native HLS must not be probed for an MP4 clip");
    },
  };
  const controller = new PopupMediaLoaderController(host, {
    isIOS: false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => ({ options }),
  });
  let rendered = null;
  controller.renderPopupMedia = (payload) => {
    rendered = payload;
  };

  await controller.showClip(event);

  assert.equal(
    rendered.mediaElement.options.src.includes(
      "/chromium-event/clip.mp4",
    ),
    true,
  );
});

test("Safari clips avoid camera VOD when configured padding is disabled", () => {
  const event = {
    id: "event-1",
    camera: "front_door",
    start_time: 100.8,
    end_time: 110.2,
    has_clip: true,
  };
  const controller = new PopupMediaLoaderController({
    _isSafari: () => true,
    _supportsNativeHlsPlayback: () => true,
  }, {
    isEventPrePostRollEnabled: () => false,
  });

  assert.equal(controller._resolveEventRecordingRange(event), null);
});

test("event playback uses a containing recording boundary without changing its visible range", async () => {
  const calls = [];
  const viewer = { innerHTML: "", appended: null };
  const video = {
    paused: false,
    seeking: false,
    currentSrc: "",
    src: "",
    addEventListener: () => {},
    removeEventListener: () => {},
    pause: () => {},
    play: () => Promise.resolve(),
    canPlayType: () => "probably",
  };
  const event = {
    id: "event-1",
    camera: "front_door",
    start_time: 100,
    end_time: 104,
    has_clip: true,
  };
  const host = {
    _playSeq: 0,
    _cc: () => ({ clientId: "frigate", cam: "front_door" }),
    _frigateContextForCameraName: () => ({
      clientId: "frigate",
      cam: "front_door",
    }),
    _popupInfoController: { render: () => {} },
    _popupCarouselController: { render: () => {} },
    _popupMediaControlsController: {
      initialize: () => {},
      ensurePlaybackButtons: () => {},
      showTemporarily: () => {},
      syncPlaybackButtons: () => {},
      update: () => {},
    },
    _popupRecordingScrubController: {},
    _popupLifecycleController: {
      enter: () => {},
      clearMediaCleanup: () => {},
      setMediaState: () => {},
      setMediaCleanup: () => {},
      setMediaCamera: () => {},
    },
    shadowRoot: { querySelector: () => viewer },
    _signed: async (path) => `signed:${path}`,
    _popupMediaPresentationController: { attach: () => {} },
    _scheduleRotateOverlayUpdate: () => {},
    _preparePopupPlaybackTarget: () => {},
  };
  const controller = new PopupMediaLoaderController(host, {
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: () => video,
    mountNodeIntoSlot: (slot, node) => {
      slot.appended = node;
    },
    resolveRecordingPlaybackAlignment: async (options) => {
      calls.push(["alignment", options]);
      return {
        transportStart: 95,
        startPosition: 5,
        playbackDuration: 4,
      };
    },
  });
  controller.tryRecordingSource = async (_video, source, options) => {
    calls.push(["source", source, options]);
    return true;
  };

  await controller.showEventRecording(
    event,
    { mediaType: "clip" },
    { start: 100, end: 104, durationSec: 4 },
  );

  assert.deepEqual(calls[0], [
    "alignment",
    { clientId: "frigate", cam: "front_door", start: 100, end: 104 },
  ]);
  assert.equal(
    calls.find(([kind]) => kind === "source")?.[1],
    "signed:/api/frigate/frigate/vod/front_door/start/95/end/104/index.m3u8",
  );
  assert.equal(calls.find(([kind]) => kind === "source")?.[2]?.startPosition, 5);
  assert.deepEqual(video[POPUP_MEDIA_PLAYBACK_WINDOW], {
    start: 5,
    end: 9,
  });
});

test("unavailable event clips fall back to snapshots and then clear messaging", async () => {
  const event = {
    id: "event-1",
    camera: "front_door",
    start_time: 10,
    has_clip: true,
    has_snapshot: true,
  };
  const host = {
    _media: (id, file) => `/media/${id}/${file}`,
    _mediaForCamera: (id, file, camera) =>
      `/media/${camera}/${id}/${file}`,
  };
  const controller = new PopupMediaLoaderController(host, {
    isIOS: false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => ({ options }),
  });
  const renders = [];
  controller.renderPopupMedia = (payload) => renders.push(payload);

  await controller.showClip(event, { mediaType: "alert" });
  renders[0].onMediaError();

  assert.equal(renders.length, 2);
  assert.equal(renders[1].mediaType, "alert");
  assert.match(renders[1].html, /class="snap"/);
  assert.match(
    renders[1].html,
    /Frigate reported a clip for this event, but playback could not be loaded/,
  );
  assert.deepEqual(
    {
      displayMediaType: renders[1].infoOpts.displayMediaType,
      hasClip: renders[1].infoOpts.hasClip,
      hasSnapshot: renders[1].infoOpts.hasSnapshot,
    },
    {
      displayMediaType: "snapshot",
      hasClip: false,
      hasSnapshot: true,
    },
  );

  renders[1].onMediaError();

  assert.equal(renders.length, 3);
  assert.match(renders[2].html, /class="popup-media-unavailable"/);
  assert.match(renders[2].html, /neither the clip nor snapshot/);
  assert.match(renders[2].html, /retention policy configured for this camera/);
  assert.equal(renders[2].infoOpts.hasClip, false);
  assert.equal(renders[2].infoOpts.hasSnapshot, false);
});

test("popup event URLs use the event camera media context", () => {
  const calls = [];
  const host = {
    _media: () => "/media/active/clip.mp4",
    _mediaForCamera: (id, file, camera) => {
      calls.push({ id, file, camera });
      return `/media/${camera}/${id}/${file}`;
    },
  };
  const controller = new PopupMediaLoaderController(host);

  const source = controller.buildPopupClipSrc(
    "event-2",
    "clip.mp4",
    "back_yard",
  );

  assert.deepEqual(calls, [
    { id: "event-2", file: "clip.mp4", camera: "back_yard" },
  ]);
  assert.equal(source, "/media/back_yard/event-2/clip.mp4");
});

test("showRecording signs candidates and initializes popup recording playback on success", async () => {
  const calls = [];
  const viewer = {
    innerHTML: "",
    appended: null,
    appendChild: (node) => calls.push(["appendResizeGrip", node]),
  };
  const video = {
    tagName: "VIDEO",
    paused: false,
    seeking: false,
    currentSrc: "",
    src: "",
    addEventListener: (type) => calls.push(["addEventListener", type]),
    removeEventListener: (type) => calls.push(["removeEventListener", type]),
    pause: () => calls.push(["pause"]),
    play: () => Promise.resolve(),
  };
  const host = {
    _playSeq: 0,
    _cc: () => ({ clientId: "frigate", cam: "front_door" }),
    _popupInfoController: {
      render: (_event, opts) => calls.push(["renderInfo", opts.mediaType]),
    },
    _popupCarouselController: {
      clear: () => calls.push(["clearCarousel"]),
      render: (type, id) => calls.push(["renderCarousel", type, id]),
    },
    _popupMediaControlsController: {
      initialize: (_video, type) => calls.push(["initControls", type]),
      resetWithoutVideo: () => calls.push(["resetControls"]),
      showTemporarily: () => calls.push(["showControls"]),
      ensurePlaybackButtons: (kind) =>
        calls.push(["ensurePlayback", kind]),
    },
    _popupRecordingScrubController: {
      teardown: () => calls.push(["teardownScrub"]),
      initialize: (payload) =>
        calls.push(["initScrub", payload.sourceUrl]),
      setSourceUrl: (sourceUrl) => calls.push(["setScrubSource", sourceUrl]),
    },
    _popupLifecycleController: {
      enter: () => calls.push(["enter"]),
      clearMediaCleanup: () => calls.push(["clearCleanup"]),
      setMediaState: (state) => calls.push(["setMediaState", state.mediaType]),
      setMediaCleanup: (cleanup) => {
        calls.push(["setMediaCleanup"]);
        host.registeredMediaCleanup = cleanup;
      },
    },
    shadowRoot: {
      querySelector: () => viewer,
    },
    _popupMediaPresentationController: {
      attach: (media) => {
        calls.push(["attachZoom", media]);
        return { kind: "zoom" };
      },
    },
    _signed: async (path) => `signed:${path}`,
    _scheduleRotateOverlayUpdate: () => calls.push(["scheduleRotate"]),
  };
  const controller = new PopupMediaLoaderController(host, {
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => {
      calls.push(["createVideo", options]);
      return video;
    },
    mountNodeIntoSlot: (slot, node) => {
      slot.appended = node;
    },
    createPopupViewResizeGrip: () => ({ classList: { toggle: () => {} } }),
    createPopupViewResizeController: (options) => ({
      bind: () => calls.push(["bindResize", options]),
      dispose: () => calls.push(["disposeResize"]),
    }),
  });
  let attempts = 0;
  controller.tryRecordingSource = async (_video, src) => {
    attempts += 1;
    calls.push(["trySource", src]);
    return attempts === 2;
  };

  await controller.showRecording(100, 160);

  assert.equal(viewer.appended, video);
  assert.equal(
    calls.find(([kind]) => kind === "createVideo")?.[1]?.controls,
    false,
  );
  assert.equal(
    calls.find(([kind]) => kind === "createVideo")?.[1]?.preload,
    "metadata",
  );
  assert.deepEqual(
    calls
      .filter(([kind]) => kind === "trySource")
      .map(([, source]) => source),
    [
      "signed:/api/frigate/frigate/vod/front_door/start/100/end/160/index.m3u8",
      "signed:/api/frigate/frigate/vod/front_door/start/100/end/160/master.m3u8",
    ],
  );
  assert.ok(
    calls.findIndex(([kind]) => kind === "initControls") <
      calls.findIndex(([kind]) => kind === "trySource"),
  );
  assert.equal(
    calls.some(([kind]) => kind === "enter"),
    true,
  );
  assert.equal(
    calls.some(([kind]) => kind === "trySource"),
    true,
  );
  assert.equal(
    calls.some(
      ([kind, type]) => kind === "initControls" && type === "recording",
    ),
    true,
  );
  assert.equal(
    calls.some(
      ([kind, options]) =>
        kind === "bindResize" &&
        options.media === video &&
        options.zoomController?.kind === "zoom",
    ),
    true,
  );
  assert.equal(
    calls.find(([kind]) => kind === "initScrub")?.[1],
    "",
  );
  assert.ok(
    calls.findIndex(([kind]) => kind === "initScrub") <
      calls.findIndex(([kind]) => kind === "trySource"),
  );
  assert.equal(
    calls.some(
      ([kind, sourceUrl]) =>
        kind === "setScrubSource" && String(sourceUrl).startsWith("signed:"),
    ),
    true,
  );

  host.registeredMediaCleanup();
  assert.equal(calls.some(([kind]) => kind === "disposeResize"), true);
});

test("cancelled popup recording cannot apply late controls or carousel state", async () => {
  const calls = [];
  let resolveSigned;
  const viewer = { innerHTML: "", appended: null };
  const video = {
    readyState: 0,
    paused: true,
    seeking: false,
    addEventListener: () => {},
    removeEventListener: () => {},
    pause: () => {},
    play: () => Promise.resolve(),
  };
  const host = {
    _playSeq: 0,
    _cc: () => ({ clientId: "frigate", cam: "front_door" }),
    _popupInfoController: { render: () => {} },
    _popupCarouselController: {
      clear: () => calls.push("clear-carousel"),
      render: () => calls.push("render-carousel"),
    },
    _popupMediaControlsController: {
      ensurePlaybackButtons: () => calls.push("ensure-controls"),
      initialize: () => calls.push("initialize-controls"),
      syncPlaybackButtons: () => calls.push("sync-controls"),
      update: () => calls.push("update-controls"),
      showTemporarily: () => {},
    },
    _popupRecordingScrubController: { initialize: () => {} },
    _popupLifecycleController: {
      setCompact: () => {},
      clearMediaCleanup: () => {},
      enter: () => {},
      setMediaState: () => {},
      setMediaCleanup: () => {},
    },
    shadowRoot: { querySelector: () => viewer },
    _signed: () =>
      new Promise((resolve) => {
        resolveSigned = resolve;
      }),
    _scheduleRotateOverlayUpdate: () => {},
    _preparePopupPlaybackTarget: () => calls.push("prepare-target"),
  };
  const controller = new PopupMediaLoaderController(host, {
    preferRecordingHls: () => false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: () => video,
    mountNodeIntoSlot: (slot, node) => {
      slot.appended = node;
    },
  });
  controller.tryRecordingSource = async () => {
    calls.push("try-source");
    return true;
  };

  const pending = controller.showRecording(100, 160);
  assert.deepEqual(calls.slice(0, 3), [
    "clear-carousel",
    "ensure-controls",
    "initialize-controls",
  ]);
  controller.cancelPendingLoad();
  resolveSigned("signed-source");
  await pending;

  assert.equal(calls.includes("try-source"), false);
  assert.equal(calls.includes("render-carousel"), false);
  assert.equal(calls.includes("sync-controls"), false);
  assert.equal(calls.includes("prepare-target"), false);
});

test("compact popup clears stale carousel DOM without rendering replacement data", () => {
  const carouselCalls = [];
  const viewer = {
    innerHTML: "stale media",
    style: {},
    querySelector: () => null,
  };
  const body = { scrollTop: 10 };
  const host = {
    _playSeq: 0,
    _$: (selector) => {
      if (selector === "#viewer") return viewer;
      if (selector === "#myPopup") {
        return { querySelector: () => body };
      }
      return null;
    },
    _popupInfoController: { render: () => {} },
    _popupCarouselController: {
      clear: () => carouselCalls.push("clear"),
      render: () => carouselCalls.push("render"),
    },
    _popupMediaControlsController: {
      ensurePlaybackButtons: () => {},
      resetWithoutVideo: () => {},
      showTemporarily: () => {},
    },
    _popupLifecycleController: {
      setCompact: () => {},
      clearMediaCleanup: () => {},
      enter: () => {},
      setMediaState: () => {},
      setMediaCleanup: () => {},
    },
    _scheduleRotateOverlayUpdate: () => {},
  };
  const controller = new PopupMediaLoaderController(host);

  controller.renderPopupMedia({
    playingId: "event-1",
    html: '<div class="popup-media-unavailable"></div>',
    mediaType: "alert",
    infoOpts: { compact: true, mediaType: "alert" },
  });

  assert.deepEqual(carouselCalls, ["clear"]);
  assert.equal(body.scrollTop, 0);
});

test("Card View drawer popup selects its focused presentation and clears the carousel", () => {
  const calls = [];
  const viewer = {
    innerHTML: "stale media",
    style: {},
    querySelector: () => null,
  };
  const host = {
    _playSeq: 0,
    _$: (selector) => {
      if (selector === "#viewer") return viewer;
      if (selector === "#myPopup") {
        return { querySelector: () => ({ scrollTop: 10 }) };
      }
      return null;
    },
    _popupInfoController: {
      render: (_event, options) => calls.push(["info", options.presentation]),
    },
    _popupCarouselController: {
      clear: () => calls.push(["carousel", "clear"]),
      render: () => calls.push(["carousel", "render"]),
    },
    _popupMediaControlsController: {
      ensurePlaybackButtons: () => {},
      resetWithoutVideo: () => {},
      showTemporarily: () => {},
    },
    _popupLifecycleController: {
      setPresentation: (value) => calls.push(["presentation", value]),
      presentation: () => "card-view-drawer",
      setCompact: () => {},
      clearMediaCleanup: () => {},
      enter: () => {},
      setMediaState: () => {},
      setMediaCleanup: () => {},
    },
    _scheduleRotateOverlayUpdate: () => {},
  };
  const controller = new PopupMediaLoaderController(host);

  controller.renderPopupMedia({
    playingId: "event-1",
    html: '<div class="popup-media-unavailable"></div>',
    mediaType: "alert",
    infoOpts: {
      mediaType: "alert",
      presentation: "card-view-drawer",
    },
  });

  assert.deepEqual(calls, [
    ["presentation", "card-view-drawer"],
    ["carousel", "clear"],
    ["info", "card-view-drawer"],
  ]);
});

test("Card View drawer popup resize grows its live panel without the old card ceiling", () => {
  const heightCalls = [];
  let resizeOptions = null;
  const grip = { classList: { toggle() {} } };
  const viewer = {
    appendChild() {},
    getBoundingClientRect: () => ({ width: 400, height: 225 }),
  };
  const lifecycleController = {
    presentation: () => "card-view-drawer",
    setCardViewDrawerMediaHeight: (height) => heightCalls.push(height),
  };
  const host = {
    _isCardViewPageActive: () => true,
    _popupMediaPresentationController: { attach: () => null },
    _$: (selector) =>
      selector === "#live-stage"
        ? { getBoundingClientRect: () => ({ width: 400, height: 240 }) }
        : null,
  };
  const controller = new PopupMediaLoaderController(host, {
    lifecycleController,
    isMobileDevice: () => true,
    createPopupViewResizeGrip: () => grip,
    createPopupViewResizeController: (options) => {
      resizeOptions = options;
      return { bind() {} };
    },
  });

  controller._bindViewResize({ viewer, media: { tagName: "VIDEO" } });

  assert.equal(controller._resolveAvailableViewResizeHeight(viewer), 0);
  assert.equal(resizeOptions.initialHeightRatio, 3 / 5);
  resizeOptions.onHeightChange({ height: 420, resized: true });
  resizeOptions.onHeightChange({ height: 225, resized: false });
  assert.deepEqual(heightCalls, [420, 0]);
});

test("normal popup media starts in a 16:9 stage only on mobile devices", () => {
  const viewer = { appendChild() {} };
  const media = { tagName: "VIDEO" };
  const createController = (isMobileDevice) => {
    let resizeOptions = null;
    const controller = new PopupMediaLoaderController(
      {
        _popupMediaPresentationController: { attach: () => null },
        _$: () => null,
      },
      {
        lifecycleController: { presentation: () => "" },
        isMobileDevice: () => isMobileDevice,
        createPopupViewResizeGrip: () => ({ classList: { toggle() {} } }),
        createPopupViewResizeController: (options) => {
          resizeOptions = options;
          return { bind() {} };
        },
      },
    );
    controller._bindViewResize({ viewer, media });
    return resizeOptions;
  };

  assert.equal(createController(true).initialHeightRatio, 9 / 16);
  assert.equal(createController(false).initialHeightRatio, 0);
});

test("standard popup media preserves carousel content before rendering its next state", () => {
  const carouselCalls = [];
  const viewer = {
    innerHTML: "stale media",
    style: {},
    querySelector: () => null,
  };
  const host = {
    _playSeq: 0,
    _$: (selector) => {
      if (selector === "#viewer") return viewer;
      if (selector === "#myPopup") {
        return { querySelector: () => ({ scrollTop: 10 }) };
      }
      return null;
    },
    _popupInfoController: { render: () => {} },
    _popupCarouselController: {
      clear: () => carouselCalls.push("clear"),
      render: (type, id) => carouselCalls.push(`render:${type}:${id}`),
    },
    _popupMediaControlsController: {
      ensurePlaybackButtons: () => {},
      resetWithoutVideo: () => {},
      showTemporarily: () => {},
    },
    _popupLifecycleController: {
      setCompact: () => {},
      clearMediaCleanup: () => {},
      enter: () => {},
      setMediaState: () => {},
      setMediaCleanup: () => {},
    },
    _scheduleRotateOverlayUpdate: () => {},
  };
  const controller = new PopupMediaLoaderController(host);

  controller.renderPopupMedia({
    playingId: "event-1",
    html: '<div class="popup-media-unavailable"></div>',
    mediaType: "alert",
    infoOpts: { mediaType: "alert" },
  });

  assert.deepEqual(carouselCalls, ["render:alert:event-1"]);
});

test("Safari pre-roll and post-roll keep Alert popup AirPlay-capable", async () => {
  const calls = [];
  const viewer = { innerHTML: "", appended: null };
  const video = {
    paused: false,
    seeking: false,
    currentSrc: "",
    src: "",
    addEventListener: () => {},
    removeEventListener: () => {},
    pause: () => {},
    play: () => Promise.resolve(),
    canPlayType: () => "probably",
  };
  const host = {
    _playSeq: 0,
    _cc: () => ({ clientId: "frigate", cam: "front_door" }),
    _popupInfoController: {
      render: (_event, opts) => calls.push(["info", opts]),
    },
    _popupCarouselController: {
      render: (type, id) => calls.push(["carousel", type, id]),
    },
    _popupMediaControlsController: {
      initialize: (_video, type) => calls.push(["controls", type]),
      showTemporarily: () => {},
      ensurePlaybackButtons: (type) => calls.push(["airplay", type]),
    },
    _popupRecordingScrubController: {
      initialize: () => calls.push(["scrub"]),
    },
    _popupLifecycleController: {
      enter: () => {},
      clearMediaCleanup: () => {},
      setMediaState: (state) => calls.push(["state", state]),
      setMediaCleanup: () => {},
    },
    shadowRoot: { querySelector: () => viewer },
    _signed: async (path) => {
      calls.push(["signed", path]);
      return `signed:${path}`;
    },
    _isSafari: () => true,
    _popupMediaPresentationController: { attach: () => {} },
    _scheduleRotateOverlayUpdate: () => {},
    _preparePopupPlaybackTarget: () => {},
  };
  const controller = new PopupMediaLoaderController(host, {
    isEventPrePostRollEnabled: () => true,
    preferRecordingHls: () => false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement: (options) => {
      calls.push(["video-options", options]);
      return video;
    },
    mountNodeIntoSlot: (slot, node) => {
      slot.appended = node;
    },
  });
  controller._getHlsJsCtor = () => {
    calls.push(["warm-hls"]);
    return Promise.resolve({ isSupported: () => true });
  };
  controller.tryRecordingSource = async (_video, source, options) => {
    calls.push(["try-source", source, options]);
    return true;
  };

  await controller.showClip(
    {
      id: "event-1",
      camera: "front_door",
      start_time: 100,
      end_time: 110,
      has_clip: true,
    },
    { mediaType: "alert" },
  );

  assert.equal(
    calls.some(
      ([kind, path]) =>
        kind === "signed" &&
        path.includes("/vod/front_door/start/95/end/115/index.m3u8"),
    ),
    true,
  );
  assert.equal(
    calls.find(([kind]) => kind === "video-options")?.[1]?.preload,
    "auto",
  );
  assert.equal(
    calls.find(([kind]) => kind === "video-options")?.[1]
      ?.allowRemotePlayback,
    true,
  );
  assert.ok(
    calls.findIndex(([kind]) => kind === "warm-hls") <
      calls.findIndex(([kind]) => kind === "signed"),
  );
  assert.equal(
    calls.find(([kind]) => kind === "try-source")?.[2]
      ?.hlsCtorPromise instanceof Promise,
    true,
  );
  assert.ok(
    calls.findIndex(([kind]) => kind === "carousel") <
      calls.findIndex(([kind]) => kind === "signed"),
  );
  assert.deepEqual(
    calls.find(([kind]) => kind === "state")?.[1],
    {
      mediaType: "alert",
      playing: {
        id: "event-1",
        eventRecordingStart: 95,
        eventRecordingEnd: 115,
      },
    },
  );
  assert.equal(
    calls.some(([kind, type]) => kind === "controls" && type === "alert"),
    true,
  );
  assert.equal(
    calls.some(
      ([kind, type, id]) =>
        kind === "carousel" && type === "alert" && id === "event-1",
    ),
    true,
  );
  assert.equal(calls.some(([kind]) => kind === "scrub"), false);
});

test("padded Alert playback falls back to the Frigate event clip", async () => {
  const viewer = { innerHTML: "", appended: null };
  const review = {
    id: "review-1",
    camera: "front_door",
    severity: "alert",
    data: { detections: ["event-1"], objects: ["person"] },
  };
  const createVideoElement = (options) => ({
    options,
    paused: false,
    seeking: false,
    currentSrc: "",
    src: "",
    addEventListener: () => {},
    removeEventListener: () => {},
    pause: () => {},
    play: () => Promise.resolve(),
  });
  const host = {
    _playSeq: 0,
    _cc: () => ({ clientId: "frigate", cam: "front_door" }),
    _media: (id, file) => `/media/${id}/${file}`,
    _popupInfoController: { render: () => {} },
    _popupCarouselController: { render: () => {} },
    _popupMediaControlsController: {},
    _popupRecordingScrubController: { teardown: () => {} },
    _popupLifecycleController: {
      enter: () => {},
      clearMediaCleanup: () => {},
      setMediaState: () => {},
    },
    shadowRoot: { querySelector: () => viewer },
    _signed: async (path) => path,
    _browseCollectionController: {
      findReviewForEvent: () => review,
    },
    _popupMediaPresentationController: {
      attach: () => {},
      clear: () => {},
    },
  };
  const controller = new PopupMediaLoaderController(host, {
    isEventPrePostRollEnabled: () => true,
    preferRecordingHls: () => false,
    buildVideoOptionsForView: (_view, options) => options,
    createVideoElement,
    mountNodeIntoSlot: (slot, node) => {
      slot.appended = node;
    },
  });
  controller.tryRecordingSource = async () => false;
  let fallback = null;
  controller.renderPopupMedia = (payload) => {
    fallback = payload;
  };

  await controller.showClip(
    {
      id: "event-1",
      camera: "front_door",
      start_time: 100,
      end_time: 110,
      has_clip: true,
    },
    { mediaType: "alert" },
  );

  assert.equal(fallback.mediaType, "alert");
  assert.equal(fallback.playingId, "event-1");
  assert.equal(
    fallback.mediaElement.options.src.includes("/media/event-1/clip.mp4"),
    true,
  );
  assert.deepEqual(fallback.transientNotice, {
    title: "Showing event clip",
    titleKey: "runtime.popup.eventClipFallbackTitle",
    detail: "Extended playback was unavailable.",
    detailKey: "runtime.popup.eventClipFallbackDetail",
    duration: 3500,
  });
  assert.equal(fallback.infoOpts.review, review);
});

test("event clip fallback notice is removed after its short display", () => {
  let timeoutCallback = null;
  let removed = false;
  const nodes = [];
  const createElement = (tagName) => ({
    tagName,
    attributes: new Map(),
    children: [],
    setAttribute(name, value) {
      this.attributes.set(name, value);
    },
    append(...children) {
      this.children.push(...children);
    },
    remove() {
      removed = true;
    },
  });
  const controller = new PopupMediaLoaderController({}, {
    createElement,
    setTimeout: (callback, duration) => {
      timeoutCallback = callback;
      assert.equal(duration, 3500);
      return 17;
    },
    clearTimeout: () => {},
  });
  const viewer = {
    appendChild: (node) => nodes.push(node),
  };

  controller._mountTransientNotice(viewer, {
    title: "Showing event clip",
    titleKey: "runtime.popup.eventClipFallbackTitle",
    detail: "Extended playback was unavailable.",
    detailKey: "runtime.popup.eventClipFallbackDetail",
    duration: 3500,
  });

  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].className, "popup-media-fallback-notice");
  assert.equal(nodes[0].attributes.get("role"), "status");
  assert.equal(nodes[0].children[0].textContent, "Showing event clip");
  assert.equal(
    nodes[0].children[1].textContent,
    "Extended playback was unavailable.",
  );
  timeoutCallback();
  assert.equal(removed, true);
  assert.equal(controller._transientNoticeTimer, null);
});

test("popup media loader owns recording HLS cleanup", () => {
  const host = {};
  const controller = new PopupMediaLoaderController(host);
  let destroyCount = 0;
  controller._recordingHls = {
    destroy() {
      destroyCount += 1;
    },
  };

  controller.clearRecordingTransport();
  controller.clearRecordingTransport();

  assert.equal(destroyCount, 1);
  assert.equal(controller._recordingHls, null);
});

test("Firefox recording playback prefers HLS for full-range seeking", () => {
  const controller = new PopupMediaLoaderController({
    _isFirefox: () => true,
    _isEdge: () => false,
  });

  assert.equal(controller._deps.preferRecordingHls(), true);
});

test("desktop Safari recording playback prefers HLS", () => {
  const controller = new PopupMediaLoaderController({
    _isFirefox: () => false,
    _isEdge: () => false,
    _isSafari: () => true,
  });

  assert.equal(controller._deps.preferRecordingHls(), true);
});

test("Chrome recording playback prefers HLS for timeline seeking", () => {
  const controller = new PopupMediaLoaderController({
    _isFirefox: () => false,
    _isEdge: () => false,
    _isSafari: () => false,
  });

  assert.equal(controller._deps.preferRecordingHls(), true);
});

test("HLS.js recording playback is preferred when native HLS is available", async () => {
  const listeners = new Map();
  let hlsJsLoads = 0;
  let mediaLoads = 0;
  let attachedVideo = null;
  let loadedSource = "";
  let hlsOptions = null;
  const video = {
    src: "",
    currentTime: 0,
    canPlayType: (type) =>
      type === "application/vnd.apple.mpegurl" ? "probably" : "",
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    load: () => {
      mediaLoads += 1;
      listeners.get("loadedmetadata")?.();
    },
  };
  class FakeHls {
    static Events = {
      ERROR: "error",
      MEDIA_ATTACHED: "media-attached",
    };

    static isSupported() {
      return true;
    }

    constructor(options) {
      hlsOptions = options;
      this.listeners = new Map();
    }

    on(type, listener) {
      this.listeners.set(type, listener);
    }

    attachMedia(media) {
      attachedVideo = media;
      this.listeners.get(FakeHls.Events.MEDIA_ATTACHED)?.();
    }

    loadSource(src) {
      loadedSource = src;
      listeners.get("loadedmetadata")?.();
    }

    destroy() {}
  }
  const controller = new PopupMediaLoaderController({});
  controller._getHlsJsCtor = async () => {
    hlsJsLoads += 1;
    return FakeHls;
  };

  const loaded = await controller.tryRecordingSource(
    video,
    "/api/recording/master.m3u8",
    { autoplay: false, timeoutMs: 50, startPosition: 4.5 },
  );

  assert.equal(loaded, true);
  assert.equal(attachedVideo, video);
  assert.equal(loadedSource, "/api/recording/master.m3u8");
  assert.equal(video.src, "");
  assert.equal(mediaLoads, 0);
  assert.equal(hlsJsLoads, 1);
  assert.equal(video.currentTime, 4.5);
  assert.deepEqual(hlsOptions, {
    startPosition: 4.5,
    backBufferLength: 60,
    progressive: true,
    fragLoadingTimeOut: 30_000,
    manifestLoadingTimeOut: 30_000,
    levelLoadingTimeOut: 30_000,
    lowLatencyMode: false,
    preferManagedMediaSource: true,
  });
});

test("HLS.js owns its remote request lifecycle without an outer media timeout", async () => {
  const listeners = new Map();
  const video = {
    canPlayType: () => "",
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  let resolveCtor;
  class FakeHls {
    static Events = {
      ERROR: "error",
      MEDIA_ATTACHED: "media-attached",
    };

    static isSupported() {
      return true;
    }

    constructor() {
      this.listeners = new Map();
    }

    on(type, listener) {
      this.listeners.set(type, listener);
    }

    attachMedia() {
      this.listeners.get(FakeHls.Events.MEDIA_ATTACHED)?.();
    }

    loadSource() {
      setTimeout(() => listeners.get("loadedmetadata")?.(), 15);
    }

    destroy() {}
  }
  const controller = new PopupMediaLoaderController({});
  const hlsCtorPromise = new Promise((resolve) => {
    resolveCtor = resolve;
  });
  const loadedPromise = controller.tryRecordingSource(
    video,
    "/api/frigate/frigate/vod/front/master.m3u8",
    { autoplay: false, timeoutMs: 5, hlsCtorPromise },
  );

  await new Promise((resolve) => setTimeout(resolve, 10));
  resolveCtor(FakeHls);

  assert.equal(await loadedPromise, true);
});

test("native HLS remains the fallback when HLS.js is unsupported", async () => {
  const listeners = new Map();
  let mediaLoads = 0;
  const video = {
    src: "",
    canPlayType: (type) =>
      type === "application/vnd.apple.mpegurl" ? "probably" : "",
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    load: () => {
      mediaLoads += 1;
      listeners.get("loadedmetadata")?.();
    },
  };
  const controller = new PopupMediaLoaderController({});
  controller._getHlsJsCtor = async () => ({ isSupported: () => false });

  const loaded = await controller.tryRecordingSource(
    video,
    "/api/recording/master.m3u8",
    { autoplay: false, timeoutMs: 50 },
  );

  assert.equal(loaded, true);
  assert.equal(video.src, "/api/recording/master.m3u8");
  assert.equal(mediaLoads, 1);
});

test("Catalyst plays signed HLS natively and skips HLS.js preparation", async () => {
  const listeners = new Map();
  const video = {
    canPlayType: (type) => type === "application/vnd.apple.mpegurl" ? "probably" : "",
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    load: () => listeners.get("loadedmetadata")?.(),
  };
  const controller = new PopupMediaLoaderController({ _isCatalyst: () => true });
  let loads = 0;
  controller._getHlsJsCtor = async () => {
    loads += 1;
    return { isSupported: () => true };
  };

  assert.equal(controller.prepareRecordingPlayback(), null);
  const source = "/api/frigate/fixture/vod/front/start/100/end/105/index.m3u8?authSig=test";
  assert.equal(await controller.tryRecordingSource(video, source, { autoplay: false }), true);
  assert.equal(video.src, source);
  assert.equal(loads, 0);
});

test("carousel selections preserve alert and snapshot popup media types", () => {
  const event = {
    id: "event-1",
    has_clip: true,
    has_snapshot: true,
  };
  const host = {
    _findEventById: () => event,
  };
  const controller = new PopupMediaLoaderController(host);
  const calls = [];
  controller.showClip = (selectedEvent, opts) => {
    calls.push([
      "clip",
      selectedEvent.id,
      opts.mediaType,
      opts.presentation,
    ]);
  };
  controller.showSnapshot = (selectedEvent, opts) => {
    calls.push([
      "snapshot",
      selectedEvent.id,
      opts.mediaType,
      opts.presentation,
    ]);
  };

  assert.equal(controller.showCarouselEventById("event-1", "alert"), true);
  assert.equal(
    controller.showCarouselEventById("event-1", "snapshot"),
    true,
  );
  assert.equal(
    controller.showCarouselEventById("event-1", "clip", {
      presentation: "card-view-drawer",
    }),
    true,
  );
  assert.deepEqual(calls, [
    ["clip", "event-1", "alert", undefined],
    ["snapshot", "event-1", "snapshot", undefined],
    ["clip", "event-1", "clip", "card-view-drawer"],
  ]);
});

test("popup media navigation inherits the active Card View presentation", () => {
  const event = {
    id: "event-1",
    has_clip: true,
    has_snapshot: true,
  };
  const controller = new PopupMediaLoaderController(
    { _findEventById: () => event },
    {
      lifecycleController: {
        presentation: () => "card-view-drawer",
      },
    },
  );
  let selectedOptions = null;
  controller.showSnapshot = (_event, options) => {
    selectedOptions = options;
  };

  assert.equal(
    controller.showCarouselEventById("event-1", "snapshot"),
    true,
  );
  assert.equal(selectedOptions.presentation, "card-view-drawer");
});

test("snapshot popup media attaches the shared zoom controller", () => {
  const snapshot = { id: "snapshot-image" };
  const body = { scrollTop: 12 };
  const viewer = {
    innerHTML: "",
    querySelector: (selector) => {
      if (selector === "video") return null;
      if (selector === "img.snap") return snapshot;
      return null;
    },
  };
  let zoomTarget = null;
  const host = {
    _$: (selector) => {
      if (selector === "#viewer") return viewer;
      if (selector === "#myPopup") {
        return { querySelector: () => body };
      }
      return null;
    },
    _media: (id, file) => `/media/${id}/${file}`,
    _popupMediaPresentationController: {
      attach: (media) => {
        zoomTarget = media;
      },
    },
    _scheduleRotateOverlayUpdate: () => {},
    _preparePopupPlaybackTarget: () => {},
  };
  const controller = new PopupMediaLoaderController(host);

  controller.showSnapshot({ id: "event-1" });

  assert.equal(zoomTarget, snapshot);
  assert.equal(body.scrollTop, 0);
});

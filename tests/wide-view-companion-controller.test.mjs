import { test } from "node:test";
import assert from "node:assert/strict";

import { GridMediaController } from "../src/features/grid/media.ctrl.js";
import {
  resolveWideCompanionExpansionMax,
  resolveWideCompanionExpansionTarget,
  resolveWideCompanionGridLayout,
  WideViewCompanionController,
} from "../src/features/wide-view/companion.ctrl.js";
import { WIDE_VIEW_COMPANION_STYLES } from "../src/features/wide-view/companion.styles.js";
import { WIDE_VIEW_PAGE_STYLES } from "../src/features/wide-view/page.styles.js";

const constants = {
  DAY: 86400,
  ICONS: { live: "LIVE" },
  PAGE_IDS: { wideView: "wide-view" },
  PREVIEW_ALERT_HOLD_MS: 10000,
  PREVIEW_ALERT_END_GRACE_MS: 3500,
  SLIDESHOW_REVIEW_FRESHNESS_GRACE_SEC: 10,
};

const createHost = ({ live = false, takeover = false } = {}) => {
  const calls = [];
  const grid = {
    firstElementChild: null,
    innerHTML: "",
    clientWidth: 745,
    clientHeight: 550,
    querySelector: () => ({ offsetHeight: 24 }),
    style: {
      values: {},
      setProperty(name, value) {
        this.values[name] = value;
      },
    },
  };
  const host = {
    _pageId: "wide-view",
    _viewMode: "single",
    _activeCamIdx: 0,
    get _activeCam() { return this._config.cameras[this._activeCamIdx]; },
    _activeStreamType: "mse",
    _lastLiveStreamHint: "",
    _config: {
      wide_view_live_cameras: live,
      wide_view_alert_takeover: takeover,
      cameras: [
        { entity: "camera.driveway", name: "Driveway" },
        { entity: "camera.front_door", name: "Front Door" },
      ],
    },
    _camCache: {
      "camera.driveway": { events: [1], reviews: [] },
      "camera.front_door": { events: [], reviews: [2, 3] },
    },
    _hass: {
      states: {
        "camera.driveway": { state: "recording", attributes: {} },
        "camera.front_door": { state: "recording", attributes: {} },
      },
    },
    _$: (selector) => (selector === "#wide-companion-grid" ? grid : null),
    shadowRoot: { querySelectorAll: () => [] },
    _cameraConnectionType: (entity) =>
      entity === "camera.front_door" ? "ha_direct" : "frigate_go2rtc",
    _preferredStreamType: () => "webrtc",
    _gridMediaController: { mountCameraCellMedia: () => true },
    _browseWindowLoaderController: {
      cameraAlertsCount: (entity) =>
        host._camCache[entity]?.reviews?.length || 0,
    },
    _syncSnapshotRefreshTimer: () => calls.push(["syncSnapshots"]),
    _syncToolbarButtons: () => calls.push(["syncToolbar"]),
    _slideshowPageController: {
      pause: () => calls.push(["pauseSlideshow"]),
    },
    _cameraIndexByEntity: (entity) =>
      host._config.cameras.findIndex((camera) => camera.entity === entity),
    _switchCamera: (index, options) =>
      calls.push(["switchCamera", index, options]),
    _wideViewPageController: {
      syncColHeightIfWideView: () => calls.push(["syncHeight"]),
    },
  };
  return { host, calls, grid };
};

test("Companion Cameras leave HA Direct transport selection to HA", () => {
  const { host } = createHost();
  host._activeStreamType = "grid";
  host._lastLiveStreamHint = "webrtc";
  const controller = new WideViewCompanionController(host, constants);

  assert.equal(controller.cameraLiveStreamHint("camera.front_door"), "ha");
  assert.equal(controller.cameraLiveStreamHint("camera.driveway"), "webrtc");
});

test("Catalyst Companion Cameras use HLS for configured go2rtc cameras", () => {
  const { host } = createHost();
  host._isCatalyst = () => true;
  host._shouldUseGo2RtcForEntity = () => false;
  const controller = new WideViewCompanionController(host, constants);

  assert.equal(controller.cameraLiveStreamHint("camera.driveway"), "hls");
});

test("Companion Cameras expansion covers controls and stops at 70% of live", () => {
  assert.equal(
    resolveWideCompanionExpansionMax({
      panelTop: 520,
      liveBottom: 300,
      liveHeight: 400,
    }),
    500,
  );
  assert.equal(
    resolveWideCompanionExpansionMax({
      panelTop: 520,
      liveBottom: 300,
      liveHeight: 800,
    }),
    780,
  );
  assert.equal(
    resolveWideCompanionExpansionMax({
      panelTop: 230,
      liveBottom: 300,
      liveHeight: 100,
    }),
    0,
  );
});

test("Companion Cameras automatic expansion fits content within its limit", () => {
  const twoCameraExpansion = resolveWideCompanionExpansionTarget({
    cameraCount: 2,
    width: 745,
    collapsedHeight: 100,
    maxExpansion: 500,
  });
  const twelveCameraExpansion = resolveWideCompanionExpansionTarget({
    cameraCount: 12,
    width: 745,
    collapsedHeight: 100,
    maxExpansion: 500,
  });

  assert.equal(twoCameraExpansion, 132);
  assert.ok(twelveCameraExpansion > twoCameraExpansion);
  assert.ok(twelveCameraExpansion <= 500);
  assert.equal(
    resolveWideCompanionExpansionTarget({
      cameraCount: 2,
      width: 745,
      collapsedHeight: 250,
      maxExpansion: 500,
    }),
    0,
  );
  assert.equal(
    resolveWideCompanionExpansionTarget({
      cameraCount: 12,
      width: 300,
      collapsedHeight: 20,
      maxExpansion: 100,
      metadataHeight: 200,
    }),
    100,
  );
});

test("Companion Cameras region exposes an accessible drag handle", () => {
  const { host } = createHost();
  const controller = new WideViewCompanionController(host, constants);
  const markup = controller.buildRegionMarkup();

  assert.match(markup, /data-wide-companion-resize-handle/);
  assert.match(markup, /role="separator"/);
  assert.match(markup, /aria-orientation="horizontal"/);
  assert.match(markup, /aria-controls="wide-companion-grid"/);
  assert.match(markup, /data-wide-companion-expand-button/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /data-fvc-i18n="runtime\.wideView\.companionCameras"/);
  assert.match(markup, /data-fvc-i18n-aria-label="runtime\.wideView\.resizeCompanionArea"/);
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.card \.col-left > \.wide-companion-panel\{[^}]*overflow:visible;[^}]*visibility:visible/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-surface\{[^}]*position:absolute;[^}]*inset:calc\(0px - var\(--wide-companion-expansion\)\)[^}]*padding:0 8px 4px/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-surface\{[^}]*background:transparent/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-panel\.is-expanded \.wide-companion-surface\{[^}]*background:var\(--ha-card-background,var\(--c-bg-main\)\)/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-resize-handle\{[^}]*cursor:ns-resize;[^}]*touch-action:none/,
  );
  assert.match(
    WIDE_VIEW_PAGE_STYLES,
    /\.card \.layout--wide-view \.tabs-holder\.has-open-toolbar-panel\{[^}]*z-index:30/,
  );
});

test("expanding Companion Cameras closes open browse panels", () => {
  const { host, calls } = createHost();
  const filterPanel = { style: { display: "block" } };
  const calendarPanel = { style: { display: "block" } };
  host._pageShellRegion = (region) =>
    region === "filterPanel" ? filterPanel : calendarPanel;
  const controller = new WideViewCompanionController(host, constants);
  controller._panelExpansionPanel = {
    style: { setProperty() {} },
    classList: { toggle() {} },
  };
  controller._panelExpansionHandle = { setAttribute() {} };
  controller._panelExpansionButton = { setAttribute() {} };
  controller._panelExpansionMaxPx = 100;

  controller._setPanelExpansion(50, { scheduleLayout: false });

  assert.equal(filterPanel.style.display, "none");
  assert.equal(calendarPanel.style.display, "none");
  assert.equal(
    calls.filter(([name]) => name === "syncToolbar").length,
    1,
  );

  filterPanel.style.display = "block";
  controller._setPanelExpansion(0, { scheduleLayout: false });
  assert.equal(filterPanel.style.display, "block");
});

test("Companion Cameras render every configured camera in user order", () => {
  const { host, grid } = createHost();
  const controller = new WideViewCompanionController(host, constants);

  controller.render();

  const driveway = grid.innerHTML.indexOf("camera.driveway");
  const frontDoor = grid.innerHTML.indexOf("camera.front_door");
  assert.ok(driveway >= 0);
  assert.ok(frontDoor > driveway);
  assert.match(grid.innerHTML, /data-wide-companion-camidx="0"/);
  assert.match(grid.innerHTML, /data-wide-companion-camidx="1"/);
  assert.match(grid.innerHTML, /Driveway/);
  assert.match(grid.innerHTML, /aria-label="Online"[^>]*>●<\/span>/);
  assert.match(grid.innerHTML, /data-fvc-i18n-aria-label="runtime\.live\.online"/);
  assert.match(
    grid.innerHTML,
    /wide-companion-meta-status[\s\S]*?aria-label="Online"[^>]*>●<\/span>[\s\S]*?wide-companion-meta-name[^>]*>Driveway/,
  );
  assert.doesNotMatch(grid.innerHTML, /<\/span>Online/);
  assert.doesNotMatch(grid.innerHTML, /Stream Source:/);
  assert.doesNotMatch(grid.innerHTML, /Alerts:/);
});

test("visible Companion Camera snapshots receive LCP priority", () => {
  const { host } = createHost();
  const mediaHost = {
    dataset: {
      wideCompanionMediaEntity: "camera.driveway",
      wideCompanionUseLive: "0",
    },
    innerHTML: "",
  };
  let mountOptions = null;
  host.shadowRoot.querySelectorAll = () => [mediaHost];
  host._gridMediaController.mountCameraCellMedia = (_host, options) => {
    mountOptions = options;
  };
  const controller = new WideViewCompanionController(host, constants);

  controller.mountMedia();

  assert.equal(mountOptions?.prioritizeSnapshot, true);
});

test("Companion Camera columns resize responsively within useful bounds", () => {
  const singleCameraLayout = resolveWideCompanionGridLayout({
    cameraCount: 1,
    width: 745,
    height: 550,
  });
  const twoCameraLayout = resolveWideCompanionGridLayout({
    cameraCount: 2,
    width: 745,
    height: 550,
  });
  assert.deepEqual(singleCameraLayout, twoCameraLayout);
  assert.deepEqual(singleCameraLayout, { columns: 2, cellWidth: 368.5 });
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 4,
      width: 745,
      height: 0,
    }),
    { columns: 2, cellWidth: 368.5 },
  );

  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 745,
      height: 550,
    }),
    { columns: 3, cellWidth: 243 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 510,
      height: 750,
    }),
    { columns: 2, cellWidth: 251 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 1260,
      height: 300,
    }),
    { columns: 6, cellWidth: 203.3 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 1125,
      height: 700,
      visibleHeight: 190,
      preferredColumns: 4,
    }),
    { columns: 4, cellWidth: 275.2 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 300,
      height: 740,
    }),
    { columns: 2, cellWidth: 146 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 12,
      width: 745,
      height: 100,
    }),
    { columns: 4, cellWidth: 180.2 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 5,
      width: 960,
      height: 500,
    }),
    { columns: 3, cellWidth: 314.6 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 5,
      width: 490,
      height: 700,
    }),
    { columns: 2, cellWidth: 241 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 7,
      width: 494,
      height: 657,
    }),
    { columns: 2, cellWidth: 243 },
  );
  const belowOldThreshold = resolveWideCompanionGridLayout({
    cameraCount: 7,
    width: 485,
    height: 657,
  });
  const aboveOldThreshold = resolveWideCompanionGridLayout({
    cameraCount: 7,
    width: 486,
    height: 657,
  });
  assert.deepEqual(belowOldThreshold, { columns: 2, cellWidth: 238.5 });
  assert.deepEqual(aboveOldThreshold, { columns: 2, cellWidth: 239 });
  assert.ok(
    Math.abs(
      aboveOldThreshold.cellWidth - belowOldThreshold.cellWidth,
    ) <= 0.5,
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 12,
      width: 1600,
      height: 900,
    }),
    { columns: 4, cellWidth: 394 },
  );
  assert.deepEqual(
    resolveWideCompanionGridLayout({
      cameraCount: 12,
      width: 720,
      height: 1000,
    }),
    { columns: 3, cellWidth: 234.6 },
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-grid\{display:grid;[^}]*width:100%;[^}]*justify-content:stretch;[^}]*grid-template-columns:repeat\(var\(--wide-companion-columns,2\),minmax\(0,1fr\)\);grid-auto-rows:max-content/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-media-host\{[^}]*aspect-ratio:16\/9/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-grid\{[^}]*gap:8px/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-meta\{[^}]*padding:3px 6px/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-cell\{[^}]*border-radius:calc\(var\(--fvc-border-radius,0px\) \/ 2\)/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-cell\{display:flex;[^}]*flex-direction:column;[^}]*height:max-content;[^}]*overflow:hidden/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-media-host\{position:relative;[^}]*overflow:hidden;[^}]*background:var\(--c-bg-deep\)/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-meta\{display:grid;[^}]*grid-template-areas:"status name";[^}]*background:transparent/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-meta-name\{grid-area:name;[^}]*text-overflow:ellipsis/,
  );
  assert.match(
    WIDE_VIEW_COMPANION_STYLES,
    /\.wide-companion-meta-status\{grid-area:status;[^}]*justify-self:start/,
  );
});

test("Wide View filter and calendar panels open above only when needed", () => {
  assert.match(
    WIDE_VIEW_PAGE_STYLES,
    /\.layout--wide-view :is\(\.filter-panel,\.cal-panel\)\{max-height:min\(360px,var\(--wide-toolbar-panel-space,calc\(100dvh - 24px\)\)\);box-sizing:border-box;\}/,
  );
  assert.doesNotMatch(
    WIDE_VIEW_PAGE_STYLES,
    /\.layout--wide-view :is\(\.filter-panel,\.cal-panel\)\{[^}]*(?:top:auto|bottom:calc)/,
  );
  assert.match(
    WIDE_VIEW_PAGE_STYLES,
    /\.layout--wide-view :is\(\.filter-panel,\.cal-panel\)\.wide-toolbar-panel--above\{top:auto;bottom:calc\(100% \+ 4px\);\}/,
  );
});

test("Companion Camera layout uses observed dimensions without grid reads", () => {
  const { host, grid } = createHost();
  let resizeCallback = null;
  let observed = null;
  class FakeResizeObserver {
    constructor(callback) {
      resizeCallback = callback;
    }

    observe(target) {
      observed = target;
    }

    disconnect() {}
  }
  Object.defineProperty(grid, "clientWidth", {
    get: () => {
      throw new Error("read clientWidth");
    },
  });
  Object.defineProperty(grid, "clientHeight", {
    get: () => {
      throw new Error("read clientHeight");
    },
  });
  const controller = new WideViewCompanionController(host, constants, {
    resizeObserverCtor: FakeResizeObserver,
  });

  controller.render();
  assert.equal(observed, grid);
  assert.doesNotThrow(() =>
    resizeCallback([
      { target: grid, contentRect: { width: 745, height: 550 } },
    ]),
  );
  assert.equal(grid.style.values["--wide-companion-columns"], "2");
  assert.equal(grid.style.values["--wide-companion-cell-width"], undefined);
  resizeCallback([
    { target: grid, contentRect: { width: 700, height: 550 } },
  ]);
  assert.equal(grid.style.values["--wide-companion-columns"], "2");
  assert.equal(grid.style.values["--wide-companion-cell-width"], undefined);
});

test("Companion Camera layout uses the full row at the largest fitting size", () => {
  const layout = resolveWideCompanionGridLayout({
    cameraCount: 5,
    width: 960,
    height: 1000,
  });

  assert.deepEqual(layout, { columns: 2, cellWidth: 476 });
  assert.equal(
    layout.cellWidth * layout.columns + 8 * (layout.columns - 1),
    960,
  );
  const selectedHeight =
    Math.ceil(5 / layout.columns) * (layout.cellWidth * (9 / 16) + 24) +
    8 * (Math.ceil(5 / layout.columns) - 1);
  assert.ok(selectedHeight <= 1000);

  const oneColumnHeight = 5 * (960 * (9 / 16) + 24) + 8 * 4;
  assert.ok(oneColumnHeight > 1000);
});

test("Companion Camera controller applies the resolved column count", () => {
  const { host, grid } = createHost();
  host._config.cameras = Array.from({ length: 7 }, (_, index) => ({
    entity: `camera.camera_${index + 1}`,
    name: `Camera ${index + 1}`,
  }));
  const controller = new WideViewCompanionController(host, constants);

  controller.updateLayout();

  assert.equal(grid.style.values["--wide-companion-columns"], "3");
  assert.equal(grid.style.values["--wide-companion-cell-width"], undefined);
});

test("visible snapshot companions rerender and retry snapshot loading", () => {
  const { host, calls } = createHost({ live: false });
  host._refreshSnapshotMedia = () => calls.push(["refreshSnapshots"]);
  const controller = new WideViewCompanionController(host, constants);
  controller.render = () => calls.push(["render"]);

  controller.resumeVisible();

  assert.deepEqual(calls, [["render"], ["refreshSnapshots"]]);
});

test("live companions still refresh the selected camera snapshot when resumed", () => {
  const { host, calls } = createHost({ live: true });
  host._refreshSnapshotMedia = () => calls.push(["refreshSnapshots"]);
  const controller = new WideViewCompanionController(host, constants);
  controller.render = () => calls.push(["render"]);

  controller.resumeVisible();

  assert.deepEqual(calls, [["render"], ["refreshSnapshots"]]);
});

test("Companion Camera live state is config live or active alert", () => {
  const snapshotHarness = createHost({ live: false });
  const snapshotController = new WideViewCompanionController(
    snapshotHarness.host,
    constants,
  );
  snapshotController._alertController.isCameraAlertLive = () => false;
  assert.equal(snapshotController.shouldUseLive("camera.driveway"), false);

  snapshotController._alertController.isCameraAlertLive = () => true;
  assert.equal(snapshotController.shouldUseLive("camera.driveway"), false);
  assert.equal(snapshotController.shouldUseLive("camera.front_door"), true);

  const liveHarness = createHost({ live: true });
  const liveController = new WideViewCompanionController(
    liveHarness.host,
    constants,
  );
  liveController._alertController.isCameraAlertLive = () => false;
  assert.equal(liveController.shouldUseLive("camera.driveway"), false);
  assert.equal(liveController.shouldUseLive("camera.front_door"), true);
  liveHarness.host._activeCamIdx = 1;
  assert.equal(liveController.shouldUseLive("camera.driveway"), true);
  assert.equal(liveController.shouldUseLive("camera.front_door"), false);
});

test("companions do not claim either member displayed in the main camera group", () => {
  const { host } = createHost({ live: true });
  host._cameraGroupLiveController = {
    isActive: () => !host._activeGroupMemberOverride,
    secondaryEntity: () => "camera.front_door",
  };
  const controller = new WideViewCompanionController(host, constants);
  assert.equal(controller.shouldUseLive("camera.driveway"), false);
  assert.equal(controller.shouldUseLive("camera.front_door"), false);
  host._activeGroupMemberOverride = "camera.front_door";
  assert.equal(controller.shouldUseLive("camera.driveway"), true);
  assert.equal(controller.shouldUseLive("camera.front_door"), false);
});

test("switching cameras changes only the old and new selected companion media", () => {
  const { host, grid } = createHost({ live: true });
  host._config.cameras.push({ entity: "camera.garage" });
  const mediaHosts = host._config.cameras.map(({ entity }) => ({
    dataset: { wideCompanionMediaEntity: entity }, innerHTML: "",
  }));
  host.shadowRoot.querySelectorAll = (selector) =>
    selector === ".wide-companion-media-host" ? mediaHosts : [];
  const mounts = [];
  const cleanups = [];
  host._gridMediaController.mountCameraCellMedia = (mediaHost, options) => {
    mounts.push(options);
    mediaHost.innerHTML = options.useLive ? "live" : "snapshot";
    options.gridState.cleanup.push(() => cleanups.push(options.entity));
  };
  const controller = new WideViewCompanionController(host, constants);
  controller.render();
  grid.firstElementChild = {};
  const markup = grid.innerHTML;
  assert.deepEqual(mounts.map(({ useLive }) => useLive), [false, true, true]);

  host._activeCamIdx = 1;
  controller.render();
  assert.equal(grid.innerHTML, markup);
  assert.deepEqual(mounts.slice(3).map(({ entity, useLive }) => [entity, useLive]), [
    ["camera.driveway", true], ["camera.front_door", false],
  ]);
  assert.deepEqual(cleanups, ["camera.driveway", "camera.front_door"]);
  assert.equal(mounts[0].gridState.destroyed, true);
  assert.equal(mounts[1].gridState.destroyed, true);
  assert.equal(mounts[2].gridState.destroyed, false);
  assert.deepEqual(mediaHosts.map(({ dataset }) => dataset.wideCompanionUseLive), ["1", "0", "1"]);
  controller.render();
  assert.equal(mounts.length, 5);
  controller.teardownMedia();
  assert.equal(cleanups.filter((entity) => entity === "camera.garage").length, 1);
});

test("runtime takeover defaults from config and does not revert main camera", () => {
  const { host, calls } = createHost({ takeover: false });
  host._$ = () => null;
  const controller = new WideViewCompanionController(host, constants);

  controller._handleAlertStateChange({
    entity: "camera.front_door",
    changed: true,
    allowTakeover: true,
  });
  assert.equal(calls.some(([name]) => name === "switchCamera"), false);

  assert.equal(controller.toggleAlertTakeover(), true);
  assert.equal(controller.alertTakeoverEnabled(), true);
  controller._handleAlertStateChange({
    entity: "camera.front_door",
    changed: true,
    allowTakeover: true,
  });
  assert.equal(calls.some(([name]) => name === "switchCamera"), false);

  controller._handleAlertStateChange({ expired: true, changed: false });
  assert.equal(calls.some(([name]) => name === "switchCamera"), false);
});

test("Wide View configured takeover is disabled on mobile devices", () => {
  const { host, calls } = createHost({ takeover: true });
  host._isAlertCameraTakeoverAvailable = () => false;
  host._toolbarButtonStates = () => ({ wideAlertTakeoverDisabled: false });
  const controller = new WideViewCompanionController(host, constants);

  assert.equal(controller.alertTakeoverEnabled(), false);
  assert.equal(controller.toggleAlertTakeover(), false);
  controller._handleAlertStateChange({
    entity: "camera.front_door",
    severity: "alert",
    changed: true,
    allowTakeover: true,
  });
  assert.equal(calls.some(([name]) => name === "switchCamera"), false);
});

test("Alert Camera Takeover cannot start while another toolbar mode is active", () => {
  const { host, calls } = createHost({ takeover: false });
  host._toolbarButtonStates = () => ({
    wideAlertTakeoverDisabled: true,
  });
  const controller = new WideViewCompanionController(host, constants);

  assert.equal(controller.toggleAlertTakeover(), false);
  assert.equal(controller.alertTakeoverEnabled(), false);
  assert.deepEqual(calls, [["syncToolbar"]]);
});

test("configured Alert Camera Takeover remains enabled with another mode", () => {
  const { host, calls } = createHost({ takeover: true });
  host._toolbarButtonStates = () => ({
    wideAlertTakeoverDisabled: true,
  });
  const controller = new WideViewCompanionController(host, constants);

  controller.resetAlertTakeoverDefault();

  assert.equal(controller.alertTakeoverEnabled(), true);
  assert.deepEqual(calls, [["syncToolbar"]]);
});

test("clicking a Companion Camera uses the normal manual camera switch", () => {
  const { host, calls } = createHost();
  const controller = new WideViewCompanionController(host, constants);

  controller.selectCamera(1);

  assert.deepEqual(calls.slice(-2), [
    ["pauseSlideshow"],
    [
      "switchCamera",
      1,
      { source: "manual", origin: "wide-companion-camera-select" },
    ],
  ]);
});

const createElement = (tagName) => ({
  tagName,
  style: {},
  video: { style: {} },
  dataset: {},
  children: [],
  isConnected: true,
  appendChild(child) {
    child.isConnected = true;
    this.children.push(child);
  },
  querySelector(selector) {
    return selector === "video" ? this.video : null;
  },
  remove() {
    this.isConnected = false;
  },
});

test("camera tile live mounts keep HA Direct and Frigate/go2rtc distinct", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement };
  try {
    const go2rtcCalls = [];
    const go2rtcHost = {
      _shouldUseGo2RtcForEntity: () => true,
      _go2rtcMounter: {
        tryMountWebRtc: async (_slot, _startup, options) => {
          go2rtcCalls.push(options);
          return { ok: true, engine: { destroy() {} } };
        },
      },
    };
    const go2rtcController = new GridMediaController(go2rtcHost);
    const go2rtcCell = createElement("cell");
    go2rtcController.mountCameraCellMedia(go2rtcCell, {
      entity: "camera.driveway",
      stateObj: { state: "recording", attributes: {} },
      useLive: true,
      liveStreamHint: "webrtc",
      gridState: { destroyed: false, cleanup: [] },
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(go2rtcCalls.length, 1);
    assert.deepEqual(
      {
        commit: go2rtcCalls[0].commit,
        entity: go2rtcCalls[0].entity,
        muted: go2rtcCalls[0].muted,
      },
      { commit: false, entity: "camera.driveway", muted: true },
    );
    assert.equal(go2rtcCalls[0].abortSignal instanceof AbortSignal, true);

    const hass = {
      states: {},
      callWS: async () => ({ url: "/api/hls/front/master_playlist.m3u8" }),
    };
    const haHost = {
      _hass: hass,
      _haDirectMounter: { mountTile: (target, options) => {
        assert.equal(options.entity, "camera.front_door");
        target.appendChild(createElement("slot"));
        return () => {};
      } },
      _shouldUseGo2RtcForEntity: () => false,
      _go2rtcMounter: {
        tryMountWebRtc: async () => {
          throw new Error("go2rtc must not run for HA Direct");
        },
      },
      _findVideoDeep: () => null,
    };
    const haController = new GridMediaController(haHost);
    const haCell = createElement("cell");
    haController.mountCameraCellMedia(haCell, {
      entity: "camera.front_door",
      stateObj: { state: "recording", attributes: {} },
      useLive: true,
      liveStreamHint: "webrtc",
      gridState: { destroyed: false, cleanup: [] },
    });
    assert.equal(haCell.children[0].tagName, "slot");
    assert.equal(haCell.children.length, 1);

    haHost._isCatalyst = () => true;
    const catalystCell = createElement("cell");
    haController.mountCameraCellMedia(catalystCell, {
      entity: "camera.front_door",
      stateObj: { state: "recording", attributes: {} },
      useLive: true,
      liveStreamHint: "webrtc",
      gridState: { destroyed: false, cleanup: [] },
    });
    assert.equal(catalystCell.children[0].tagName, "video");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("shared snapshot refresh includes snapshot-mode Companion Cameras", async () => {
  const previousWindow = globalThis.window;
  globalThis.window = { location: { origin: "https://example.test" } };
  try {
    let selector = "";
    let refreshedImg = null;
    const img = {
      isConnected: true,
      dataset: {},
      src: "",
      cloneNode: () => ({
        dataset: {},
        src: "",
        setAttribute() {},
        removeAttribute() {},
        decode: async () => {},
      }),
      replaceWith: (next) => {
        refreshedImg = next;
        img.isConnected = false;
      },
    };
    const mediaHost = {
      dataset: { wideCompanionMediaEntity: "camera.driveway" },
      querySelector: () => img,
    };
    const host = {
      _hass: { states: { "camera.driveway": { attributes: {} } } },
      _streamFallbackUrl: async () => "/api/camera_proxy/camera.driveway",
      shadowRoot: {
        querySelectorAll: (value) => {
          selector = value;
          return [mediaHost];
        },
      },
    };
    const controller = new GridMediaController(host);

    await controller.refreshSnapshotMedia({ cacheBustValue: 123 });

    assert.match(selector, /wide-companion-media-host/);
    assert.equal(img.src, "");
    assert.equal(
      refreshedImg.src,
      "/api/camera_proxy/camera.driveway?fvc_snapshot=123",
    );
  } finally {
    globalThis.window = previousWindow;
  }
});

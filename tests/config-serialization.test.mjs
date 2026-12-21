import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  bindThemeControlEvents,
  buildEditorConfigFromDom,
  resolveSwitchChecked,
} from "../src/helpers.js";
import {
  applyEditorPreviewDraftToCardConfig,
  createEditorPreviewDraft,
} from "../src/config/preview-mapper.js";
import {
  compactEditorConfigForYaml,
  withCardTypeForYaml,
} from "../src/config/yaml-mapper.js";
import {
  DEFAULT_CAMERA_ENTITY,
  PREFERRED_DEFAULT_CAMERA_ENTITIES,
  mergeVideoFactoryDefaults,
  normalizeCardConfig,
  normalizeRuntimeCardConfig,
  resolvePreferredDefaultCameraEntity,
  resolveRuntimeCardConfigChangePlan,
} from "../src/config/card-config.js";
import {
  normalizeCardHeight,
  normalizeCardHeightUnit,
} from "../src/features/card-style/config.js";
import {
  CARD_VIEW_VIEW_MODES,
  normalizeCardViewViewMode,
  resolveCardViewMasonrySizeHint,
} from "../src/features/card-view/config.js";
import {
  normalizeWideCustomWidth,
  normalizeWideViewWidth,
  WIDE_CUSTOM_WIDTH_DEFAULT,
  WIDE_CUSTOM_WIDTH_MAX,
  WIDE_CUSTOM_WIDTH_MIN,
} from "../src/features/wide-view/config.js";
import {
  DASHBOARD_SWIPE_NAVIGATION_MODES,
  MOBILE_PAGE_MODES,
  PAGE_IDS,
} from "../src/features/navigation/router.js";
import {
  CARD_NAME,
  DEFAULT_TITLE,
  DEFAULT_SUBTITLE,
  DEFAULT_EVENT_DAYS,
  DEFAULT_ALERTS_REVIEWS_DAYS,
  MAX_CAMERAS,
  GRID_ALERT_HOLD_OPTIONS_SECONDS,
  MOBILE_BATTERY_SAVER_POLL_SECONDS,
  REALTIME_POLL_OPTIONS_SECONDS,
  SNAPSHOT_UPDATE_OPTIONS_SECONDS,
  SLIDESHOW_ALERT_HOLD_OPTIONS_SECONDS,
  PREVIEW_ALERT_LIVE_DURATION_OPTIONS_SECONDS,
  THEME_CUSTOM_ROWS,
  THEME_DEFAULTS,
} from "../src/constants.js";
import { DISPLAY_TEXT_MAX_LENGTH } from "../src/shared/page-text.js";
import {
  CAMERA_SUSPEND_ACCESS,
  DEFAULT_CAMERA_SUSPEND_ACCESS,
} from "../src/features/live/camera-suspension-policy.js";

test("camera optical zoom round-trips through YAML and editor preview drafts", () => {
  const enabledPtz = { enabled: true, optical_zoom: true };
  const config = normalizeCardConfig({ cameras: [
    { entity: "camera.front", ptz: enabledPtz },
    { entity: "camera.back", ptz: { enabled: true, optical_zoom: false } },
  ] });
  const expected = [enabledPtz, { enabled: true }];
  const saved = compactEditorConfigForYaml(config);
  assert.deepEqual(saved.cameras.map(({ ptz }) => ptz), expected);
  const draft = createEditorPreviewDraft(config);
  const preview = applyEditorPreviewDraftToCardConfig({ baseConfig: normalizeCardConfig(saved), previewConfig: draft });
  assert.deepEqual(preview.cameras.map(({ ptz }) => ptz), expected);
});

const cardSource = fs.readFileSync(
  new URL("../src/card/FrigateViewCard.js", import.meta.url),
  "utf8",
);
const editorSource = fs.readFileSync(
  new URL("../src/editor/FrigateViewCardEditor.js", import.meta.url),
  "utf8",
);
const editorStylesSource = fs.readFileSync(
  new URL("../src/editor/styles.js", import.meta.url),
  "utf8",
);

test("new cards prefer familiar available camera entities in order", () => {
  assert.deepEqual(PREFERRED_DEFAULT_CAMERA_ENTITIES, [
    "camera.doorbell",
    "camera.front_door",
    "camera.driveway",
    "camera.garage",
    "camera.backyard",
  ]);
  assert.equal(
    resolvePreferredDefaultCameraEntity({
      states: {
        "camera.driveway": {},
        "camera.front_door": {},
        "camera.garage": {},
      },
    }),
    "camera.front_door",
  );
  assert.equal(
    resolvePreferredDefaultCameraEntity({
      states: {
        "camera.backyard": {},
        "camera.garage": {},
      },
    }),
    "camera.garage",
  );
});

test("new cards fall back to doorbell when no preferred camera exists", () => {
  assert.equal(
    resolvePreferredDefaultCameraEntity({
      states: { "camera.side_yard": {} },
    }),
    DEFAULT_CAMERA_ENTITY,
  );
  assert.equal(resolvePreferredDefaultCameraEntity(), "camera.doorbell");
});

test("new card stub uses persisted defaults instead of demo labels", () => {
  assert.match(
    cardSource,
    /static getStubConfig\(hass\) \{[\s\S]*?title: DEFAULT_TITLE,[\s\S]*?subtitle: DEFAULT_SUBTITLE,[\s\S]*?event_days: DEFAULT_EVENT_DAYS,[\s\S]*?alerts_reviews_days: DEFAULT_ALERTS_REVIEWS_DAYS,/,
  );
  assert.doesNotMatch(cardSource, /title: "Frigate Preview"/);
  assert.doesNotMatch(cardSource, /subtitle: "Compact preview"/);
  assert.equal(DEFAULT_TITLE, CARD_NAME);
  assert.equal(DEFAULT_SUBTITLE, "{Camera}");
});

test("card runtime preserves editor-backed favorite and alert hold settings", () => {
  const normalized = normalizeRuntimeCardConfig({
    cameras: ["camera.front_door"],
    favorites_mixed_cameras: false,
    slideshow_alert_hold_seconds: 20,
    grid_alert_hold_seconds: 20,
    display_logo: false,
    display_version: false,
    mobile_view_ha_navbar_bottom: true,
    mobile_view_ha_navbar_stack_tabs: true,
    mobile_view_ha_navbar_dashboard: true,
    ha_dashboard_swipe_navigation: "desktop",
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_include_other_cards: true,
    ha_dashboard_swipe_include_subviews: true,
  });

  assert.equal(normalized.favorites_mixed_cameras, false);
  assert.equal(normalized.slideshow_alert_hold_seconds, 20);
  assert.equal(normalized.grid_alert_hold_seconds, 20);
  assert.equal(normalized.display_logo, false);
  assert.equal(normalized.display_version, false);
  assert.equal(normalized.mobile_view_ha_navbar_bottom, true);
  assert.equal(normalized.mobile_view_ha_navbar_stack_tabs, true);
  assert.equal(normalized.mobile_view_ha_navbar_dashboard, true);
  assert.equal(normalized.ha_dashboard_swipe_navigation, "dashboard-wide");
  assert.equal(normalized.ha_dashboard_swipe_navigation_owner, true);
  assert.equal(normalized.ha_dashboard_swipe_include_other_cards, true);
  assert.equal(normalized.ha_dashboard_swipe_include_subviews, true);

  const setConfigStart = cardSource.indexOf("  setConfig(config) {");
  const setConfigEnd = cardSource.indexOf("  set hass(hass) {", setConfigStart);
  const setConfigSource = cardSource.slice(setConfigStart, setConfigEnd);
  assert.match(setConfigSource, /normalizeRuntimeCardConfig\(config,/);
  assert.match(setConfigSource, /resolveRuntimeCardConfigChangePlan\(/);
  assert.doesNotMatch(setConfigSource, /normalizeCameraConfig\(/);
});

test("runtime config normalization preserves legacy camera inputs and fallback", () => {
  const legacyInputs = [
    { cameras: "camera.string" },
    { cameras: { entity: "camera.object" } },
    { camera_entity: "camera.legacy_entity" },
    { camera: "camera.legacy_camera" },
    { entity: "camera.entity" },
    { entities: ["light.ignored", { entity: "camera.entities" }] },
  ];
  const expectedEntities = [
    "camera.string",
    "camera.object",
    "camera.legacy_entity",
    "camera.legacy_camera",
    "camera.entity",
    "camera.entities",
  ];

  legacyInputs.forEach((input, index) => {
    assert.equal(
      normalizeRuntimeCardConfig(input).cameras[0].entity,
      expectedEntities[index],
    );
  });

  const previousConfig = normalizeRuntimeCardConfig({
    cameras: ["camera.previous"],
  });
  assert.equal(
    normalizeRuntimeCardConfig({}, { previousConfig }).cameras[0].entity,
    "camera.previous",
  );
  assert.deepEqual(normalizeRuntimeCardConfig({}).cameras, [
    {
      entity: DEFAULT_CAMERA_ENTITY,
      name: "Doorbell",
      alerts_content: "alerts_only",
    },
  ]);
});

test("runtime config change planning remains deterministic and side-effect free", () => {
  const previousConfig = normalizeRuntimeCardConfig({
    cameras: ["camera.front"],
  });
  const nextConfig = normalizeRuntimeCardConfig({
    cameras: ["camera.back"],
    hidden_tabs: ["recordings"],
    display_source_indicator: false,
    snapshot_update_seconds: 30,
    realtime_poll_seconds: 10,
  });
  const plan = resolveRuntimeCardConfigChangePlan(
    previousConfig,
    nextConfig,
  );

  assert.equal(plan.camerasChanged, true);
  assert.equal(plan.needsEngineRemount, true);
  assert.equal(plan.hiddenTabsChanged, true);
  assert.equal(plan.displayOptionsChanged, true);
  assert.equal(plan.needsShellRerender, true);
  assert.equal(plan.snapshotUpdateChanged, true);
  assert.equal(plan.realtimePollChanged, true);
});

test("camera suspension access is global, defaults to administrators, and persists non-default policies", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front" }],
  });
  const invalid = normalizeCardConfig({
    cameras: [{ entity: "camera.front" }],
    camera_suspend_access: "unknown",
  });
  const everyone = normalizeCardConfig({
    cameras: [{ entity: "camera.front" }],
    camera_suspend_access: CAMERA_SUSPEND_ACCESS.everyone,
  });
  const disabled = normalizeCardConfig({
    cameras: [{ entity: "camera.front" }],
    camera_suspend_access: CAMERA_SUSPEND_ACCESS.disabled,
  });

  assert.equal(defaults.camera_suspend_access, DEFAULT_CAMERA_SUSPEND_ACCESS);
  assert.equal(invalid.camera_suspend_access, DEFAULT_CAMERA_SUSPEND_ACCESS);
  assert.equal(everyone.camera_suspend_access, CAMERA_SUSPEND_ACCESS.everyone);
  assert.equal(disabled.camera_suspend_access, CAMERA_SUSPEND_ACCESS.disabled);
  assert.equal(
    compactEditorConfigForYaml(defaults).camera_suspend_access,
    undefined,
  );
  assert.equal(
    compactEditorConfigForYaml(everyone).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.everyone,
  );
  assert.equal(
    compactEditorConfigForYaml(disabled).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.disabled,
  );
  assert.equal(
    createEditorPreviewDraft(everyone).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.everyone,
  );
  assert.equal(
    createEditorPreviewDraft(disabled).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.disabled,
  );
  assert.equal(
    applyEditorPreviewDraftToCardConfig({
      baseConfig: defaults,
      previewConfig: createEditorPreviewDraft(everyone),
    }).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.everyone,
  );
  assert.equal(
    applyEditorPreviewDraftToCardConfig({
      baseConfig: defaults,
      previewConfig: createEditorPreviewDraft(disabled),
    }).camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.disabled,
  );
  assert.equal(
    resolveRuntimeCardConfigChangePlan(defaults, everyone)
      .cameraSuspendAccessChanged,
    true,
  );
  assert.equal(everyone.cameras[0].camera_suspend_access, undefined);
  assert.equal(disabled.cameras[0].camera_suspend_access, undefined);
});

test("runtime video defaults merge nested options without duplicate class names", () => {
  assert.deepEqual(
    mergeVideoFactoryDefaults(
      {
        muted: true,
        style: { objectFit: "contain", background: "black" },
        dataset: { scope: "common" },
        attributes: { playsinline: "" },
        classNames: ["media", "live"],
      },
      {
        muted: false,
        style: { objectFit: "cover" },
        dataset: { view: "popup" },
        attributes: { controls: "" },
        classNames: ["live", "popup"],
      },
    ),
    {
      muted: false,
      style: { objectFit: "cover", background: "black" },
      dataset: { scope: "common", view: "popup" },
      attributes: { playsinline: "", controls: "" },
      classNames: ["media", "live", "popup"],
    },
  );
});

test("alert hold controls explain their runtime behavior", () => {
  assert.match(
    editorSource,
    /How long an alert-selected camera remains before rotation resumes/,
  );
  assert.match(
    editorSource,
    /How long an alerted tile stays highlighted/,
  );
});

test("editor range and checkbox controls use the chip primary accent", () => {
  assert.match(
    editorStylesSource,
    /input\[type="range"\],input\[type="checkbox"\]\{accent-color:var\(--c-primary, var\(--editor-primary\)\);\}/,
  );
});

test("editor switches use the same active color pair as choice chips", () => {
  assert.match(
    editorStylesSource,
    /ha-switch\{[\s\S]*?--primary-color:var\(--c-primary, var\(--editor-primary\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--state-on-color:var\(--c-primary, var\(--editor-primary\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--switch-checked-color:var\(--c-primary, var\(--editor-primary\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--switch-checked-button-color:var\(--c-primary, var\(--editor-primary\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--switch-checked-track-color:var\(--c-primary-l, var\(--editor-primary-l\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--ha-color-fill-primary-loud-resting:var\(--c-primary, var\(--editor-primary\)\);/,
  );
  assert.match(
    editorStylesSource,
    /--wa-color-brand-fill-normal:var\(--c-primary-l, var\(--editor-primary-l\)\);/,
  );
});

test("requested editor settings use the shared choice-chip control", () => {
  const fieldNames = [
    "realtime_poll_seconds",
    "snapshot_update_seconds",
    "preview_page_alert_live_duration_seconds",
    "slideshow_rotation_seconds",
    "slideshow_alert_hold_seconds",
    "grid_rotation_seconds",
    "grid_alert_hold_seconds",
    "wide_view_timeline_default_scale",
    "wide_view_width",
    "stream_height_unit",
    "camera-modal-group-layout",
    "camera-modal-light-position",
    "camera-modal-ptz-rotation",
  ];

  fieldNames.forEach((name) => {
    assert.match(editorSource, new RegExp(`name: "${name}"`));
  });
  assert.doesNotMatch(
    editorSource,
    /<ha-selector id="(?:realtime_poll_seconds|slideshow_rotation_seconds|grid_rotation_seconds|stream_height_unit)"/,
  );
  assert.doesNotMatch(
    editorSource,
    /<input id="(?:snapshot_update_seconds|preview_page_alert_live_duration_seconds|slideshow_alert_hold_seconds|grid_alert_hold_seconds)" type="range"/,
  );
  assert.match(
    editorSource,
    /id="col_left_width_pct" type="range" min="\$\{WIDE_CUSTOM_WIDTH_MIN\}" max="\$\{WIDE_CUSTOM_WIDTH_MAX\}"/,
  );
  assert.match(
    editorSource,
    /editor-choice-field--single-row" id="grid_rotation_seconds"/,
  );
  assert.match(
    editorSource,
    /editor-choice-field--single-row" id="grid_alert_hold_seconds"/,
  );
  assert.match(
    editorSource,
    /Time between camera sets when more than four cameras are included/,
  );
  assert.match(editorSource, /editor-choice-chips--detailed/);
  assert.match(editorSource, /label: "Dashboard Wide"/);
  assert.match(editorSource, /label: "Inside Card Only"/);
  assert.match(
    editorSource,
    /label: "Landing Page \+ Dashboard Pages"/,
  );
  assert.match(editorSource, /label: "None"/);
  assert.match(
    editorSource,
    /name="ha_dashboard_swipe_navigation"/,
  );
  assert.match(
    editorSource,
    /id="ha_dashboard_swipe_navigation_owner"/,
  );
  assert.match(
    editorSource,
    /Include \$\{CARD_NAME\} Cards on Other Dashboard Pages/,
  );
  assert.match(editorSource, /Swipe to Subviews/);
  assert.match(
    editorSource,
    /data-ha-dashboard-swipe-include-subviews/,
  );
  assert.match(editorSource, /<strong>Page: \$\{escapeHtml/);
  assert.match(editorStylesSource, /swipe-owner-warning strong/);
  assert.doesNotMatch(
    editorSource,
    /<ha-switch id="ha_dashboard_swipe_navigation"/,
  );
  assert.match(
    editorSource,
    /editor-choice-field--single-row" id="slideshow_rotation_seconds"/,
  );
});

test("Slideshow, Grid, and Wide View duration radios use bubble selectors", () => {
  const bubbleFields = [
    "slideshow_rotation_seconds",
    "slideshow_alert_hold_seconds",
    "grid_rotation_seconds",
    "grid_alert_hold_seconds",
    "wide_view_timeline_default_scale",
  ];

  bubbleFields.forEach((name) => {
    assert.match(
      editorSource,
      new RegExp(
        `buildEditorBubbleSelectorMarkup\\(\\{\\s*name: "${name}"`,
      ),
    );
    assert.doesNotMatch(
      editorSource,
      new RegExp(
        `buildEditorChoiceChipsMarkup\\(\\{\\s*name: "${name}"`,
      ),
    );
  });
  assert.match(
    editorSource,
    /--editor-bubble-option-count:\$\{Math\.max\(1, options\.length\)\}/,
  );
  assert.match(
    editorStylesSource,
    /grid-template-columns:repeat\(var\(--editor-bubble-option-count,3\),minmax\(0,1fr\)\)/,
  );
});

test("realtime polling offers slower choices and Battery Saver uses one minute", () => {
  assert.deepEqual(REALTIME_POLL_OPTIONS_SECONDS, [2, 5, 10, 15, 30, 60]);
  assert.equal(MOBILE_BATTERY_SAVER_POLL_SECONDS, 60);
  assert.equal(
    normalizeCardConfig({ realtime_poll_seconds: 30 }).realtime_poll_seconds,
    30,
  );
  assert.equal(
    normalizeCardConfig({ realtime_poll_seconds: 60 }).realtime_poll_seconds,
    60,
  );
  assert.match(
    editorSource,
    /Fallback interval for checking new alerts and reviews/,
  );
  assert.match(
    editorSource,
    /Checks for new alerts and reviews every 60 seconds on mobile/,
  );
  assert.match(
    editorStylesSource,
    /\.editor-bubble-selector\{width:min\(100%,560px\);grid-template-columns:repeat\(var\(--editor-bubble-option-count,3\),minmax\(0,1fr\)\);\}/,
  );
});

test("editor choice chips avoid native fieldsets while retaining group semantics", () => {
  assert.doesNotMatch(editorSource, /<fieldset\b|<legend\b/);
  assert.match(
    editorSource,
    /id="realtime_poll_seconds" role="radiogroup" aria-label="Fallback Update Check"/,
  );
  assert.match(
    editorSource,
    /aria-label="PC\/Tablet Swipe Pages"/,
  );
  assert.match(
    editorSource,
    /aria-label="Phone Swipe Pages"/,
  );
  assert.match(
    editorStylesSource,
    /\.dashboard-swipe-pages-grid\{grid-template-columns:repeat\(auto-fit,minmax\(88px,1fr\)\);align-items:stretch;gap:6px;\}/,
  );
  assert.match(
    editorStylesSource,
    /\.dashboard-swipe-pages-grid \.editor-choice-chip-body\{flex:1 1 auto;min-height:40px;padding:6px;gap:5px;font-size:11px;line-height:1\.15;\}/,
  );
  assert.doesNotMatch(editorStylesSource, /min-height:64px/);
});

test("page settings panels use clear names and the requested order", () => {
  assert.match(
    editorSource,
    /id: "cardview", title: "Card View Page", icon: ICONS\.cardView/,
  );
  assert.match(
    editorSource,
    /id: "gridview", title: "Grid Mode Settings", icon: "mdi:view-grid-outline"/,
  );
  assert.match(
    editorSource,
    /id: "mobileview", title: "Mobile View Page", icon: "mdi:cellphone"/,
  );
  assert.doesNotMatch(
    editorSource,
    /title: "Card View Page", icon: "mdi:card-outline"/,
  );

  const settingsStart = editorSource.indexOf("const settingsPanelsMarkup");
  const settingsEnd = editorSource.indexOf(
    "const configSaveReminderMarkup",
    settingsStart,
  );
  const settingsSource = editorSource.slice(settingsStart, settingsEnd);
  const wideIndex = settingsSource.indexOf('id: "wideview"');
  const cardIndex = settingsSource.indexOf('id: "cardview"');
  const mobileIndex = settingsSource.indexOf('id: "mobileview"');
  assert.ok(wideIndex >= 0 && wideIndex < cardIndex);
  assert.ok(cardIndex < mobileIndex);
});

test("Grid, Card View, and Slideshow controls explain their behavior", () => {
  assert.match(editorSource, />Enable Grid Mode<\/span>/);
  assert.match(editorSource, />Enable Card View Page<\/span>/);
  assert.match(editorSource, />Enable Slideshow Mode<\/span>/);
  assert.match(
    editorSource,
    /Makes Slideshow available\. Start or stop it with the Slideshow button\./,
  );
  assert.doesNotMatch(
    editorSource,
    /On phones, it is available when Card View is standalone or uses Video Only mode\./,
  );
  assert.match(
    editorSource,
    /Adds a 2×2 grid for at least two cameras\. Unavailable on mobile phones\./,
  );
  assert.doesNotMatch(
    editorSource,
    /Grid[^.]*available on (?:phones|mobile devices) when Card View is standalone or uses Video Only mode/,
  );
});

test("configuration helper copy is concise and action-oriented", () => {
  assert.match(
    editorSource,
    /Card needs to be set to Auto Height for this to work properly\./,
  );
  assert.match(
    editorSource,
    /Card placement \(such as Sections or Panel\) and viewport height may limit its effect\./,
  );
  assert.match(
    editorSource,
    /Adds borders to event items\. Useful when inside shadows are off\./,
  );
  assert.match(
    editorSource,
    /Sets whether alert takeover is on when Single View opens\./,
  );
  assert.doesNotMatch(
    editorSource,
    /Enable or Disable|This setting essentially|Controls whether|Sets the initial state|On =|Off =|usefull|seperate/,
  );
});

test("custom theme background rows use the requested order and defaults", () => {
  const keys = THEME_CUSTOM_ROWS.map(({ key }) => key);
  const labels = Object.fromEntries(
    THEME_CUSTOM_ROWS.map(({ key, label }) => [key, label]),
  );

  assert.equal(
    keys.indexOf("--c-bg-primary") + 1,
    keys.indexOf("--c-bg-panel"),
  );
  assert.equal(
    keys.indexOf("--c-bg-panel") + 1,
    keys.indexOf("--c-bg-tabs-holder"),
  );
  assert.equal(
    keys.indexOf("--c-bg-mobile") + 1,
    keys.indexOf("--c-bg-mobile-list"),
  );
  assert.equal(
    keys.indexOf("--c-bg-mobile-list") + 1,
    keys.indexOf("--c-bg-list"),
  );
  assert.equal(
    keys.indexOf("--c-bg-list") + 1,
    keys.indexOf("--c-bg-cam-btn"),
  );
  assert.equal(
    keys.indexOf("--c-bg-cam-btn") + 1,
    keys.indexOf("--c-text"),
  );
  assert.equal(
    labels["--c-bg-primary"],
    "Primary Background Color",
  );
  assert.equal(
    labels["--c-bg-tabs-holder"],
    "Navigation Tabs Background",
  );
  assert.equal(labels["--c-bg-mobile"], "Mobile Background Color");
  assert.equal(
    labels["--c-bg-mobile-list"],
    "Mobile List Background Color",
  );
  assert.equal(labels["--c-bg-list"], "List Background Color");
  assert.equal(
    labels["--c-bg-cam-btn"],
    "Camera Button Background Color",
  );
  assert.equal(
    THEME_DEFAULTS["--c-bg-primary"],
    "var(--primary-background-color)",
  );
  assert.equal(
    THEME_DEFAULTS["--c-bg-tabs-holder"],
    "var(--secondary-background-color)",
  );
  assert.match(
    THEME_DEFAULTS["--c-bg-mobile"],
    /--wa-color-neutral-fill-normal/,
  );
  assert.doesNotMatch(
    THEME_DEFAULTS["--c-bg-mobile"],
    /--ha-color-fill-neutral-normal-resting/,
  );
  assert.equal(
    THEME_DEFAULTS["--c-bg-mobile-list"],
    "#f0f0f0",
  );
  assert.equal(THEME_DEFAULTS["--c-bg-list"], "#f0f0f0");
  assert.equal(THEME_DEFAULTS["--c-bg-cam-btn"], "#f0f0f0");
  assert.equal(labels["--c-primary-d"], "Primary Dark Color");
  assert.equal(labels["--c-accent"], "Accent Color");
  assert.equal(labels["--c-bg-scrub"], "Scrub Bar Background");
  assert.equal(labels["--c-bg-detect"], "Detection/Motion");
  assert.equal(THEME_DEFAULTS["--c-bg-detect"], "var(--warning-color)");
});

test("custom theme mode scope uses a touch-safe three-way bubble", () => {
  ["light", "dark", "both"].forEach((scope) => {
    assert.match(editorSource, new RegExp(`value: "${scope}"`));
  });
  assert.match(editorSource, /data-theme-scope="\$\{value\}"/);
  assert.match(editorSource, /class="theme-scope-seg" role="radiogroup"/);
  assert.doesNotMatch(editorSource, /Custom Color Overrides/);
  assert.match(
    editorSource,
    /<ha-icon icon="\$\{icon\}"><\/ha-icon><span data-fvc-i18n="\$\{labelKey\}">\$\{label\}<\/span>/,
  );
  assert.match(
    editorStylesSource,
    /\.theme-scope-opt\{[^}]*touch-action:manipulation/,
  );
  assert.match(
    editorStylesSource,
    /@media \(hover:hover\)\{\.theme-scope-opt:not\(\.active\):hover/,
  );
});

test("editor documents the camera token for title and subtitle", () => {
  assert.equal(
    editorSource.match(
      /Use <code>\{camera\}<\/code> to show the active camera name\./g,
    )?.length,
    2,
  );
  assert.match(editorSource, /Grid mode shows <strong>Grid<\/strong>\./);
});

test("display labels are sanitized and limited to 24 characters", () => {
  const normalized = normalizeCardConfig({
    title: `Title\n${"x".repeat(30)}`,
    subtitle: "s".repeat(30),
    cameras: [
      { entity: "camera.front", name: `Front\u0000${"y".repeat(30)}` },
    ],
  });

  assert.equal(normalized.title.includes("\n"), false);
  assert.equal(normalized.title.length, DISPLAY_TEXT_MAX_LENGTH);
  assert.equal(normalized.subtitle.length, DISPLAY_TEXT_MAX_LENGTH);
  assert.equal(normalized.cameras[0].name.includes("\u0000"), false);
  assert.equal(normalized.cameras[0].name.length, DISPLAY_TEXT_MAX_LENGTH);
  assert.match(editorSource, /id="title"[^>]*maxlength="\$\{DISPLAY_TEXT_MAX_LENGTH\}"/);
  assert.match(editorSource, /id="subtitle"[^>]*maxlength="\$\{DISPLAY_TEXT_MAX_LENGTH\}"/);
  assert.match(editorSource, /id="title-counter"/);
  assert.match(editorSource, /id="subtitle-counter"/);
});

test("editor YAML config omits normalized default values", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.front_door",
        name: "Front Door",
        connection_type: "frigate_go2rtc",
        alerts_content: "alerts_only",
      },
    ],
    title: CARD_NAME,
    subtitle: "{Camera}",
    display_title: true,
    display_subtitle: true,
    display_logo: true,
    theme: "default",
    shadows: true,
    event_days: 5,
    alerts_reviews_days: 5,
    realtime_poll_seconds: 5,
    mobile_poll_battery_saver: false,
    event_pre_post_roll_enabled: false,
    favorites_mixed_cameras: true,
    snapshot_update_seconds: 60,
    slideshow_rotation_enabled: false,
    slideshow_rotation_seconds: 30,
    grid_mode_enabled: false,
    grid_start_in_grid_enabled: false,
    grid_live_view_enabled: true,
    grid_alert_hold_seconds: 10,
    landing_page_enabled: false,
    landing_page_live_cameras: false,
    landing_page_show_title_bars: true,
    grid_rotation_seconds: 30,
    slideshow_alert_hold_seconds: 10,
    window_hours: 120,
    stream_height: 100,
    stream_height_unit: "%",
    tight_margins: false,
    rounded_corners: true,
    outer_shadows: true,
    outer_rounded_corners: true,
    wide_view: false,
    wide_view_width: 100,
    preview_page_alert_live_duration_seconds: 10,
    wide_view_live_cameras: false,
    wide_view_alert_takeover: false,
    hidden_tabs: ["snapshot"],
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door", name: "Front Door" }],
  });
});

test("a fully normalized default config saves no redundant YAML options", () => {
  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });

  assert.deepEqual(compactEditorConfigForYaml(normalized), {
    cameras: [{ entity: "camera.front_door" }],
  });
  assert.equal(normalized.event_days, DEFAULT_EVENT_DAYS);
  assert.equal(
    normalized.alerts_reviews_days,
    DEFAULT_ALERTS_REVIEWS_DAYS,
  );
});

test("camera start audio saves independent PC/tablet and phone opt-ins", () => {
  const normalized = normalizeCardConfig({
    cameras: [
      {
        entity: "camera.muted",
        start_unmuted: false,
        start_unmuted_mobile: false,
      },
      { entity: "camera.desktop", start_unmuted: true },
      { entity: "camera.phone", start_unmuted_mobile: true },
      {
        entity: "camera.everywhere",
        start_unmuted: true,
        start_unmuted_mobile: true,
      },
    ],
  });

  assert.equal(normalized.cameras[0].start_unmuted, undefined);
  assert.equal(normalized.cameras[0].start_unmuted_mobile, undefined);
  assert.equal(normalized.cameras[1].start_unmuted, true);
  assert.equal(normalized.cameras[2].start_unmuted_mobile, true);
  assert.deepEqual(compactEditorConfigForYaml(normalized).cameras, [
    { entity: "camera.muted" },
    { entity: "camera.desktop", start_unmuted: true },
    { entity: "camera.phone", start_unmuted_mobile: true },
    {
      entity: "camera.everywhere",
      start_unmuted: true,
      start_unmuted_mobile: true,
    },
  ]);
});

test("event and Alerts/Reviews day defaults remain independent", () => {
  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    event_days: 10,
  });

  assert.equal(normalized.event_days, 10);
  assert.equal(
    normalized.alerts_reviews_days,
    DEFAULT_ALERTS_REVIEWS_DAYS,
  );
});

test("legacy event window keys normalize to event_days", () => {
  const fromDays = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    window_days: 7,
  });
  const fromHours = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    window_hours: 72,
  });

  assert.equal(fromDays.event_days, 7);
  assert.equal(fromHours.event_days, 3);
  assert.equal("window_days" in fromDays, false);
  assert.equal("window_hours" in fromHours, false);
  assert.deepEqual(compactEditorConfigForYaml(fromDays), {
    cameras: [{ entity: "camera.front_door" }],
    event_days: 7,
  });
});

test("Grid order defaults are omitted and custom order is serialized", () => {
  const cameras = [
    { entity: "camera.front" },
    { entity: "camera.back" },
    { entity: "camera.garage" },
  ];
  const defaultConfig = compactEditorConfigForYaml({
    cameras,
    grid_order: {
      mode: "default",
      included: ["camera.garage", "camera.front"],
      excluded: ["camera.back"],
    },
  });
  const customConfig = compactEditorConfigForYaml({
    cameras,
    grid_order: {
      mode: "custom",
      included: ["camera.garage", "camera.front"],
      excluded: ["camera.back"],
    },
  });

  assert.equal(defaultConfig.grid_order, undefined);
  assert.deepEqual(customConfig.grid_order, {
    mode: "custom",
    included: ["camera.garage", "camera.front"],
    excluded: ["camera.back"],
  });
});

test("Grid order participates in normalization and editor preview drafts", () => {
  const normalized = normalizeCardConfig({
    cameras: [
      {
        entity: "camera.main",
        group: { secondary_entity: "camera.secondary", layout: "stacked" },
      },
      { entity: "camera.driveway" },
    ],
    grid_order: {
      mode: "custom",
      included: ["camera.secondary", "camera.driveway"],
      excluded: ["camera.main"],
    },
  });
  const draft = createEditorPreviewDraft(normalized);

  assert.deepEqual(normalized.grid_order, {
    mode: "custom",
    included: ["camera.secondary", "camera.driveway"],
    excluded: ["camera.main"],
  });
  assert.deepEqual(draft.grid_order, normalized.grid_order);
  assert.notEqual(draft.grid_order, normalized.grid_order);
});

test("compact YAML preserves a non-default subtitle", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    subtitle: "Frigate",
  });

  assert.equal(config.subtitle, "Frigate");
});

test("compact YAML omits the camera token only when it is the subtitle default", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    title: "{camera}",
    subtitle: "{camera}",
  });

  assert.equal(config.title, "{camera}");
  assert.equal(config.subtitle, undefined);
});

test("event item borders default off and serialize only when enabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const enabled = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    borders: true,
  });

  assert.equal(defaults.borders, false);
  assert.equal(enabled.borders, true);
  assert.equal(compactEditorConfigForYaml(defaults).borders, undefined);
  assert.equal(compactEditorConfigForYaml(enabled).borders, true);
});

test("title, subtitle, logo, and version defaults normalize and hidden states serialize", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    title: CARD_NAME,
    subtitle: "{Camera}",
    display_title: false,
    display_subtitle: false,
    display_logo: false,
    display_version: false,
  });

  assert.equal(defaults.title, CARD_NAME);
  assert.equal(defaults.subtitle, "{Camera}");
  assert.equal(defaults.display_title, true);
  assert.equal(defaults.display_subtitle, true);
  assert.equal(defaults.display_logo, true);
  assert.equal(defaults.display_version, true);
  assert.deepEqual(defaults.hidden_tabs, ["snapshot"]);
  assert.deepEqual(compact, {
    cameras: [{ entity: "camera.front_door" }],
    display_title: false,
    display_subtitle: false,
    display_logo: false,
    display_version: false,
  });
});

test("display options default on and compact only disabled YAML values", () => {
  const keys = [
    "display_filter_control",
    "display_calendar_control",
    "display_source_indicator",
    "display_online_indicator",
    "display_back_button",
    "display_alert_detection_chip",
    "display_alert_detection_outline",
    "display_object_chips",
    "display_location_area_zone",
    "display_alert_count",
    "display_footer",
  ];
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const disabled = Object.fromEntries(keys.map((key) => [key, false]));
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    ...disabled,
  });

  for (const key of keys) {
    assert.equal(defaults[key], true);
    assert.equal(compact[key], false);
  }

  const draft = createEditorPreviewDraft({
    ...defaults,
    ...disabled,
  });
  const preview = applyEditorPreviewDraftToCardConfig({
    baseConfig: defaults,
    previewConfig: draft,
  });
  for (const key of keys) {
    assert.equal(draft[key], false);
    assert.equal(preview[key], false);
  }
});

test("camera configuration supports up to twelve cameras", () => {
  const cameras = Array.from({ length: MAX_CAMERAS + 2 }, (_, index) => ({
    entity: `camera.camera_${index + 1}`,
  }));
  const normalized = normalizeCardConfig({ cameras });

  assert.equal(MAX_CAMERAS, 12);
  assert.equal(normalized.cameras.length, 12);
  assert.equal(normalized.cameras.at(-1).entity, "camera.camera_12");
});

test("camera groups serialize compactly and count both physical members", () => {
  const grouped = {
    entity: "camera.doorbell_main",
    name: "Doorbell",
    group: {
      secondary_entity: "camera.doorbell_package",
      layout: "stacked",
    },
  };
  const defaults = normalizeCardConfig({ cameras: [grouped] });
  const compact = compactEditorConfigForYaml({ cameras: [grouped] });

  assert.deepEqual(defaults.cameras[0].group, grouped.group);
  assert.deepEqual(compact.cameras[0].group, grouped.group);

  const overLimit = normalizeCardConfig({
    cameras: [
      grouped,
      ...Array.from({ length: 11 }, (_, index) => ({
        entity: `camera.extra_${index}`,
      })),
    ],
  });
  assert.equal(
    overLimit.cameras.reduce(
      (count, camera) => count + (camera.group ? 2 : 1),
      0,
    ),
    MAX_CAMERAS,
  );
});

test("explicitly enabling every browse tab survives YAML compaction", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    hidden_tabs: [],
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    hidden_tabs: [],
  });
});

test("pre-roll and post-roll config defaults off and serializes when enabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    event_pre_post_roll_enabled: true,
  });

  assert.equal(defaults.event_pre_post_roll_enabled, false);
  assert.equal(compact.event_pre_post_roll_enabled, true);
});

test("Preview live view on mobile devices defaults off and serializes when enabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    preview_page_live_cameras_mobile: true,
  });

  assert.equal(defaults.preview_page_live_cameras_mobile, false);
  assert.equal(compact.preview_page_live_cameras_mobile, true);
  assert.match(editorSource, /Live Cameras on Mobile/);
  assert.match(editorSource, /id="preview_page_live_cameras_mobile"/);
});

test("favorites default to a mixed-camera tab and serialize only when disabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const defaultYaml = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    favorites_mixed_cameras: true,
  });
  const activeCameraOnlyYaml = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    favorites_mixed_cameras: false,
  });

  assert.equal(defaults.favorites_mixed_cameras, true);
  assert.equal("favorites_mixed_cameras" in defaultYaml, false);
  assert.equal(activeCameraOnlyYaml.favorites_mixed_cameras, false);
});

test("card layout controls normalize to hardened ranges and defaults", () => {
  assert.equal(normalizeCardHeight(), 100);
  assert.equal(normalizeCardHeight(null), 100);
  assert.equal(normalizeCardHeight(25), 50);
  assert.equal(normalizeCardHeight(125), 100);
  assert.equal(normalizeCardHeightUnit(), "%");
  assert.equal(normalizeCardHeightUnit("em"), "%");
  assert.equal(normalizeCardHeightUnit("px"), "%");
  assert.equal(normalizeCardHeightUnit("vh"), "dvh");
  assert.equal(normalizeCardHeightUnit("dvh"), "dvh");
  assert.equal(normalizeWideViewWidth(), 100);
  assert.equal(normalizeWideViewWidth(null), 100);
  assert.equal(normalizeWideViewWidth(50), 50);
  assert.equal(normalizeWideViewWidth("75"), 75);
  assert.equal(normalizeWideViewWidth(90), 100);
  assert.equal(normalizeWideCustomWidth(), WIDE_CUSTOM_WIDTH_DEFAULT);
  assert.equal(normalizeWideCustomWidth(10), WIDE_CUSTOM_WIDTH_MIN);
  assert.equal(normalizeWideCustomWidth("63"), 63);
  assert.equal(normalizeWideCustomWidth(90), WIDE_CUSTOM_WIDTH_MAX);
});

test("compact YAML omits new layout defaults and preserves non-defaults", () => {
  const defaults = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    stream_height: 100,
    stream_height_unit: "%",
    wide_view_width: 100,
  });
  const customized = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    stream_height: 80,
    stream_height_unit: "dvh",
    wide_view_width: 75,
  });

  assert.deepEqual(defaults, {
    cameras: [{ entity: "camera.front_door" }],
  });
  assert.equal(customized.stream_height, 80);
  assert.equal(customized.stream_height_unit, "dvh");
  assert.equal(customized.wide_view_width, 75);
});

test("custom left-column percentages normalize and remain in saved YAML", () => {
  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    wide_view_width: 75,
    col_left_width_pct: 63,
  });
  const saved = compactEditorConfigForYaml(normalized);

  assert.equal(normalized.col_left_width_pct, 63);
  assert.equal(saved.col_left_width_pct, 63);
  assert.equal("wide_view_width" in saved, false);
});

test("camera connection type defaults to go2rtc and is omitted in compact YAML", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.driveway",
        connection_type: "invalid-value",
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.driveway" }],
  });
});

test("camera connection type normalizes HA aliases to ha_direct", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.garage",
        connection_type: "home_assistant",
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [
      {
        entity: "camera.garage",
        connection_type: "ha_direct",
      },
    ],
  });
});

test("Frigate go2rtc live-stream override persists without changing camera identity", () => {
  const normalized = normalizeRuntimeCardConfig({
    cameras: [{
      entity: "camera.garage",
      frigate_go2rtc_stream: "garage_sub",
    }],
  });
  const compact = compactEditorConfigForYaml(normalized);

  assert.equal(normalized.cameras[0].entity, "camera.garage");
  assert.equal(
    normalized.cameras[0].frigate_go2rtc_stream,
    "garage_sub",
  );
  assert.deepEqual(compact.cameras, [{
    entity: "camera.garage",
    frigate_go2rtc_stream: "garage_sub",
  }]);
});

test("changing a Frigate go2rtc live stream requires only a live engine remount", () => {
  const previous = normalizeRuntimeCardConfig({
    cameras: [{ entity: "camera.garage" }],
  });
  const next = normalizeRuntimeCardConfig({
    cameras: [{
      entity: "camera.garage",
      frigate_go2rtc_stream: "garage_sub",
    }],
  });
  const plan = resolveRuntimeCardConfigChangePlan(previous, next);

  assert.equal(plan.camerasChanged, true);
  assert.equal(plan.needsEngineRemount, true);
  assert.equal(plan.needsShellRerender, false);
});

test("compact YAML discards legacy per-camera PTZ motion tuning", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.driveway",
        ptz: {
          enabled: true,
          move_mode: "RelativeMove",
          speed: 0.4,
          distance: 0.2,
          continuous_duration: 0.8,
        },
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [
      {
        entity: "camera.driveway",
        ptz: {
          enabled: true,
        },
      },
    ],
  });
});

test("compact YAML omits the default PTZ speed and internal values", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.front_door",
        ptz: {
          enabled: true,
          move_mode: "RelativeMove",
          speed: 0.5,
          distance: 0.25,
          continuous_duration: 0.75,
        },
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [
      {
        entity: "camera.front_door",
        ptz: {
          enabled: true,
        },
      },
    ],
  });
});

test("compact YAML preserves boolean PTZ enablement", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door", ptz: true }],
  });

  assert.deepEqual(config, {
    cameras: [
      {
        entity: "camera.front_door",
        ptz: { enabled: true },
      },
    ],
  });
});

test("per-camera PTZ control rotation survives normalization and compact YAML", () => {
  const normalized = normalizeCardConfig({
    cameras: [
      {
        entity: "camera.front_door",
        ptz: { enabled: true, rotation: "90" },
      },
      {
        entity: "camera.driveway",
        ptz: { enabled: true, rotation: 45 },
      },
    ],
  });
  const compact = compactEditorConfigForYaml(normalized);

  assert.deepEqual(normalized.cameras[0].ptz, {
    enabled: true,
    rotation: 90,
  });
  assert.deepEqual(compact.cameras[0].ptz, {
    enabled: true,
    rotation: 90,
  });
  assert.deepEqual(compact.cameras[1].ptz, { enabled: true });
});

test("compact YAML preserves per-camera two-way talk when enabled", () => {
  const config = compactEditorConfigForYaml({
    cameras: [
      {
        entity: "camera.front_door",
        two_way_talk: true,
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [
      {
        entity: "camera.front_door",
        two_way_talk: true,
      },
    ],
  });
});

test("custom theme YAML stores one override array with selected modes", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    theme: "custom",
    theme_custom: [
      {
        modes: ["light", "dark"],
        overrides: {
          "--c-bg-main": "#112233",
          "--unknown-theme-color": "#abcdef",
        },
      },
    ],
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    theme: "custom",
    theme_custom: [
      {
        modes: ["light", "dark"],
        overrides: { "--c-bg-main": "#112233" },
      },
    ],
  });
});

test("custom background theme colors survive config and YAML mapping", () => {
  const source = {
    cameras: [{ entity: "camera.front_door" }],
    theme: "custom",
    theme_custom: [
      {
        modes: ["dark"],
        overrides: {
          "--c-bg-primary": "#123456",
          "--c-bg-tabs-holder": "#234567",
          "--c-bg-mobile": "#654321",
          "--c-bg-mobile-list": "#345678",
          "--c-bg-list": "#456789",
          "--c-bg-cam-btn": "#56789a",
          "--c-bg-detect": "#fedcba",
          "--unknown-theme-color": "#abcdef",
        },
      },
    ],
  };

  const normalized = normalizeCardConfig(source);
  const expectedThemeCustom = [
    {
      modes: ["dark"],
      overrides: {
        "--c-bg-primary": "#123456",
        "--c-bg-tabs-holder": "#234567",
        "--c-bg-mobile": "#654321",
        "--c-bg-mobile-list": "#345678",
        "--c-bg-list": "#456789",
        "--c-bg-cam-btn": "#56789a",
        "--c-bg-detect": "#fedcba",
      },
    },
  ];
  assert.deepEqual(normalized.theme_custom, expectedThemeCustom);
  assert.deepEqual(
    createEditorPreviewDraft(normalized).theme_custom,
    expectedThemeCustom,
  );

  assert.deepEqual(
    compactEditorConfigForYaml(source),
    {
      cameras: [{ entity: "camera.front_door" }],
      theme: "custom",
      theme_custom: [
        {
          modes: ["dark"],
          overrides: {
            "--c-bg-primary": "#123456",
            "--c-bg-tabs-holder": "#234567",
            "--c-bg-mobile": "#654321",
            "--c-bg-mobile-list": "#345678",
            "--c-bg-list": "#456789",
            "--c-bg-cam-btn": "#56789a",
            "--c-bg-detect": "#fedcba",
          },
        },
      ],
    },
  );
});

test("buildEditorConfigFromDom changes theme scope without changing colors", () => {
  const customThemeButton = {
    dataset: { themeOption: "custom" },
  };
  const bothScopeButton = {
    dataset: { themeScope: "both" },
  };
  const accentInput = {
    dataset: { themeColor: "--c-accent" },
    value: "#334455",
  };
  const accentDefault = {
    checked: false,
    getAttribute: () => null,
    shadowRoot: null,
  };
  const root = {
    querySelector: (selector) => {
      if (selector === "[data-theme-option].active") {
        return customThemeButton;
      }
      if (selector === "[data-theme-scope].active") {
        return bothScopeButton;
      }
      if (selector === '[data-theme-default="--c-accent"]') {
        return accentDefault;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === "[data-theme-color]") return [accentInput];
      return [];
    },
  };
  const themeDraftCache = {
    light: {},
    dark: { "--c-accent": "#222222" },
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {
      theme: "custom",
      theme_custom: [
        {
          modes: ["dark"],
          overrides: {
            "--c-text": "#111111",
            "--c-accent": "#222222",
          },
        },
      ],
    },
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache,
    themeMode: "dark",
  });

  assert.deepEqual(result.theme_custom, [
    {
      modes: ["light", "dark"],
      overrides: {
        "--c-text": "#111111",
        "--c-accent": "#334455",
      },
    },
  ]);
  assert.deepEqual(result.theme_custom_defaults, {
    light: {},
    dark: {},
  });
});

test("a new custom theme defaults its scope to the active HA mode", () => {
  const root = {
    querySelector: (selector) =>
      selector === "[data-theme-option].active"
        ? { dataset: { themeOption: "custom" } }
        : null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: { theme: "custom" },
    cameras: [],
    themeDraftCache: { light: {}, dark: {} },
    themeMode: "dark",
  });

  assert.deepEqual(result.theme_custom, [
    { modes: ["dark"], overrides: {} },
  ]);
});

test("theme scope buttons preserve picker drafts and release touch focus", () => {
  const listeners = {};
  const makeButton = (scope) => ({
    dataset: { themeScope: scope },
    active: scope === "light",
    blurred: 0,
    classList: {
      toggle: (_name, active) => {
        buttons.find((button) => button.dataset.themeScope === scope).active =
          active;
      },
    },
    setAttribute: () => {},
    addEventListener: (name, handler) => {
      listeners[`${scope}:${name}`] = handler;
    },
    blur() {
      this.blurred += 1;
    },
  });
  const buttons = [makeButton("light"), makeButton("dark"), makeButton("both")];
  const root = {
    querySelectorAll: (selector) =>
      selector === "[data-theme-scope]" ? buttons : [],
  };
  const themeDraftCache = {
    light: { "--c-accent": "#334455" },
    dark: { "--c-accent": "#334455" },
  };
  let updates = 0;

  bindThemeControlEvents({
    root,
    update: () => {
      updates += 1;
    },
    themeDraftCache,
    resolveDefaultHex: () => "#000000",
    themeMode: "light",
  });
  listeners["both:click"]({
    preventDefault: () => {},
    stopPropagation: () => {},
    currentTarget: buttons[2],
  });

  assert.equal(buttons[0].active, false);
  assert.equal(buttons[2].active, true);
  assert.equal(buttons[2].blurred, 1);
  assert.equal(updates, 1);
  assert.deepEqual(themeDraftCache, {
    light: { "--c-accent": "#334455" },
    dark: { "--c-accent": "#334455" },
  });
});

test("theme reset preserves the enabled picker and visible reset control", () => {
  const listeners = {};
  const input = {
    disabled: false,
    value: "#334455",
  };
  const reset = {
    dataset: { themeReset: "--c-accent" },
    hidden: false,
    addEventListener: (name, handler) => {
      listeners[name] = handler;
    },
  };
  const root = {
    querySelector: (selector) =>
      selector === '[data-theme-color="--c-accent"]' ? input : null,
    querySelectorAll: (selector) =>
      selector === "[data-theme-reset]" ? [reset] : [],
  };
  const themeDraftCache = { light: {}, dark: {} };
  let updates = 0;

  bindThemeControlEvents({
    root,
    update: () => {
      updates += 1;
    },
    themeDraftCache,
    resolveDefaultHex: () => "#abcdef",
    themeMode: "light",
  });
  listeners.click({
    preventDefault: () => {},
    stopPropagation: () => {},
    currentTarget: reset,
  });

  assert.equal(input.value, "#abcdef");
  assert.equal(input.disabled, false);
  assert.equal(reset.hidden, false);
  assert.equal(themeDraftCache.light["--c-accent"], "#abcdef");
  assert.equal(updates, 1);
});

test("Use Default temporarily previews the default and restores the draft", () => {
  const listeners = {};
  const input = {
    disabled: false,
    value: "#334455",
  };
  const reset = { hidden: false };
  const toggle = {
    checked: false,
    dataset: { themeDefault: "--c-accent" },
    addEventListener: (name, handler) => {
      listeners[name] = handler;
    },
  };
  const root = {
    querySelector: (selector) => {
      if (selector === '[data-theme-color="--c-accent"]') return input;
      if (selector === '[data-theme-reset="--c-accent"]') return reset;
      return null;
    },
    querySelectorAll: (selector) =>
      selector === "[data-theme-default]" ? [toggle] : [],
  };
  const themeDraftCache = {
    light: { "--c-accent": "#334455" },
    dark: {},
  };

  bindThemeControlEvents({
    root,
    update: () => {},
    themeDraftCache,
    resolveDefaultHex: () => "#abcdef",
    themeMode: "light",
  });

  toggle.checked = true;
  listeners.change({ currentTarget: toggle });
  assert.equal(input.value, "#abcdef");
  assert.equal(input.disabled, true);
  assert.equal(reset.hidden, true);
  assert.equal(themeDraftCache.light["--c-accent"], "#334455");

  toggle.checked = false;
  listeners.change({ currentTarget: toggle });
  assert.equal(input.value, "#334455");
  assert.equal(input.disabled, false);
  assert.equal(reset.hidden, false);
});

test("custom theme defaults are omitted from the shared override array", () => {
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    theme: "custom",
    theme_custom: [
      {
        modes: ["light", "dark"],
        overrides: { "--c-accent": "#111111" },
      },
    ],
    theme_custom_defaults: {
      light: { "--c-accent": true },
      dark: { "--c-accent": true },
    },
  });

  assert.deepEqual(compact, {
    cameras: [{ entity: "camera.front_door" }],
    theme: "custom",
    theme_custom: [
      { modes: ["light", "dark"], overrides: {} },
    ],
  });
});

test("legacy custom theme maps are not migrated into the array schema", () => {
  const normalized = normalizeCardConfig({
    theme: "custom",
    theme_custom: { light: { "--c-bg-main": "#112233" } },
  });

  assert.deepEqual(normalized.theme_custom, []);
});

test("editor YAML payload always includes custom card type", () => {
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    title: "Frigate",
  });

  const withType = withCardTypeForYaml(compact);

  assert.deepEqual(withType, {
    type: "custom:frigate-view-card",
    cameras: [{ entity: "camera.front_door" }],
    title: "Frigate",
  });
});

test("editor YAML payload preserves HA grid and visibility metadata", () => {
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
  });

  const withType = withCardTypeForYaml(compact, {
    sourceConfig: {
      grid_options: { rows: "auto", columns: "full" },
      visibility: [{ condition: "user", users: ["user-id"] }],
    },
  });

  assert.deepEqual(withType, {
    type: "custom:frigate-view-card",
    cameras: [{ entity: "camera.front_door" }],
    grid_options: { rows: "auto", columns: "full" },
    visibility: [{ condition: "user", users: ["user-id"] }],
  });
});

test("buildEditorConfigFromDom prefers hiddenTabsOverride for hidden tabs", () => {
  const root = {
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
    hiddenTabsOverride: ["clips", "reviews", "invalid-tab"],
  });

  assert.deepEqual(result.hidden_tabs, ["clips", "alerts"]);
});

test("buildEditorConfigFromDom reads the pre-roll and post-roll switch", () => {
  const enabledSwitch = {
    checked: true,
    getAttribute: () => "",
    shadowRoot: null,
  };
  const root = {
    querySelector: (selector) =>
      selector === "#event_pre_post_roll_enabled" ? enabledSwitch : null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.event_pre_post_roll_enabled, true);
});

test("buildEditorConfigFromDom reads the mixed favorites switch", () => {
  const mixedFavoritesSwitch = {
    checked: false,
    getAttribute: () => null,
    shadowRoot: null,
  };
  const root = {
    querySelector: (selector) =>
      selector === "#favorites_mixed_cameras"
        ? mixedFavoritesSwitch
        : null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: { favorites_mixed_cameras: true },
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.favorites_mixed_cameras, false);
});

test("buildEditorConfigFromDom reads the global camera suspension access", () => {
  const root = {
    querySelector: (selector) =>
      selector === '[name="camera_suspend_access"]:checked'
        ? { value: CAMERA_SUSPEND_ACCESS.everyone }
        : null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {
      camera_suspend_access: CAMERA_SUSPEND_ACCESS.adminOnly,
    },
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(
    result.camera_suspend_access,
    CAMERA_SUSPEND_ACCESS.everyone,
  );
});

test("buildEditorConfigFromDom reads text and display visibility controls", () => {
  const disabledDisplayOptions = new Set([
    "#display_filter_control",
    "#display_calendar_control",
    "#display_source_indicator",
    "#display_online_indicator",
    "#display_back_button",
    "#display_alert_detection_chip",
    "#display_alert_detection_outline",
    "#display_object_chips",
    "#display_location_area_zone",
    "#display_alert_count",
    "#display_footer",
  ]);
  const root = {
    querySelector: (selector) => {
      if (selector === "#display_title") return { checked: false };
      if (selector === "#display_subtitle") return { checked: true };
      if (selector === "#display_logo") return { checked: false };
      if (selector === "#display_version") return { checked: false };
      if (disabledDisplayOptions.has(selector)) return { checked: false };
      return null;
    },
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.display_title, false);
  assert.equal(result.display_subtitle, true);
  assert.equal(result.display_logo, false);
  assert.equal(result.display_version, false);
  for (const selector of disabledDisplayOptions) {
    assert.equal(result[selector.slice(1)], false);
  }
});

test("buildEditorConfigFromDom reads standalone Card View presentation controls", () => {
  const nodes = {
    "#grid_mode_enabled": { checked: true },
    "#card_view_page_enabled": { checked: true },
    "#card_view_standalone": { checked: true },
    "#card_view_media_drawer_enabled": { checked: true },
    "#card_view_hide_camera_name": { checked: true },
    "#card_view_display_camera_dropdown": { checked: false },
    '[name="card_view_start_mode"]:checked': { value: "grid" },
    '[name="card_view_view_mode"]:checked': {
      value: CARD_VIEW_VIEW_MODES.videoOnly,
    },
  };
  const root = {
    querySelector: (selector) => nodes[selector] || null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.card_view_page_enabled, true);
  assert.equal(result.card_view_standalone, true);
  assert.equal(result.card_view_media_drawer_enabled, true);
  assert.equal(result.card_view_start_mode, "grid");
  assert.equal(result.card_view_view_mode, CARD_VIEW_VIEW_MODES.videoOnly);
  assert.equal(result.card_view_hide_camera_name, true);
  assert.equal(result.card_view_display_camera_dropdown, false);
  assert.equal("card_view_media_drawer_type" in result, false);
  assert.equal("card_view_drawer_default_open" in result, false);
  assert.equal("card_view_video_panel_only" in result, false);
});

test("buildEditorConfigFromDom reads Single and Wide page controls", () => {
  const nodes = {
    "#slideshow_rotation_enabled": { checked: true },
    "#grid_mode_enabled": { checked: true },
    "#single_view_alert_takeover": { checked: true },
    '[name="single_view_start_mode"]:checked': { value: "slideshow" },
    "#wide_view_page_enabled": { checked: true },
    "#wide_view_live_cameras": { checked: true },
    "#wide_view_alert_takeover": { checked: true },
    '[name="wide_view_start_mode"]:checked': { value: "grid" },
  };
  const root = {
    querySelector: (selector) => nodes[selector] || null,
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.single_view_alert_takeover, true);
  assert.equal(result.single_view_start_mode, "slideshow");
  assert.equal(result.wide_view_page_enabled, true);
  assert.equal(result.wide_view_live_cameras, true);
  assert.equal(result.wide_view_alert_takeover, true);
  assert.equal(result.wide_view_start_mode, "grid");
});

test("compact YAML keeps normalized hidden tabs when non-default", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    hidden_tabs: ["recordings", "reviews", "invalid-tab"],
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    hidden_tabs: ["recordings", "alerts"],
  });
});

test("preview draft carries hidden tabs and page routes", () => {
  const draft = createEditorPreviewDraft({
    cameras: [{ entity: "camera.front_door" }],
    mobile_view_page_enabled: true,
    mobile_view_rotate_to_fullscreen: false,
    mobile_view_dashboard_background: false,
    mobile_view_header_overlay: true,
    mobile_view_outer_border: true,
    mobile_view_ha_navbar_bottom: true,
    mobile_view_ha_navbar_stack_tabs: true,
    mobile_view_ha_navbar_dashboard: true,
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation:
      DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    ha_dashboard_swipe_include_other_cards: true,
    ha_dashboard_swipe_include_subviews: true,
    ha_dashboard_swipe_mouse_enabled: true,
    ha_dashboard_swipe_pages: [
      PAGE_IDS.preview,
      PAGE_IDS.singleView,
      PAGE_IDS.wideView,
    ],
    ha_dashboard_swipe_mobile_pages: [
      PAGE_IDS.preview,
      PAGE_IDS.singleView,
      PAGE_IDS.mobileView,
    ],
    preview_page_enabled: true,
    wide_view_page_enabled: true,
    hidden_tabs: ["clips", "snapshots"],
    landing_page: "preview",
    mobile_page: "single",
    snapshot_update_seconds: 75,
    event_pre_post_roll_enabled: true,
    favorites_mixed_cameras: false,
    preview_page_live_cameras_mobile: true,
    preview_page_alert_live_duration_seconds: 12,
    slideshow_alert_hold_seconds: 14,
    grid_alert_hold_seconds: 16,
    wide_view_live_cameras: true,
    wide_view_alert_takeover: true,
    single_view_alert_takeover: true,
    single_view_start_mode: "slideshow",
    wide_view_start_mode: "grid",
    wide_view_timeline_enabled: true,
    wide_view_timeline_default_open: true,
    wide_view_timeline_default_scale: 24,
    card_view_page_enabled: true,
    card_view_standalone: true,
    card_view_media_drawer_enabled: true,
    card_view_start_mode: "grid",
    card_view_view_mode: CARD_VIEW_VIEW_MODES.videoOnly,
    card_view_hide_camera_name: true,
    card_view_display_camera_dropdown: false,
    display_title: false,
    display_subtitle: true,
    display_logo: false,
    display_version: false,
  });

  assert.equal(draft.mobile_view_page_enabled, true);
  assert.equal(draft.mobile_view_rotate_to_fullscreen, false);
  assert.equal(draft.mobile_view_dashboard_background, false);
  assert.equal(draft.mobile_view_header_overlay, true);
  assert.equal(draft.mobile_view_outer_border, true);
  assert.equal(draft.mobile_view_ha_navbar_bottom, true);
  assert.equal(draft.mobile_view_ha_navbar_stack_tabs, true);
  assert.equal(draft.mobile_view_ha_navbar_dashboard, true);
  assert.equal(draft.ha_dashboard_swipe_navigation_owner, true);
  assert.equal(
    draft.ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
  );
  assert.equal(draft.ha_dashboard_swipe_include_other_cards, true);
  assert.equal(draft.ha_dashboard_swipe_include_subviews, true);
  assert.equal(draft.ha_dashboard_swipe_mouse_enabled, true);
  assert.deepEqual(draft.ha_dashboard_swipe_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.wideView,
  ]);
  assert.deepEqual(draft.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.mobileView,
  ]);
  assert.deepEqual(draft.hidden_tabs, ["clips", "snapshots"]);
  assert.equal(draft.landing_page, "preview");
  assert.equal(draft.mobile_page, "single");
  assert.equal(draft.snapshot_update_seconds, 75);
  assert.equal(draft.event_pre_post_roll_enabled, true);
  assert.equal(draft.favorites_mixed_cameras, false);
  assert.equal(draft.preview_page_live_cameras_mobile, true);
  assert.equal(draft.preview_page_alert_live_duration_seconds, 12);
  assert.equal(draft.slideshow_alert_hold_seconds, 14);
  assert.equal(draft.grid_alert_hold_seconds, 16);
  assert.equal(draft.wide_view_live_cameras, true);
  assert.equal(draft.wide_view_alert_takeover, true);
  assert.equal(draft.single_view_alert_takeover, true);
  assert.equal(draft.single_view_start_mode, "slideshow");
  assert.equal(draft.wide_view_start_mode, "grid");
  assert.equal(draft.wide_view_timeline_enabled, true);
  assert.equal(draft.wide_view_timeline_default_open, true);
  assert.equal(draft.wide_view_timeline_default_scale, 24);
  assert.equal(draft.card_view_media_drawer_enabled, true);
  assert.equal(draft.card_view_start_mode, "grid");
  assert.equal(draft.card_view_view_mode, CARD_VIEW_VIEW_MODES.videoOnly);
  assert.equal(draft.card_view_hide_camera_name, true);
  assert.equal(draft.card_view_display_camera_dropdown, false);
  assert.equal(draft.display_title, false);
  assert.equal(draft.display_subtitle, true);
  assert.equal(draft.display_logo, false);
  assert.equal(draft.display_version, false);

  const previewConfig = applyEditorPreviewDraftToCardConfig({
    baseConfig: {},
    previewConfig: draft,
  });
  assert.equal(previewConfig.mobile_view_dashboard_background, false);
  assert.equal(previewConfig.mobile_view_header_overlay, true);
  assert.equal(previewConfig.mobile_view_ha_navbar_bottom, true);
  assert.equal(previewConfig.mobile_view_ha_navbar_stack_tabs, true);
  assert.equal(previewConfig.mobile_view_ha_navbar_dashboard, true);
  assert.equal(previewConfig.ha_dashboard_swipe_navigation_owner, true);
  assert.equal(
    previewConfig.ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
  );
  assert.equal(previewConfig.ha_dashboard_swipe_include_other_cards, true);
  assert.equal(previewConfig.ha_dashboard_swipe_include_subviews, true);
  assert.equal(previewConfig.ha_dashboard_swipe_mouse_enabled, true);
  assert.equal(previewConfig.display_version, false);
  assert.equal(previewConfig.single_view_alert_takeover, true);
  assert.equal(previewConfig.single_view_start_mode, "slideshow");
  assert.equal(previewConfig.wide_view_start_mode, "grid");
  assert.equal(previewConfig.card_view_media_drawer_enabled, true);
  assert.equal(previewConfig.card_view_start_mode, "grid");
  assert.equal(
    previewConfig.card_view_view_mode,
    CARD_VIEW_VIEW_MODES.videoOnly,
  );
  assert.equal(previewConfig.card_view_hide_camera_name, true);
  assert.equal(previewConfig.card_view_display_camera_dropdown, false);
  assert.equal("card_view_media_drawer_type" in previewConfig, false);
  assert.equal("card_view_drawer_default_open" in previewConfig, false);
  assert.equal("card_view_video_panel_only" in previewConfig, false);
  assert.deepEqual(previewConfig.ha_dashboard_swipe_pages, [
    PAGE_IDS.cardView,
  ]);
  assert.deepEqual(previewConfig.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.cardView,
  ]);
});

test("editor previews apply content and styling from the same draft", () => {
  const previewConfig = applyEditorPreviewDraftToCardConfig({
    baseConfig: {
      title: "Saved title",
      realtime_poll_seconds: 5,
      theme: "default",
      rounded_corners: true,
    },
    previewConfig: {
      title: "Unsaved title",
      realtime_poll_seconds: 60,
      theme: "custom",
      theme_custom: { light: { "--c-primary": "#112233" } },
      theme_custom_defaults: { light: {} },
      rounded_corners: false,
      stream_height: 80,
      stream_height_unit: "px",
      wide_view_width: 75,
      col_left_width_pct: 62,
    },
  });

  assert.equal(previewConfig.title, "Unsaved title");
  assert.equal(previewConfig.realtime_poll_seconds, 60);
  assert.equal(previewConfig.theme, "custom");
  assert.equal(previewConfig.rounded_corners, false);
  assert.equal(previewConfig.stream_height, 80);
  assert.equal(previewConfig.wide_view_width, 75);
  assert.equal(previewConfig.col_left_width_pct, 62);
});

test("compact YAML defaults duration values that are not chip choices", () => {
  const source = {
    cameras: [{ entity: "camera.front_door" }],
    snapshot_update_seconds: 90,
    preview_page_alert_live_duration_seconds: 18,
    slideshow_alert_hold_seconds: 22,
    grid_alert_hold_seconds: 26,
  };
  const normalized = normalizeCardConfig(source);
  const config = compactEditorConfigForYaml(source);

  assert.equal(normalized.snapshot_update_seconds, 60);
  assert.equal(normalized.preview_page_alert_live_duration_seconds, 10);
  assert.equal(normalized.slideshow_alert_hold_seconds, 10);
  assert.equal(normalized.grid_alert_hold_seconds, 10);
  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
  });
});

test("compact YAML preserves Wide View Companion Camera settings", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    wide_view_page_enabled: true,
    wide_view_live_cameras: true,
    wide_view_alert_takeover: true,
  });

  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    wide_view_page_enabled: true,
    wide_view_live_cameras: true,
    wide_view_alert_takeover: true,
  });
});

test("Wide View Timeline settings default off and serialize when enabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const defaultYaml = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    wide_view_timeline_enabled: false,
    wide_view_timeline_default_open: false,
    wide_view_timeline_default_scale: 12,
  });
  const configuredYaml = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    wide_view_timeline_enabled: true,
    wide_view_timeline_default_open: true,
    wide_view_timeline_default_scale: 6,
  });

  assert.equal(defaults.wide_view_timeline_enabled, false);
  assert.equal(defaults.wide_view_timeline_default_open, false);
  assert.equal(defaults.wide_view_timeline_default_scale, 12);
  assert.deepEqual(defaultYaml, {
    cameras: [{ entity: "camera.front_door" }],
  });
  assert.deepEqual(configuredYaml, {
    cameras: [{ entity: "camera.front_door" }],
    wide_view_timeline_enabled: true,
    wide_view_timeline_default_open: true,
    wide_view_timeline_default_scale: 6,
  });
});

test("Timeline time range editor uses radio inputs", () => {
  assert.match(
    editorSource,
    /name: "wide_view_timeline_default_scale"/,
  );
  assert.doesNotMatch(
    editorSource,
    /<ha-selector id="wide_view_timeline_default_scale"/,
  );

  const selected = { value: "24" };
  const root = {
    querySelector: (selector) =>
      selector ===
      '[name="wide_view_timeline_default_scale"]:checked'
        ? selected
        : null,
    querySelectorAll: () => [],
  };
  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.wide_view_timeline_default_scale, 24);
});

test("choice-chip config fields read their checked native radio values", () => {
  const selectedValues = new Map([
    ['[name="realtime_poll_seconds"]:checked', "15"],
    ['[name="snapshot_update_seconds"]:checked', "2"],
    ['[name="slideshow_rotation_seconds"]:checked', "60"],
    ['[name="slideshow_alert_hold_seconds"]:checked', "120"],
    ['[name="grid_rotation_seconds"]:checked', "60"],
    ['[name="grid_alert_hold_seconds"]:checked', "60"],
    [
      '[name="preview_page_alert_live_duration_seconds"]:checked',
      "120",
    ],
    ['[name="wide_view_timeline_default_scale"]:checked', "24"],
    ['[name="wide_view_width"]:checked', "75"],
    ['[name="stream_height_unit"]:checked', "dvh"],
  ]);
  const root = {
    querySelector: (selector) => {
      if (selectedValues.has(selector)) {
        return { value: selectedValues.get(selector) };
      }
      if (selector === "#stream_height") return { value: "80" };
      return null;
    },
    querySelectorAll: () => [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(result.realtime_poll_seconds, 15);
  assert.equal(result.snapshot_update_seconds, 2);
  assert.equal(result.slideshow_rotation_seconds, 60);
  assert.equal(result.slideshow_alert_hold_seconds, 120);
  assert.equal(result.grid_rotation_seconds, 60);
  assert.equal(result.grid_alert_hold_seconds, 60);
  assert.equal(result.preview_page_alert_live_duration_seconds, 120);
  assert.equal(result.wide_view_timeline_default_scale, 24);
  assert.equal(result.wide_view_width, 75);
  assert.equal(result.stream_height, 80);
  assert.equal(result.stream_height_unit, "dvh");
});

test("Custom Wide View width reads its slider and presets clear it", () => {
  const build = ({ selectedWidth, sliderValue, baseConfig }) => {
    const root = {
      querySelector: (selector) => {
        if (selector === '[name="wide_view_width"]:checked') {
          return { value: selectedWidth };
        }
        if (selector === "#col_left_width_pct") {
          return sliderValue === undefined ? null : { value: sliderValue };
        }
        return null;
      },
      querySelectorAll: () => [],
    };
    return buildEditorConfigFromDom({
      root,
      baseConfig,
      cameras: [{ entity: "camera.front_door" }],
      themeDraftCache: {},
    });
  };

  const custom = build({
    selectedWidth: "custom",
    sliderValue: "67",
    baseConfig: { wide_view_width: 75 },
  });
  const preset = build({
    selectedWidth: "50",
    baseConfig: { wide_view_width: 75, col_left_width_pct: 67 },
  });

  assert.equal(custom.col_left_width_pct, 67);
  assert.equal(compactEditorConfigForYaml(custom).col_left_width_pct, 67);
  assert.equal("wide_view_width" in compactEditorConfigForYaml(custom), false);
  assert.equal(preset.wide_view_width, 50);
  assert.equal("col_left_width_pct" in preset, false);
});

test("new duration chip choices normalize and remain compact YAML values", () => {
  assert.deepEqual(SNAPSHOT_UPDATE_OPTIONS_SECONDS, [2, 5, 10, 20, 30, 60, 120, 300]);
  assert.deepEqual(SLIDESHOW_ALERT_HOLD_OPTIONS_SECONDS, [10, 20, 30, 60, 120]);
  assert.deepEqual(GRID_ALERT_HOLD_OPTIONS_SECONDS, [10, 20, 30, 60]);
  assert.deepEqual(PREVIEW_ALERT_LIVE_DURATION_OPTIONS_SECONDS, [5, 10, 20, 30, 60, 120]);

  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    snapshot_update_seconds: 2,
    slideshow_alert_hold_seconds: 120,
    grid_alert_hold_seconds: 60,
    preview_page_alert_live_duration_seconds: 120,
  });
  const compact = compactEditorConfigForYaml(normalized);

  assert.equal(normalized.snapshot_update_seconds, 2);
  assert.equal(normalized.slideshow_alert_hold_seconds, 120);
  assert.equal(normalized.grid_alert_hold_seconds, 60);
  assert.equal(normalized.preview_page_alert_live_duration_seconds, 120);
  assert.equal(compact.snapshot_update_seconds, 2);
  assert.equal(compact.slideshow_alert_hold_seconds, 120);
  assert.equal(compact.grid_alert_hold_seconds, 60);
  assert.equal(compact.preview_page_alert_live_duration_seconds, 120);
});

test("Card View settings normalize and serialize only when enabled", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    card_view_page_enabled: true,
    card_view_alert_takeover: true,
    card_view_drawer_default_open: false,
    card_view_media_drawer_enabled: true,
    card_view_media_drawer_type: "snapshot",
    card_view_start_mode: "grid",
    card_view_video_panel_only: true,
    card_view_hide_camera_name: true,
    card_view_display_camera_dropdown: true,
    landing_page: "card-view",
  });

  assert.equal(defaults.card_view_page_enabled, false);
  assert.equal(defaults.card_view_alert_takeover, false);
  assert.equal(defaults.card_view_standalone, false);
  assert.equal(defaults.card_view_media_drawer_enabled, true);
  assert.equal(defaults.card_view_start_mode, "live");
  assert.equal(
    defaults.card_view_view_mode,
    CARD_VIEW_VIEW_MODES.bottomPanelOpen,
  );
  assert.equal(defaults.card_view_hide_camera_name, true);
  assert.equal(defaults.card_view_display_camera_dropdown, true);
  assert.equal("card_view_drawer_default_open" in defaults, false);
  assert.equal("card_view_media_drawer_type" in defaults, false);
  assert.equal("card_view_video_panel_only" in defaults, false);
  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    card_view_page_enabled: true,
    card_view_alert_takeover: true,
    card_view_start_mode: "grid",
    card_view_view_mode: CARD_VIEW_VIEW_MODES.videoOnly,
    landing_page: "card-view",
  });
  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      card_view_media_drawer_enabled: false,
      card_view_hide_camera_name: false,
      card_view_display_camera_dropdown: false,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      card_view_media_drawer_enabled: false,
      card_view_hide_camera_name: false,
      card_view_display_camera_dropdown: false,
    },
  );
  assert.equal(
    createEditorPreviewDraft(defaults).card_view_view_mode,
    CARD_VIEW_VIEW_MODES.bottomPanelOpen,
  );
  assert.equal(createEditorPreviewDraft(defaults).card_view_start_mode, "live");
  assert.equal(
    createEditorPreviewDraft(defaults).card_view_display_camera_dropdown,
    true,
  );
});

test("page start modes persist independently of the inert legacy Grid startup key", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  assert.equal(defaults.single_view_alert_takeover, false);
  assert.equal(defaults.single_view_start_mode, "live");
  assert.equal(defaults.wide_view_start_mode, "live");

  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    grid_start_in_grid_enabled: true,
    slideshow_rotation_enabled: true,
    single_view_alert_takeover: true,
    single_view_start_mode: "live",
    wide_view_start_mode: "slideshow",
    card_view_start_mode: "live",
  });
  assert.equal(normalized.single_view_start_mode, "live");
  assert.equal(normalized.wide_view_start_mode, "slideshow");
  assert.equal(normalized.card_view_start_mode, "live");

  const compact = compactEditorConfigForYaml(normalized);
  assert.equal(compact.single_view_alert_takeover, true);
  assert.equal(compact.single_view_start_mode, undefined);
  assert.equal(compact.wide_view_start_mode, "slideshow");
  assert.equal(compact.card_view_start_mode, undefined);
  assert.equal(compact.grid_start_in_grid_enabled, true);
});

test("disabling Grid or Slideshow resets only matching page start modes", () => {
  const withoutGrid = normalizeCardConfig({
    cameras: [
      { entity: "camera.front_door" },
      { entity: "camera.back_door" },
    ],
    grid_mode_enabled: false,
    slideshow_rotation_enabled: true,
    single_view_start_mode: "grid",
    wide_view_start_mode: "slideshow",
    card_view_start_mode: "grid",
  });
  assert.equal(withoutGrid.single_view_start_mode, "live");
  assert.equal(withoutGrid.wide_view_start_mode, "slideshow");
  assert.equal(withoutGrid.card_view_start_mode, "live");

  const withoutSlideshow = normalizeCardConfig({
    cameras: [
      { entity: "camera.front_door" },
      { entity: "camera.back_door" },
    ],
    grid_mode_enabled: true,
    slideshow_rotation_enabled: false,
    single_view_start_mode: "grid",
    wide_view_start_mode: "slideshow",
    card_view_start_mode: "slideshow",
  });
  assert.equal(withoutSlideshow.single_view_start_mode, "grid");
  assert.equal(withoutSlideshow.wide_view_start_mode, "live");
  assert.equal(withoutSlideshow.card_view_start_mode, "live");
});

test("Card View View Mode normalizes values and migrates legacy presentation settings", () => {
  assert.equal(
    normalizeCardViewViewMode("video_only"),
    CARD_VIEW_VIEW_MODES.videoOnly,
  );
  assert.equal(
    normalizeCardViewViewMode("unsupported", {
      legacyDrawerDefaultOpen: false,
    }),
    CARD_VIEW_VIEW_MODES.bottomPanelClosed,
  );
  assert.equal(
    normalizeCardViewViewMode(undefined, {
      legacyDrawerDefaultOpen: false,
      legacyVideoPanelOnly: true,
    }),
    CARD_VIEW_VIEW_MODES.videoOnly,
  );
  assert.equal(
    normalizeCardViewViewMode("bottom-panel-open", {
      legacyVideoPanelOnly: true,
    }),
    CARD_VIEW_VIEW_MODES.bottomPanelOpen,
  );
  assert.equal(
    resolveCardViewMasonrySizeHint(CARD_VIEW_VIEW_MODES.videoOnly),
    6,
  );
  assert.equal(
    resolveCardViewMasonrySizeHint(CARD_VIEW_VIEW_MODES.bottomPanelOpen),
    8,
  );
  assert.equal(
    resolveCardViewMasonrySizeHint(CARD_VIEW_VIEW_MODES.bottomPanelClosed),
    7,
  );
});

test("standalone Card View forces the desktop landing page and serializes explicitly", () => {
  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    slideshow_rotation_enabled: true,
    card_view_page_enabled: true,
    card_view_standalone: true,
    card_view_media_drawer_enabled: true,
    card_view_start_mode: "slideshow",
    card_view_view_mode: CARD_VIEW_VIEW_MODES.bottomPanelClosed,
    card_view_hide_camera_name: true,
    landing_page: "wide-view",
    mobile_page: "preview-single-view",
    preview_page_enabled: true,
  });
  const compact = compactEditorConfigForYaml(normalized);

  assert.equal(normalized.landing_page, "card-view");
  assert.equal(normalized.mobile_page, "preview-single-view");
  assert.equal(normalized.card_view_media_drawer_enabled, true);
  assert.equal(normalized.card_view_start_mode, "slideshow");
  assert.equal(
    normalized.card_view_view_mode,
    CARD_VIEW_VIEW_MODES.bottomPanelClosed,
  );
  assert.equal(normalized.card_view_hide_camera_name, true);
  assert.equal(compact.card_view_standalone, true);
  assert.equal("card_view_media_drawer_enabled" in compact, false);
  assert.equal(compact.card_view_start_mode, "slideshow");
  assert.equal(
    compact.card_view_view_mode,
    CARD_VIEW_VIEW_MODES.bottomPanelClosed,
  );
  assert.equal("card_view_hide_camera_name" in compact, false);
  assert.equal(compact.landing_page, "card-view");

  const disabled = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    card_view_standalone: true,
  });
  assert.equal(disabled.card_view_standalone, false);
  assert.equal(disabled.landing_page, "single-view");
});

test("Card View editor gates and orders all settings beneath the page toggle", () => {
  const panelStart = editorSource.indexOf("const cardViewPanelContent");
  const panelEnd = editorSource.indexOf("const landingPanelContent", panelStart);
  const panelSource = editorSource.slice(panelStart, panelEnd);
  assert.match(
    panelSource,
    /class="card-view-page-options" id="card-view-page-options" style="\$\{this\._config\?\.card_view_page_enabled \? "" : "display:none"\}"/,
  );
  assert.doesNotMatch(editorSource, /card-view-standalone-options/);
  assert.match(editorSource, /theme-scope-seg card-view-start-seg/);
  assert.match(editorSource, /name="card_view_view_mode"/);
  assert.match(editorSource, /Video Only/);
  assert.match(editorSource, /Bottom Panel Open/);
  assert.match(editorSource, /Bottom Panel Closed/);
  assert.match(editorSource, /id="card_view_media_drawer_enabled"/);
  assert.match(editorSource, /name="card_view_start_mode"/);
  assert.match(editorSource, /id="card_view_hide_camera_name"/);
  assert.match(editorSource, /id="card_view_display_camera_dropdown"/);
  assert.match(
    panelSource,
    /id="card-view-video-only-options" style="\$\{cardViewViewMode === CARD_VIEW_VIEW_MODES\.videoOnly \? "" : "display:none"\}"/,
  );
  assert.match(
    editorSource,
    /const syncCardViewVideoOnlyOptions = \(\) => \{[\s\S]*?selectedMode === CARD_VIEW_VIEW_MODES\.videoOnly \? "" : "none";/,
  );
  assert.doesNotMatch(editorSource, /name="card_view_media_drawer_type"/);
  assert.doesNotMatch(editorSource, /Which Media will load in Drawer/);
  assert.doesNotMatch(editorSource, /Start with Drawer Open/);
  assert.doesNotMatch(editorSource, /id="card_view_video_panel_only"/);
  assert.ok(
    panelSource.indexOf(">Enable Card View Page<") <
      panelSource.indexOf(">Standalone Card View<"),
  );
  assert.ok(
    panelSource.indexOf(">Enable Card View Page<") <
      panelSource.indexOf(">Start Mode<"),
  );
  assert.ok(
    panelSource.indexOf(">Start Mode<") <
      panelSource.indexOf(">Standalone Card View<"),
  );
  assert.ok(
    panelSource.indexOf(">Standalone Card View<") <
      panelSource.indexOf(">Start with Alert Takeover<"),
  );
  assert.ok(
    panelSource.indexOf(">View Mode<") <
      panelSource.indexOf(">Enable Media Drawer<"),
  );
  assert.ok(
    panelSource.indexOf(">Enable Media Drawer<") <
      panelSource.indexOf(">Hide Camera Name<"),
  );
  assert.match(
    editorSource,
    /querySelector\(\s*"#card-view-page-options",\s*\)[\s\S]*?querySelector\("#card_view_page_enabled"\)/,
  );
  assert.match(
    editorSource,
    /id="mobile_page"[^>]*card_view_standalone[\s\S]*?"disabled"/,
  );
  assert.match(
    editorSource,
    /id="landing_page"[\s\S]*?standalone-landing-note[\s\S]*?id="mobile_page"[\s\S]*?standalone-landing-note/,
  );
});

test("Single, Wide, and Mobile page settings are ordered, gated, and dirty-state wired", () => {
  const previewPanelIndex = editorSource.indexOf(
    'id: "preview", title: "Preview Page"',
  );
  const singlePanelIndex = editorSource.indexOf(
    'id: "singleview", title: "Single View Page"',
  );
  const widePanelIndex = editorSource.indexOf(
    'id: "wideview", title: "Wide View Page"',
  );
  assert.ok(previewPanelIndex >= 0 && previewPanelIndex < singlePanelIndex);
  assert.ok(singlePanelIndex < widePanelIndex);

  assert.match(editorSource, /id="single_view_alert_takeover"/);
  assert.match(editorSource, /name="single_view_start_mode"/);
  assert.match(editorSource, /name="wide_view_start_mode"/);
  assert.match(
    editorSource,
    /id="wide-view-page-options" style="display:\$\{this\._config\?\.wide_view_page_enabled \? "contents" : "none"\}"/,
  );
  assert.match(
    editorSource,
    /id="mobile-view-dashboard-background-row" style="\$\{this\._config\?\.mobile_view_page_enabled !== false \? "" : "display:none"\}"/,
  );
  assert.match(
    editorSource,
    /id="mobile-view-header-overlay-row" style="\$\{this\._config\?\.mobile_view_page_enabled !== false \? "" : "display:none"\}"/,
  );
  assert.match(
    editorSource,
    /id="mobile-view-outer-border-row" style="\$\{this\._config\?\.mobile_view_page_enabled !== false \? "" : "display:none"\}"/,
  );
  const mobilePanelStart = editorSource.indexOf(
    "const mobileViewPanelContent",
  );
  const mobilePanelEnd = editorSource.indexOf(
    "const swipeNavigationPanelContent",
    mobilePanelStart,
  );
  const mobilePanel = editorSource.slice(mobilePanelStart, mobilePanelEnd);
  assert.ok(
    mobilePanel.indexOf("Apply background to entire dashboard page") >
      mobilePanel.indexOf("Whole Dashboard"),
  );
  assert.ok(
    mobilePanel.indexOf("Display Cam Picker/Header as an overlay") >
      mobilePanel.indexOf("Apply background to entire dashboard page"),
  );
  assert.ok(
    mobilePanel.indexOf("Mobile View Outer Border") >
      mobilePanel.indexOf("Display Cam Picker/Header as an overlay"),
  );

  const livePreviewWireStart = editorSource.indexOf(
    "_wireLivePreviewUpdates()",
  );
  const livePreviewWireEnd = editorSource.indexOf(
    "const textPreviewSelectors",
    livePreviewWireStart,
  );
  const livePreviewWire = editorSource.slice(
    livePreviewWireStart,
    livePreviewWireEnd,
  );
  assert.match(livePreviewWire, /#single_view_alert_takeover/);
  assert.match(livePreviewWire, /name="single_view_start_mode"/);
  assert.match(livePreviewWire, /name="wide_view_start_mode"/);
  assert.match(livePreviewWire, /#mobile_view_dashboard_background/);
  assert.match(livePreviewWire, /#mobile_view_header_overlay/);
  assert.doesNotMatch(editorSource, /Start In Grid Mode/);
  assert.doesNotMatch(editorSource, /#grid_start_in_grid_enabled/);
  assert.match(
    editorSource,
    /if \(configChanged\) \{\s*this\._markHomeAssistantDirty\(/,
  );
});

test("Mobile View presentation settings omit defaults and preserve swipe mode", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    mobile_view_page_enabled: true,
    mobile_view_dashboard_background: false,
    mobile_view_header_overlay: true,
    mobile_view_outer_border: true,
    mobile_view_ha_navbar_bottom: true,
    mobile_view_ha_navbar_stack_tabs: true,
    mobile_view_ha_navbar_dashboard: true,
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation:
      DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    ha_dashboard_swipe_include_other_cards: true,
    ha_dashboard_swipe_mouse_enabled: true,
  });

  assert.equal(defaults.mobile_view_outer_border, false);
  assert.equal(defaults.mobile_view_page_enabled, true);
  assert.equal(defaults.mobile_view_rotate_to_fullscreen, false);
  assert.equal(defaults.mobile_view_dashboard_background, true);
  assert.equal(defaults.mobile_view_header_overlay, false);
  assert.equal(defaults.mobile_view_ha_navbar_bottom, false);
  assert.equal(defaults.mobile_view_ha_navbar_stack_tabs, false);
  assert.equal(defaults.mobile_view_ha_navbar_dashboard, false);
  assert.equal(defaults.ha_dashboard_swipe_navigation_owner, false);
  assert.equal(defaults.ha_dashboard_swipe_include_other_cards, false);
  assert.equal(defaults.ha_dashboard_swipe_include_subviews, false);
  assert.equal(defaults.ha_dashboard_swipe_mouse_enabled, false);
  assert.equal(
    defaults.ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.dashboardWide,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_page_enabled",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_dashboard_background",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_header_overlay",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(compactEditorConfigForYaml(defaults), "mobile_view_outer_border"),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_rotate_to_fullscreen",
    ),
    false,
  );
  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      mobile_view_page_enabled: false,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      mobile_view_page_enabled: false,
    },
  );
  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      mobile_view_rotate_to_fullscreen: true,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      mobile_view_rotate_to_fullscreen: true,
    },
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_ha_navbar_bottom",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_ha_navbar_stack_tabs",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "mobile_view_ha_navbar_dashboard",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "ha_dashboard_swipe_navigation",
    ),
    false,
  );
  assert.deepEqual(config, {
    cameras: [{ entity: "camera.front_door" }],
    mobile_view_dashboard_background: false,
    mobile_view_header_overlay: true,
    mobile_view_outer_border: true,
    mobile_view_ha_navbar_bottom: true,
    mobile_view_ha_navbar_stack_tabs: true,
    mobile_view_ha_navbar_dashboard: true,
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation:
      DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    ha_dashboard_swipe_include_other_cards: true,
    ha_dashboard_swipe_mouse_enabled: true,
  });

  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.none,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.none,
    },
  );

  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: false,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
      ha_dashboard_swipe_include_other_cards: true,
    }),
    { cameras: [{ entity: "camera.front_door" }] },
  );

  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.dashboardWide,
      ha_dashboard_swipe_include_subviews: true,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_include_subviews: true,
    },
  );

  assert.deepEqual(
    compactEditorConfigForYaml({
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
      ha_dashboard_swipe_include_subviews: true,
    }),
    {
      cameras: [{ entity: "camera.front_door" }],
      ha_dashboard_swipe_navigation_owner: true,
      ha_dashboard_swipe_navigation:
        DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    },
  );
});

test("desktop swipe pages default to Preview plus landing and save only custom selections", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    preview_page_enabled: true,
    wide_view_page_enabled: true,
    landing_page: PAGE_IDS.wideView,
  });
  assert.deepEqual(defaults.ha_dashboard_swipe_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.wideView,
  ]);
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "ha_dashboard_swipe_pages",
    ),
    false,
  );

  const custom = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation:
      DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    preview_page_enabled: true,
    wide_view_page_enabled: true,
    card_view_page_enabled: true,
    landing_page: PAGE_IDS.singleView,
    ha_dashboard_swipe_pages: [
      PAGE_IDS.preview,
      PAGE_IDS.wideView,
      PAGE_IDS.cardView,
      PAGE_IDS.mobileView,
    ],
  });
  assert.deepEqual(custom.ha_dashboard_swipe_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.mobileView,
    PAGE_IDS.wideView,
    PAGE_IDS.cardView,
  ]);
  assert.deepEqual(
    compactEditorConfigForYaml(custom).ha_dashboard_swipe_pages,
    [
      PAGE_IDS.preview,
      PAGE_IDS.singleView,
      PAGE_IDS.mobileView,
      PAGE_IDS.wideView,
      PAGE_IDS.cardView,
    ],
  );

  const previewExcluded = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    preview_page_enabled: true,
    wide_view_page_enabled: true,
    landing_page: PAGE_IDS.singleView,
    ha_dashboard_swipe_pages: [PAGE_IDS.wideView],
  });
  assert.deepEqual(previewExcluded.ha_dashboard_swipe_pages, [
    PAGE_IDS.singleView,
    PAGE_IDS.wideView,
  ]);
  assert.deepEqual(
    compactEditorConfigForYaml(previewExcluded).ha_dashboard_swipe_pages,
    [PAGE_IDS.singleView, PAGE_IDS.wideView],
  );

  const renamedMode = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation: "preview-dashboard",
  });
  assert.equal(
    renamedMode.ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.landingDashboard,
  );
  assert.equal(
    compactEditorConfigForYaml(renamedMode).ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.landingDashboard,
  );
});

test("phone swipe pages default to Preview plus their effective landing and save only custom selections", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    preview_page_enabled: true,
    mobile_view_page_enabled: true,
    card_view_page_enabled: true,
    mobile_page: MOBILE_PAGE_MODES.previewMobile,
  });
  assert.deepEqual(defaults.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.mobileView,
  ]);
  assert.equal(
    Object.hasOwn(
      compactEditorConfigForYaml(defaults),
      "ha_dashboard_swipe_mobile_pages",
    ),
    false,
  );

  const custom = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    ha_dashboard_swipe_navigation:
      DASHBOARD_SWIPE_NAVIGATION_MODES.insideCard,
    preview_page_enabled: true,
    mobile_view_page_enabled: true,
    card_view_page_enabled: true,
    wide_view_page_enabled: true,
    mobile_page: MOBILE_PAGE_MODES.previewMobile,
    ha_dashboard_swipe_mobile_pages: [
      PAGE_IDS.preview,
      PAGE_IDS.singleView,
      PAGE_IDS.cardView,
      PAGE_IDS.wideView,
    ],
  });
  assert.deepEqual(custom.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.mobileView,
    PAGE_IDS.cardView,
  ]);
  assert.deepEqual(
    compactEditorConfigForYaml(custom).ha_dashboard_swipe_mobile_pages,
    [
      PAGE_IDS.preview,
      PAGE_IDS.singleView,
      PAGE_IDS.mobileView,
      PAGE_IDS.cardView,
    ],
  );

  const previewExcluded = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    ha_dashboard_swipe_navigation_owner: true,
    preview_page_enabled: true,
    mobile_view_page_enabled: true,
    card_view_page_enabled: true,
    mobile_page: MOBILE_PAGE_MODES.mobile,
    ha_dashboard_swipe_mobile_pages: [PAGE_IDS.cardView],
  });
  assert.deepEqual(previewExcluded.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.mobileView,
    PAGE_IDS.cardView,
  ]);
  assert.deepEqual(
    compactEditorConfigForYaml(previewExcluded)
      .ha_dashboard_swipe_mobile_pages,
    [PAGE_IDS.mobileView, PAGE_IDS.cardView],
  );
});

test("Mobile View HA navbar options are ordered and nested under their master toggle", () => {
  const masterIndex = editorSource.indexOf(
    'id="mobile_view_ha_navbar_bottom"',
  );
  const stackIndex = editorSource.indexOf(
    'id="mobile_view_ha_navbar_stack_tabs"',
  );
  const dashboardIndex = editorSource.indexOf(
    'id="mobile_view_ha_navbar_dashboard"',
  );

  assert.ok(masterIndex >= 0);
  assert.ok(masterIndex < stackIndex);
  assert.ok(stackIndex < dashboardIndex);
  assert.match(
    editorSource,
    /class="section ha-navbar-dependent-section" id="mobile-view-ha-navbar-stack-row" style="\$\{this\._config\?\.mobile_view_ha_navbar_bottom \? "" : "display:none"\}"/,
  );
  assert.match(
    editorSource,
    /class="section ha-navbar-dependent-section" id="mobile-view-ha-navbar-dashboard-row" style="\$\{this\._config\?\.mobile_view_ha_navbar_bottom \? "" : "display:none"\}"/,
  );
  assert.match(editorSource, /const syncHaNavbarDependentRows = \(\) =>/);
  assert.match(
    editorStylesSource,
    /\.ha-navbar-dependent-section\{margin-inline-start:14px/,
  );
  assert.match(
    editorSource,
    /id="mobile_view_ha_navbar_bottom" \$\{this\._config\?\.mobile_view_ha_navbar_bottom \? "checked" : ""\} \$\{dashboardNavbarMoveSwitchDisabled \? "disabled" : ""\}/,
  );
  assert.doesNotMatch(
    editorSource,
    /id="mobile_view_ha_navbar_dashboard"[^>]*dashboardNavbarOwnerSwitchDisabled/,
  );
  assert.match(editorSource, /navbar-owner-warning/);
  assert.match(editorSource, /navbar-owner-info/);
  assert.match(
    editorStylesSource,
    /\.swipe-owner-warning,\.navbar-owner-warning\{[^}]*var\(--warning-color, #f59e0b\)/,
  );
  assert.doesNotMatch(
    editorStylesSource,
    /\.swipe-owner-warning,\.navbar-owner-warning\{[^}]*var\(--c-alert/,
  );
  assert.match(
    editorSource,
    /controls Move HA Navbar to Bottom/,
  );
  assert.match(
    editorSource,
    /Page: \$\{escapeHtml/,
  );
  assert.match(
    editorSource,
    /Dashboard: \$\{dashboardNavbarOwnership\.dashboardName/,
  );
  assert.match(
    editorSource,
    /#mobile_view_ha_navbar_dashboard"\)\s*\?\.addEventListener\("change", \(\) => \{\s*update\(\);\s*this\._render\(\);/,
  );
});

test("editor presents general, layout, and Mobile View controls in their requested sections", () => {
  const generalStart = editorSource.indexOf("const generalPanelContent");
  const generalEnd = editorSource.indexOf("const themePanelContent", generalStart);
  const layoutStart = editorSource.indexOf("const layoutPanelContent");
  const layoutEnd = editorSource.indexOf("const displayPanelContent", layoutStart);
  const displayStart = layoutEnd;
  const displayEnd = editorSource.indexOf("const slideshowPanelContent", displayStart);
  const mobileStart = editorSource.indexOf("const mobileViewPanelContent");
  const mobileEnd = editorSource.indexOf(
    "const swipeNavigationPanelContent",
    mobileStart,
  );
  const generalSource = editorSource.slice(generalStart, generalEnd);
  const layoutSource = editorSource.slice(layoutStart, layoutEnd);
  const displaySource = editorSource.slice(displayStart, displayEnd);
  const mobileSource = editorSource.slice(mobileStart, mobileEnd);

  const daysIndex = generalSource.indexOf('id="alerts_reviews_days"');
  const prePostIndex = generalSource.indexOf(
    'id="event_pre_post_roll_enabled"',
  );
  const favoritesIndex = generalSource.indexOf('id="favorites_mixed_cameras"');
  assert.ok(daysIndex >= 0 && daysIndex < prePostIndex);
  assert.ok(prePostIndex < favoritesIndex);
  assert.doesNotMatch(generalSource, /id="display_logo"/);
  assert.doesNotMatch(generalSource, /id="mobile_poll_battery_saver"/);

  assert.doesNotMatch(layoutSource, /id="display_logo"/);
  assert.doesNotMatch(layoutSource, /id="display_version"/);
  assert.match(displaySource, /id="display_logo"/);
  assert.match(displaySource, /id="display_version"/);
  assert.match(displaySource, /id="display_filter_control"/);
  assert.match(displaySource, /id="display_calendar_control"/);
  assert.match(displaySource, /id="display_source_indicator"/);
  assert.match(displaySource, /id="display_online_indicator"/);
  assert.match(displaySource, /id="display_back_button"/);
  assert.match(displaySource, /id="display_alert_detection_chip"/);
  assert.match(displaySource, /id="display_alert_detection_outline"/);
  assert.match(displaySource, /id="display_object_chips"/);
  assert.match(displaySource, /id="display_location_area_zone"/);
  assert.match(displaySource, /id="display_alert_count"/);
  assert.match(displaySource, /id="display_footer"/);
  assert.match(
    layoutSource,
    /class="card-height-slider-control">[\s\S]*?id="stream_height"[\s\S]*?id="stream_height-output"/,
  );
  assert.match(
    layoutSource,
    /Card needs to be set to Auto Height for this to work properly\./,
  );
  assert.match(
    layoutSource,
    /Card placement \(such as Sections or Panel\) and viewport height may limit its effect\./,
  );
  assert.doesNotMatch(
    layoutSource,
    /Home Assistant's fixed row height constrains the card/,
  );
  const informationControlOrder = [
    "display_source_indicator",
    "display_online_indicator",
    "display_alert_count",
    "display_footer",
    "display_logo",
    "display_version",
  ].map((id) => displaySource.indexOf(`id="${id}"`));
  assert.ok(informationControlOrder.every((index) => index >= 0));
  assert.deepEqual(
    informationControlOrder,
    [...informationControlOrder].sort((a, b) => a - b),
  );
  assert.match(
    displaySource,
    /class="editor-choice-chips editor-choice-chips--checkbox active-tabs-choice-row"/,
  );
  assert.match(
    editorSource,
    /const tabToggle = [\s\S]*?type="checkbox" data-active-tab="\$\{id\}"/,
  );
  assert.ok(
    editorSource.indexOf('id: "layout"') <
      editorSource.indexOf('id: "displayOptions"'),
  );
  assert.ok(
    editorSource.indexOf('id: "displayOptions"') <
      editorSource.indexOf('id: "theme"'),
  );
  assert.match(generalSource, /id="card-version-status"/);
  assert.match(generalSource, /data-home-assistant-version-notice/);
  assert.match(generalSource, /data-frigate-integration-status/);
  assert.ok(
    generalSource.indexOf('id="card-version-status"') <
      generalSource.indexOf('id="title"'),
  );
  assert.match(
    editorStylesSource,
    /\.environment-version-summary\{[^}]*margin:12px 0;/,
  );
  assert.match(
    editorStylesSource,
    /\.environment-support-item\[data-support-status="warning"\]\{[^}]*var\(--warning-color/,
  );
  assert.match(
    editorStylesSource,
    /\.environment-support-item\[data-support-status="error"\]\{[^}]*var\(--error-color/,
  );
  assert.match(generalSource, /\$\{ICONS\.homeAssistant\}/);
  assert.match(generalSource, /\$\{ICONS\.frigate\}/);
  assert.equal(
    (generalSource.match(/buildEditorBubbleSelectorMarkup\(\{/g) || []).length,
    3,
  );
  assert.doesNotMatch(
    generalSource,
    /name="(?:realtime_poll_seconds|snapshot_update_seconds|preview_page_alert_live_duration_seconds)"[\s\S]*?editor-choice-chip-body/,
  );
  assert.match(mobileSource, /id="mobile_poll_battery_saver"/);
  const mobilePageIndex = mobileSource.indexOf(
    'id="mobile_view_page_enabled"',
  );
  const rotateFullscreenIndex = mobileSource.indexOf(
    'id="mobile_view_rotate_to_fullscreen"',
  );
  const batterySaverIndex = mobileSource.indexOf(
    'id="mobile_poll_battery_saver"',
  );
  assert.ok(mobilePageIndex >= 0);
  assert.ok(mobilePageIndex < rotateFullscreenIndex);
  assert.ok(rotateFullscreenIndex < batterySaverIndex);
  assert.match(
    mobileSource,
    /mobile_view_page_enabled !== false \? "checked" : ""/,
  );
  assert.match(
    mobileSource,
    /mobile_view_rotate_to_fullscreen === true \? "checked" : ""/,
  );
  assert.match(mobileSource, /Rotate to Fullscreen in Mobile App/);
  assert.match(mobileSource, /Mobile browsers, tablets, editing, and card preview are excluded\./);
  assert.doesNotMatch(mobileSource, /id="ha_dashboard_swipe_navigation"/);
  const swipeStart = editorSource.indexOf("const swipeNavigationPanelContent");
  const swipeEnd = editorSource.indexOf("const cardViewPanelContent", swipeStart);
  const swipeSource = editorSource.slice(swipeStart, swipeEnd);
  assert.match(swipeSource, /id="ha_dashboard_swipe_navigation"/);
  assert.match(swipeSource, /id="ha_dashboard_swipe_mouse_enabled"/);
  assert.match(
    editorSource,
    /type="checkbox" name="ha_dashboard_swipe_pages"/,
  );
  assert.match(
    editorSource,
    /type="checkbox" name="ha_dashboard_swipe_mobile_pages"/,
  );
  assert.match(swipeSource, /The PC\/tablet landing page is always included/);
  assert.match(swipeSource, /The phone landing page is always included/);
  assert.doesNotMatch(editorSource, /Preview \+ Card View/);
  assert.match(editorSource, /title: "Swipe Navigation"/);
});

test("editor DOM reads the Mobile View HA navbar toggles and swipe mode", () => {
  const root = {
    querySelector: (selector) => {
      if (
        selector ===
        '[name="ha_dashboard_swipe_navigation"]:checked'
      ) {
        return {
          value: DASHBOARD_SWIPE_NAVIGATION_MODES.landingDashboard,
        };
      }
      return selector === "#mobile_view_ha_navbar_bottom" ||
        selector === "#mobile_view_page_enabled" ||
        selector === "#mobile_view_dashboard_background" ||
        selector === "#mobile_view_header_overlay" ||
        selector === "#mobile_view_ha_navbar_stack_tabs" ||
        selector === "#mobile_view_ha_navbar_dashboard" ||
        selector === "#ha_dashboard_swipe_navigation_owner" ||
        selector === "#ha_dashboard_swipe_include_other_cards" ||
        selector === "#ha_dashboard_swipe_mouse_enabled" ||
        selector === "#preview_page_enabled" ||
        selector ===
          '[data-ha-dashboard-swipe-include-subviews="landing-dashboard"]'
        ? { checked: true }
        : null;
    },
    querySelectorAll: (selector) =>
      selector === '[name="ha_dashboard_swipe_pages"]:checked'
        ? [
            { value: PAGE_IDS.preview },
            { value: PAGE_IDS.singleView },
          ]
        : selector === '[name="ha_dashboard_swipe_mobile_pages"]:checked'
          ? [
              { value: PAGE_IDS.preview },
              { value: PAGE_IDS.singleView },
              { value: PAGE_IDS.mobileView },
            ]
        : [],
  };

  const config = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(config.mobile_view_ha_navbar_bottom, true);
  assert.equal(config.mobile_view_dashboard_background, true);
  assert.equal(config.mobile_view_header_overlay, true);
  assert.equal(config.mobile_view_ha_navbar_stack_tabs, true);
  assert.equal(config.mobile_view_ha_navbar_dashboard, true);
  assert.equal(config.ha_dashboard_swipe_navigation_owner, true);
  assert.equal(
    config.ha_dashboard_swipe_navigation,
    DASHBOARD_SWIPE_NAVIGATION_MODES.landingDashboard,
  );
  assert.equal(config.ha_dashboard_swipe_include_other_cards, true);
  assert.equal(config.ha_dashboard_swipe_include_subviews, true);
  assert.equal(config.ha_dashboard_swipe_mouse_enabled, true);
  assert.deepEqual(config.ha_dashboard_swipe_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
  ]);
  assert.deepEqual(config.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.mobileView,
  ]);
});

test("changing the desktop landing page immediately replaces the locked swipe page", () => {
  const root = {
    querySelector: (selector) => {
      if (selector === "#landing_page") {
        return { value: PAGE_IDS.wideView, dataset: { value: PAGE_IDS.wideView } };
      }
      if (
        selector === "#preview_page_enabled" ||
        selector === "#wide_view_page_enabled"
      ) {
        return { checked: true };
      }
      return null;
    },
    querySelectorAll: (selector) =>
      selector === '[name="ha_dashboard_swipe_pages"]:checked'
        ? [
            { value: PAGE_IDS.preview },
            { value: PAGE_IDS.singleView },
          ]
        : [],
  };

  const config = buildEditorConfigFromDom({
    root,
    baseConfig: {
      landing_page: PAGE_IDS.singleView,
      preview_page_enabled: true,
      wide_view_page_enabled: true,
    },
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(config.landing_page, PAGE_IDS.wideView);
  assert.deepEqual(config.ha_dashboard_swipe_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.wideView,
  ]);
});

test("changing the phone landing page immediately replaces the locked phone swipe page", () => {
  const root = {
    querySelector: (selector) => {
      if (selector === "#mobile_page") {
        return {
          value: MOBILE_PAGE_MODES.card,
          dataset: { value: MOBILE_PAGE_MODES.card },
        };
      }
      if (
        selector === "#preview_page_enabled" ||
        selector === "#mobile_view_page_enabled" ||
        selector === "#card_view_page_enabled"
      ) {
        return { checked: true };
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === '[name="ha_dashboard_swipe_pages"]:checked') {
        return [{ value: PAGE_IDS.singleView }];
      }
      if (
        selector === '[name="ha_dashboard_swipe_mobile_pages"]:checked'
      ) {
        return [
          { value: PAGE_IDS.preview },
          { value: PAGE_IDS.singleView },
          { value: PAGE_IDS.mobileView },
        ];
      }
      return [];
    },
  };

  const config = buildEditorConfigFromDom({
    root,
    baseConfig: {
      mobile_page: MOBILE_PAGE_MODES.previewMobile,
      preview_page_enabled: true,
      mobile_view_page_enabled: true,
      card_view_page_enabled: true,
      ha_dashboard_swipe_mobile_pages: [
        PAGE_IDS.preview,
        PAGE_IDS.mobileView,
      ],
    },
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.equal(config.mobile_page, MOBILE_PAGE_MODES.card);
  assert.deepEqual(config.ha_dashboard_swipe_mobile_pages, [
    PAGE_IDS.preview,
    PAGE_IDS.singleView,
    PAGE_IDS.cardView,
  ]);
});

test("phone landing flow defaults to Single View and preserves enabled page combinations", () => {
  const defaults = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
  });
  const legacyPreview = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    preview_page_enabled: true,
    mobile_page: "preview",
  });
  const compact = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    mobile_page: "preview-mobile-view",
  });
  const cardView = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    card_view_page_enabled: true,
    mobile_page: "card-view",
  });
  const previewCardView = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    preview_page_enabled: true,
    card_view_page_enabled: true,
    mobile_page: "preview-card-view",
  });

  assert.equal(defaults.mobile_page, "single-view");
  assert.equal(legacyPreview.mobile_page, "preview-single-view");
  assert.equal(compact.mobile_page, "preview-mobile-view");
  assert.equal(cardView.mobile_page, "card-view");
  assert.equal(previewCardView.mobile_page, "card-view");
});

test("disabled landing pages fall back to Single View", () => {
  const normalized = normalizeCardConfig({
    cameras: [{ entity: "camera.front_door" }],
    landing_page: "wide-view",
    mobile_page: "preview-mobile-view",
    mobile_view_page_enabled: false,
    preview_page_enabled: true,
    wide_view_page_enabled: false,
  });

  assert.equal(normalized.landing_page, "single-view");
  assert.equal(normalized.mobile_page, "single-view");
});

test("compact YAML preserves video default config objects", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    video_defaults: {
      classNames: ["shared-video"],
      style: { borderRadius: "10px" },
    },
    video_live_defaults: {
      controls: false,
      objectFit: "cover",
    },
    video_popup_defaults: {
      controls: true,
      style: { boxShadow: "0 0 10px #000" },
    },
    video_recording_defaults: {
      controls: true,
      filter: "saturate(1.2)",
    },
  });

  assert.deepEqual(config.video_defaults, {
    classNames: ["shared-video"],
    style: { borderRadius: "10px" },
  });
  assert.deepEqual(config.video_live_defaults, {
    controls: false,
    objectFit: "cover",
  });
  assert.deepEqual(config.video_popup_defaults, {
    controls: true,
    style: { boxShadow: "0 0 10px #000" },
  });
  assert.deepEqual(config.video_recording_defaults, {
    controls: true,
    filter: "saturate(1.2)",
  });
});

test("compact YAML omits empty video default config objects", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    video_defaults: {},
    video_live_defaults: {},
    video_popup_defaults: {},
    video_recording_defaults: {},
  });

  assert.equal("video_defaults" in config, false);
  assert.equal("video_live_defaults" in config, false);
  assert.equal("video_popup_defaults" in config, false);
  assert.equal("video_recording_defaults" in config, false);
});

test("compact YAML omits invalid video default payload types", () => {
  const config = compactEditorConfigForYaml({
    cameras: [{ entity: "camera.front_door" }],
    video_defaults: "invalid",
    video_live_defaults: ["invalid"],
    video_popup_defaults: null,
    video_recording_defaults: 123,
  });

  assert.equal("video_defaults" in config, false);
  assert.equal("video_live_defaults" in config, false);
  assert.equal("video_popup_defaults" in config, false);
  assert.equal("video_recording_defaults" in config, false);
});

test("preview draft preserves video default config objects", () => {
  const draft = createEditorPreviewDraft({
    cameras: [{ entity: "camera.front_door" }],
    video_defaults: { className: "video-default" },
    video_live_defaults: { objectPosition: "center center" },
    video_popup_defaults: { controls: true },
    video_recording_defaults: { aspectRatio: "16 / 9" },
  });

  assert.deepEqual(draft.video_defaults, { className: "video-default" });
  assert.deepEqual(draft.video_live_defaults, {
    objectPosition: "center center",
  });
  assert.deepEqual(draft.video_popup_defaults, { controls: true });
  assert.deepEqual(draft.video_recording_defaults, { aspectRatio: "16 / 9" });
});

test("resolveSwitchChecked prefers live checked property over stale attribute", () => {
  const switchElement = {
    checked: false,
    getAttribute: (key) => (key === "checked" ? "" : null),
    shadowRoot: null,
  };

  assert.equal(resolveSwitchChecked(switchElement), false);
});

test("buildEditorConfigFromDom hides tabs from live switch state when unchecked", () => {
  const tabSwitch = {
    checked: false,
    dataset: { activeTab: "clips" },
    getAttribute: (key) => (key === "checked" ? "" : null),
    shadowRoot: null,
  };
  const root = {
    querySelector: () => null,
    querySelectorAll: (selector) =>
      selector === "[data-active-tab]" ? [tabSwitch] : [],
  };

  const result = buildEditorConfigFromDom({
    root,
    baseConfig: {},
    cameras: [{ entity: "camera.front_door" }],
    themeDraftCache: {},
  });

  assert.deepEqual(result.hidden_tabs, ["clips"]);
});

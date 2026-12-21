import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const cardSource = fs.readFileSync(
  new URL("../src/card/FrigateViewCard.js", import.meta.url),
  "utf8",
);
const cardEventBindingsSource = fs.readFileSync(
  new URL("../src/card/event-bindings.js", import.meta.url),
  "utf8",
);
const liveTransportCompositionSource = fs.readFileSync(
  new URL(
    "../src/features/live/transport-composition.js",
    import.meta.url,
  ),
  "utf8",
);
const liveMediaPresentationSource = fs.readFileSync(
  new URL(
    "../src/features/live/media-presentation.ctrl.js",
    import.meta.url,
  ),
  "utf8",
);
const popupLoaderSource = fs.readFileSync(
  new URL("../src/features/popup/media-loader.ctrl.js", import.meta.url),
  "utf8",
);
const popupMediaPresentationSource = fs.readFileSync(
  new URL(
    "../src/features/popup/media-presentation.ctrl.js",
    import.meta.url,
  ),
  "utf8",
);
const popupCompositionSource = fs.readFileSync(
  new URL("../src/features/popup/composition.js", import.meta.url),
  "utf8",
);
const popupResizeSource = fs.readFileSync(
  new URL("../src/features/popup/view-resize.ctrl.js", import.meta.url),
  "utf8",
);
const gridMediaSource = fs.readFileSync(
  new URL("../src/features/grid/media.ctrl.js", import.meta.url),
  "utf8",
);
const previewPageSource = fs.readFileSync(
  new URL("../src/features/preview/page.ctrl.js", import.meta.url),
  "utf8",
);
const ptzInteractionSource = fs.readFileSync(
  new URL("../src/features/ptz/interaction.ctrl.js", import.meta.url),
  "utf8",
);
const frameCaptureSource = fs.readFileSync(
  new URL("../src/shared/media/frame-capture.js", import.meta.url),
  "utf8",
);
const frameCaptureCompanionSource = fs.readFileSync(
  new URL("../src/card/frame-capture.companion.js", import.meta.url),
  "utf8",
);

test("media zoom is attached through committed main-live and popup lifecycles", () => {
  assert.equal(
    cardSource.includes(
      'import { attachVideoZoom } from "../shared/media/video-zoom.ctrl.js";',
    ),
    false,
  );
  assert.equal(
    liveMediaPresentationSource.includes(
      'import { attachVideoZoom } from "../../shared/media/video-zoom.ctrl.js";',
    ),
    true,
  );
  assert.equal(
    liveTransportCompositionSource.includes(
      "assignCommittedEngine: (engine) => card._assignLiveEngine(engine)",
    ),
    true,
  );
  assert.equal(
    popupMediaPresentationSource.includes(
      'import { attachVideoZoom } from "../../shared/media/video-zoom.ctrl.js";',
    ),
    true,
  );
  assert.equal(
    popupLoaderSource.includes(
      "this._mediaPresentationController?.attach?.(media)",
    ),
    true,
  );
  assert.equal(
    popupCompositionSource.includes(
      "new PopupMediaPresentationController(options)",
    ),
    true,
  );
  assert.equal(
    popupMediaPresentationSource.includes(
      "host: viewer || media?.parentElement",
    ),
    true,
  );
  assert.equal(
    popupMediaPresentationSource.includes(
      "interactionTarget: viewer || media",
    ),
    true,
  );
  assert.equal(
    popupMediaPresentationSource.includes("nativeCoverPan: true"),
    true,
  );
  assert.equal(
    popupCompositionSource.includes(
      "onInteractionStart: () => card._dismissLinkedLightDimmers()",
    ),
    true,
  );
  assert.equal(
    cardEventBindingsSource.includes(
      "card._linkedLightController?.handleDocumentPointerDown?.(event)",
    ),
    true,
  );
  assert.equal(cardSource.includes("_usePopupCustomControls("), false);
  assert.equal(cardSource.includes("_isPopupVideoMediaType("), false);
  assert.equal(
    popupCompositionSource.includes(
      "shouldUseCustomControls: isPopupVideoMediaType",
    ),
    true,
  );
  assert.equal(
    liveMediaPresentationSource.includes(
      "this.syncRotateZoomPresentation();",
    ),
    true,
  );
  assert.equal(
    liveMediaPresentationSource.includes(
      "this._host._liveVideoZoomController?.setPresentationSuspended?.(suspend)",
    ),
    true,
  );
  assert.equal(
    liveTransportCompositionSource.includes(
      "onCommittedMediaReady: (engine, video) =>",
    ),
    true,
  );
  assert.equal(
    liveTransportCompositionSource.includes("host: liveEngineHost"),
    true,
  );
  assert.equal(
    liveTransportCompositionSource.includes(
      "interactionTarget: liveEngineHost",
    ),
    true,
  );

  const liveMediaAttachStart = liveMediaPresentationSource.indexOf(
    "  attachVideoZoom(",
  );
  const liveMediaAttachEnd = liveMediaPresentationSource.indexOf(
    "  clearVideoZoom()",
    liveMediaAttachStart,
  );
  const liveMediaAttachMethod = liveMediaPresentationSource.slice(
    liveMediaAttachStart,
    liveMediaAttachEnd,
  );
  assert.notEqual(liveMediaAttachStart, -1);
  assert.equal(liveMediaAttachMethod.includes("setTimeout"), false);
  assert.equal(
    liveMediaAttachMethod.includes("applyContainedVideoFit(video)"),
    true,
  );
  assert.equal(
    liveMediaAttachMethod.includes(
      'engine?.type === "ha_direct"',
    ),
    true,
  );
  assert.equal(
    liveMediaAttachMethod.includes(
      'engine?.streamType === "hls"',
    ),
    true,
  );
  assert.equal(
    liveMediaAttachMethod.includes("enablePresentationRefresh"),
    true,
  );
});

test("PTZ digital zoom uses the existing main-live zoom controller", () => {
  assert.equal(ptzInteractionSource.includes("resolvePtzDisplayZoomPlan"), true);
  assert.equal(
    ptzInteractionSource.includes(
      "this._host?._liveVideoZoomController?.zoomBy?.(plan.delta)",
    ),
    true,
  );
});

test("displayed-frame snapshots consume the matching live and popup zoom state", () => {
  assert.equal(
    frameCaptureCompanionSource.includes(
      "new DisplayedFrameCaptureController({",
    ),
    true,
  );
  assert.equal(
    cardSource.includes(
      'import { ensureDisplayedFrameCaptureModule } from "./frame-capture.loader.js";',
    ),
    true,
  );
  assert.equal(
    cardSource.includes("async _ensureDisplayedFrameCaptureController()"),
    true,
  );
  assert.equal(
    frameCaptureSource.includes("activeZoomController?.viewport || null"),
    true,
  );
  assert.equal(
    frameCaptureSource.includes("activeZoomController?.state || null"),
    true,
  );
  assert.equal(
    frameCaptureCompanionSource.includes(
      "card._popupMediaPresentationController?.zoomController?.()",
    ),
    true,
  );
  assert.equal(cardSource.includes('this._takeDisplayedSnapshot("live")'), true);
  assert.equal(
    popupCompositionSource.includes('card._takeDisplayedSnapshot("popup")'),
    true,
  );
});

test("grid and preview media do not attach video zoom", () => {
  assert.equal(gridMediaSource.includes("attachVideoZoom"), false);
  assert.equal(gridMediaSource.includes("_attachPopupVideoZoom"), false);
  assert.equal(previewPageSource.includes("attachVideoZoom"), false);
  assert.equal(previewPageSource.includes("_attachPopupVideoZoom"), false);
});

test("popup video and snapshot resizing reuse the active popup zoom controller", () => {
  assert.equal(
    popupLoaderSource.includes("new PopupViewResizeController(options)"),
    true,
  );
  assert.equal(
    popupLoaderSource.includes("const displayedMedia = video || snapshot;"),
    true,
  );
  assert.equal(
    popupLoaderSource.match(/this\._bindViewResize\(\{/g)?.length,
    2,
  );
  assert.equal(
    popupLoaderSource.includes(
      "this._mediaPresentationController?.attach?.(media)",
    ),
    true,
  );
  assert.equal(
    popupLoaderSource.includes("placePopupViewResizeGrip({"),
    true,
  );
  assert.equal(
    popupResizeSource.includes("zoomController.zoomToCenter("),
    true,
  );
  assert.equal(
    cardSource.includes("this._liveVideoZoomController?.zoomToCenter?.(scale)"),
    true,
  );
  assert.equal(cardSource.includes("_popupVideoZoomController"), false);
});

import {
  buildVideoOptionsForView,
  createVideoElement,
  mountNodeIntoSlot,
} from "../../shared/media/video-factory.js";
import { isM3u8Url } from "../../shared/media/url-utils.js";
import { resolveDisplayedFrameDimensions } from "../../shared/media/frame-geometry.js";
import { RECORDING_HLS_JS_ASSET_NAME } from "../../release-artifacts.mjs";
import { isIOS } from "../../helpers.js";
import { applyLocalizedText } from "../localization/localized-dom.js";
import {
  buildPopupClipRenderPlan,
  buildPopupCarouselSelectionPlan,
  buildPopupEventRecordingRenderPlan,
  buildPopupRecordingRenderPlan,
  buildPopupRecordingScrubInitPlan,
  buildPopupRecordingSourceAttemptPlan,
  buildPopupSnapshotRenderPlan,
  isCardViewDrawerPopupPresentation,
  POPUP_MEDIA_PLAYBACK_WINDOW,
  resolvePopupMediaPostRenderPlan,
  resolvePopupMediaRenderPlan,
  resolvePopupRecordingLoadOutcomePlan,
  resolvePopupRecordingSeekListenerPlan,
} from "./media.js";
import {
  buildRecordingPlaybackPlan,
  shouldPreferRecordingHls,
} from "../recordings/index.js";
import {
  resolveFrigateEventPrePostRollRange,
} from "../../integrations/frigate/event-media.js";
import {
  POPUP_VIEW_INITIAL_MAX_HEIGHT_RATIO,
  POPUP_VIEW_MAX_HEIGHT_DVH,
  PopupViewResizeController,
  createPopupViewResizeGrip,
  placePopupViewResizeGrip,
  resolvePopupViewAvailableMaxHeight,
} from "./view-resize.ctrl.js";

const RECORDING_HLS_JS_INTEGRITY =
  "sha384-iZBI1/lW9u8FcBjxuQ8nPTsU7TXhZNtzkV8H3gQHSTgz+VYQoKWqGlBHqhO84alJ";
const RECORDING_HLS_JS_CTOR = Symbol.for(
  "frigate-view-card.recording-hls-1.6.15",
);
const MOBILE_POPUP_STAGE_HEIGHT_RATIO = 9 / 16;
const RECORDING_ALIGNMENT_TIMEOUT_MS = 750;

export const resolveRecordingHlsJsUrl = (moduleUrl = import.meta.url) =>
  new URL(`./${RECORDING_HLS_JS_ASSET_NAME}`, moduleUrl).href;

export const resolvePopupMediaSizing = (media = null) => {
  const { width, height } = resolveDisplayedFrameDimensions(media);
  if (width <= 0 || height <= 0) return null;
  const naturalHeightRatio = height / width;
  const initialHeightRatio = Math.min(
    naturalHeightRatio,
    POPUP_VIEW_INITIAL_MAX_HEIGHT_RATIO,
  );
  const initialHeightCapped =
    naturalHeightRatio > POPUP_VIEW_INITIAL_MAX_HEIGHT_RATIO;
  const ratio = 1 / initialHeightRatio;
  return {
    aspectRatio: initialHeightCapped ? "4 / 3" : `${width} / ${height}`,
    maxWidth: `${Math.round(ratio * POPUP_VIEW_MAX_HEIGHT_DVH * 1000) / 1000}dvh`,
    initialHeightCapped,
  };
};

export const bindPopupMediaSizing = ({
  viewer = null,
  media = null,
  controls = null,
} = {}) => {
  const style = viewer?.style;
  if (!style || !media) return () => {};
  const controlsStyle = controls?.style;

  viewer.classList?.remove?.("popup-media-ratio-ready");
  viewer.classList?.remove?.("popup-media-height-capped");
  style.removeProperty?.("--popup-media-aspect-ratio");
  style.removeProperty?.("--popup-media-max-width");
  controlsStyle?.removeProperty?.("--popup-media-max-width");
  const sync = () => {
    const sizing = resolvePopupMediaSizing(media);
    if (!sizing) return false;
    style.setProperty?.("--popup-media-aspect-ratio", sizing.aspectRatio);
    style.setProperty?.("--popup-media-max-width", sizing.maxWidth);
    controlsStyle?.setProperty?.("--popup-media-max-width", sizing.maxWidth);
    viewer.classList?.add?.("popup-media-ratio-ready");
    if (sizing.initialHeightCapped) {
      viewer.classList?.add?.("popup-media-height-capped");
    } else {
      viewer.classList?.remove?.("popup-media-height-capped");
    }
    return true;
  };
  const events = ["loadedmetadata", "resize", "load"];
  events.forEach((eventName) => media.addEventListener?.(eventName, sync));
  sync();

  return () => {
    events.forEach((eventName) =>
      media.removeEventListener?.(eventName, sync),
    );
    viewer.classList?.remove?.("popup-media-ratio-ready");
    viewer.classList?.remove?.("popup-media-height-capped");
    style.removeProperty?.("--popup-media-aspect-ratio");
    style.removeProperty?.("--popup-media-max-width");
    controlsStyle?.removeProperty?.("--popup-media-max-width");
  };
};

export const bindPopupVideoReadiness = ({ viewer = null, video = null } = {}) => {
  if (!viewer || !video) return () => {};

  let pending = true;
  const reveal = () => {
    if (!pending) return;
    pending = false;
    viewer.classList?.remove?.("popup-media-loading");
  };
  const events = ["loadeddata", "canplay", "playing"];
  viewer.classList?.add?.("popup-media-loading");
  events.forEach((eventName) => video.addEventListener?.(eventName, reveal));
  if (Number(video.readyState || 0) >= 2) reveal();

  return () => {
    events.forEach((eventName) =>
      video.removeEventListener?.(eventName, reveal),
    );
    reveal();
  };
};

export class PopupMediaLoaderController {
  constructor(host, deps = {}) {
    const {
      infoController = host._popupInfoController,
      carouselController = host._popupCarouselController,
      mediaControlsController = host._popupMediaControlsController,
      mediaPresentationController = host._popupMediaPresentationController,
      recordingScrubController = host._popupRecordingScrubController,
      lifecycleController = host._popupLifecycleController,
      ...loaderDeps
    } = deps;
    this._host = host;
    this._infoController = infoController;
    this._carouselController = carouselController;
    this._mediaControlsController = mediaControlsController;
    this._mediaPresentationController = mediaPresentationController;
    this._recordingScrubController = recordingScrubController;
    this._lifecycleController = lifecycleController;
    this._recordingHls = null;
    this._recordingAttemptAbort = null;
    this._transientNoticeTimer = null;
    this._hlsJsCtorPromise = null;
    this._deps = {
      buildVideoOptionsForView,
      createVideoElement,
      mountNodeIntoSlot,
      isIOS,
      isCatalyst: () => host._isCatalyst?.() === true,
      isSafari: () => host._isSafari?.() === true,
      supportsNativeHls: () =>
        host._supportsNativeHlsPlayback?.() === true,
      preferRecordingHls: () =>
        shouldPreferRecordingHls({
          isIOS,
          isFirefox: host._isFirefox?.() === true,
          isEdge: host._isEdge?.() === true,
          isSafari: host._isSafari?.() === true,
        }),
      isEventPrePostRollEnabled: () =>
        host._config?.event_pre_post_roll_enabled === true,
      isMobileTabletViewport: () =>
        host._isMobileTabletViewport?.() === true,
      isMobileDevice: () => host._isLikelyMobileClient?.() === true,
      createPopupViewResizeGrip,
      createPopupViewResizeController: (options) =>
        new PopupViewResizeController(options),
      createElement: (tagName) =>
        globalThis.document?.createElement?.(tagName) || null,
      setTimeout: globalThis.setTimeout?.bind(globalThis),
      clearTimeout: globalThis.clearTimeout?.bind(globalThis),
      resolveRecordingHlsJsUrl,
      resolveRecordingPlaybackAlignment: null,
      ...loaderDeps,
    };
  }

  _bindViewResize({ viewer, media, controls = null }) {
    if (!viewer || !media) return null;
    const zoomController =
      this._mediaPresentationController?.attach?.(media) || null;
    const grip = this._deps.createPopupViewResizeGrip?.(
      globalThis.document,
      this._host._localization?.t,
    );
    if (!grip) return null;
    viewer.appendChild?.(grip);
    const controller = this._deps.createPopupViewResizeController?.({
      viewer,
      media,
      grip,
      controls,
      zoomController,
      initialHeightRatio: this._popupInitialHeightRatio(),
      onHeightChange: ({ height, resized }) => {
        this._lifecycleController?.setCardViewDrawerMediaHeight?.(
          resized ? height : 0,
        );
      },
      getAvailableMaxHeight: () =>
        this._resolveAvailableViewResizeHeight(viewer),
    });
    controller?.bind?.();
    return { controller, grip };
  }

  _resolveAvailableViewResizeHeight(viewer) {
    if (this._host._isCardViewPageActive?.() !== true) return 0;
    if (this._isCardViewDrawerPresentation()) return 0;
    const body = viewer?.closest?.(".popup-body") || null;
    const metadata = this._host._$?.("#popup-info-head") || null;
    const viewerRect = viewer?.getBoundingClientRect?.() || null;
    const bodyRect = body?.getBoundingClientRect?.() || null;
    const metadataRect = metadata?.getBoundingClientRect?.() || null;
    return resolvePopupViewAvailableMaxHeight({
      viewerHeight: viewerRect?.height,
      containerBottom: bodyRect?.bottom,
      keepVisibleBottom: metadataRect?.bottom,
    });
  }

  _placeViewResizeGrip({ viewer, media, grip }) {
    if (!grip) return "none";
    return placePopupViewResizeGrip({
      viewer,
      media,
      grip,
      metadataHost: this._host._$?.("#popup-info-head") || null,
      overlayHost: this._isCardViewDrawerPresentation()
        ? this._host._$?.("#popup-card-view-resize-host") || null
        : null,
      mobileTablet: this._deps.isMobileTabletViewport?.() === true,
    });
  }

  _isCardViewDrawerPresentation() {
    return isCardViewDrawerPopupPresentation(
      this._lifecycleController?.presentation?.(),
    );
  }

  _usesMobileFixedPopupStage() {
    return (
      !this._isCardViewDrawerPresentation() &&
      this._deps.isMobileDevice?.() === true
    );
  }

  _popupInitialHeightRatio() {
    if (this._usesMobileFixedPopupStage()) {
      return MOBILE_POPUP_STAGE_HEIGHT_RATIO;
    }
    if (!this._isCardViewDrawerPresentation()) return 0;
    const rect = this._host._$?.("#live-stage")?.getBoundingClientRect?.();
    const width = Number(rect?.width);
    const height = Number(rect?.height);
    return Number.isFinite(width) && width > 0 && Number.isFinite(height)
      ? height / width
      : 0;
  }

  renderPopupMedia({
    playingId,
    html,
    mediaElement,
    mediaType,
    infoEvent,
    infoOpts,
    onMediaError = null,
    transientNotice = null,
    snapshotPath = "",
  }) {
    const compact = infoOpts?.compact === true;
    const presentation = infoOpts?.presentation || "";
    this._lifecycleController?.setPresentation?.(presentation);
    this._lifecycleController?.setCompact?.(compact);
    this._lifecycleController?.clearMediaCleanup();
    const token = this._nextPlaybackToken();
    if (compact || isCardViewDrawerPopupPresentation(presentation)) {
      this._carouselController?.clear?.();
    }
    this._lifecycleController?.enter();
    const isElement =
      typeof Element !== "undefined" && mediaElement instanceof Element;
    const renderPlan = resolvePopupMediaRenderPlan({
      infoOpts,
      mediaType,
      hasMediaElement: isElement,
      html,
    });
    this._lifecycleController?.setMediaState({
      mediaType: renderPlan.popupMediaType,
      playing: playingId ? { id: playingId } : null,
    });
    const viewer = this._host._$("#viewer");
    this._clearTransientNotice();
    const mobileFixedStage = this._usesMobileFixedPopupStage();
    viewer.classList?.toggle?.(
      "popup-media-mobile-fixed-stage",
      mobileFixedStage,
    );
    viewer.innerHTML = "";
    if (renderPlan.shouldAppendMediaElement) {
      viewer.appendChild(mediaElement);
    } else {
      viewer.innerHTML = renderPlan.viewerHtml;
    }
    this._mountTransientNotice(viewer, transientNotice);
    applyLocalizedText(viewer, this._host._localization?.t);
    const popup = this._host._$?.("#myPopup") || null;
    const body = popup?.querySelector(".popup-body");
    if (body) body.scrollTop = 0;
    const video = viewer.querySelector("video");
    const snapshot = viewer.querySelector("img.snap");
    const displayedMedia = video || snapshot;
    const controls = this._host._$?.("#popup-media-controls");
    const clearMediaSizing = bindPopupMediaSizing({
      viewer,
      media: displayedMedia,
      controls,
    });
    const clearVideoReadiness = bindPopupVideoReadiness({ viewer, video });
    const viewResize = this._bindViewResize({
      viewer,
      media: displayedMedia,
      controls,
    });
    const guardedMediaError =
      displayedMedia && typeof onMediaError === "function"
        ? () => {
            if (this._isPlaybackTokenCurrent(token)) onMediaError();
          }
        : null;
    if (guardedMediaError) {
      displayedMedia.addEventListener?.("error", guardedMediaError, {
        once: true,
      });
    }
    if (snapshot && snapshotPath) {
      void this._setSnapshotSource(
        snapshot, snapshotPath, token, guardedMediaError,
      );
    }
    this._lifecycleController?.setMediaCleanup?.(() => {
      viewResize?.controller?.dispose?.();
      clearMediaSizing();
      clearVideoReadiness();
      viewer.classList?.remove?.("popup-media-mobile-fixed-stage");
      if (guardedMediaError) {
        displayedMedia?.removeEventListener?.("error", guardedMediaError);
      }
    });
    const postRenderPlan = resolvePopupMediaPostRenderPlan({
      popupMediaType: renderPlan.popupMediaType,
      activeId: playingId || "",
      hasVideo: !!video,
      compact,
      presentation,
    });
    if (postRenderPlan.shouldEnsureAirPlayButton) {
      this._mediaControlsController?.ensurePlaybackButtons(
        postRenderPlan.airPlayMediaType,
      );
    }
    if (postRenderPlan.shouldInitPopupMediaControls) {
      this._mediaControlsController?.initialize(
        video,
        renderPlan.popupMediaType,
      );
    } else if (postRenderPlan.shouldResetControlsWithoutVideo) {
      this._mediaControlsController?.resetWithoutVideo(renderPlan.controlsPlan);
    }
    if (postRenderPlan.shouldRenderInfo) {
      this._infoController?.render(infoEvent, infoOpts);
    }
    this._placeViewResizeGrip({
      viewer,
      media: displayedMedia,
      grip: viewResize?.grip,
    });
    if (postRenderPlan.shouldRenderCarousel) {
      this._carouselController?.render(
        postRenderPlan.carouselMediaType,
        postRenderPlan.carouselActiveId,
      );
    }
    if (postRenderPlan.shouldScheduleRotateOverlay) {
      this._host._scheduleRotateOverlayUpdate();
    }
    if (postRenderPlan.shouldShowPopupControls) {
      this._mediaControlsController?.showTemporarily();
    }
    this._host._preparePopupPlaybackTarget?.();
  }

  _mountTransientNotice(viewer, notice) {
    if (!viewer || !notice) return;
    const container = this._deps.createElement?.("div");
    const title = this._deps.createElement?.("strong");
    const detail = this._deps.createElement?.("span");
    if (!container || !title || !detail) return;

    container.className = "popup-media-fallback-notice";
    container.setAttribute?.("role", "status");
    container.setAttribute?.("aria-live", "polite");
    title.textContent = notice.title;
    title.setAttribute?.("data-fvc-i18n", notice.titleKey);
    detail.textContent = notice.detail;
    detail.setAttribute?.("data-fvc-i18n", notice.detailKey);
    container.append?.(title, detail);
    viewer.appendChild?.(container);

    const duration = Math.max(1, Number(notice.duration) || 3500);
    this._transientNoticeTimer = this._deps.setTimeout?.(() => {
      container.remove?.();
      this._transientNoticeTimer = null;
    }, duration) ?? null;
  }

  _clearTransientNotice() {
    if (this._transientNoticeTimer !== null) {
      this._deps.clearTimeout?.(this._transientNoticeTimer);
      this._transientNoticeTimer = null;
    }
  }

  buildPopupVideo(src, { autoplay = true, muted = true } = {}) {
    const sourceOptions = typeof src === "string" ? { src } : {};
    return this._deps.createVideoElement(
      this._deps.buildVideoOptionsForView(
        "popup",
        {
          autoplay,
          muted,
          controls: false,
          preload: "auto",
          allowRemotePlayback:
            this._deps.isIOS || this._deps.isSafari(),
          ...sourceOptions,
        },
        { scopeKey: this._host },
      ),
    );
  }

  buildPopupClipSrc(id, file, camera = "", event = null) {
    return (
      this._host._frigateMediaResolverController?.eventClipPath(id, file, camera, event) ||
      this._host._mediaForCamera?.(id, file, camera) ||
      this._host._media(id, file)
    );
  }

  buildPopupSnapshotSrc(event) {
    return (
      this._host._mediaForCamera?.(
        event?.id,
        "snapshot.jpg",
        event?.camera,
      ) || this._host._media(event?.id, "snapshot.jpg")
    );
  }

  _resolveEventMediaSource(path) {
    return (
      this._host._frigateMediaResolverController?.signEventMediaPath(path) ?? path
    );
  }

  async _setSnapshotSource(snapshot, path, token, onError) {
    const source = await this._resolveEventMediaSource(path);
    if (!this._isPlaybackTokenCurrent(token)) return;
    if (source) snapshot.src = source;
    else onError?.();
  }

  _resolveEventRecordingRange(event, opts = {}) {
    return resolveFrigateEventPrePostRollRange({
      event,
      enabled:
        opts.skipPrePostRoll !== true &&
        this._deps.isEventPrePostRollEnabled(),
    });
  }

  _withAlertReview(event, opts = {}) {
    if (String(opts.mediaType || "").toLowerCase() !== "alert") return opts;
    if (opts.review) return opts;
    const review =
      this._host._browseCollectionController?.findReviewForEvent?.(event) ||
      null;
    return review ? { ...opts, review } : opts;
  }

  showClip(event, opts = {}) {
    const resolvedOpts = this._withAlertReview(event, opts);
    const range = this._resolveEventRecordingRange(event, resolvedOpts);
    if (range) {
      return this.showEventRecording(event, resolvedOpts, range);
    }
    return this._showDirectClip(event, resolvedOpts);
  }

  async _showDirectClip(
    event,
    opts = {},
    { id = event?.id || "", includeLookupInfo = false } = {},
  ) {
    const showFallbackNotice = opts.showEventClipFallbackNotice === true;
    const directClipOpts = { ...opts };
    delete directClipOpts.showEventClipFallbackNotice;
    const fallbackEvent =
      event || {
        id,
        camera: opts.camera || "",
        start_time: opts.startTime,
        has_clip: true,
      };
    const renderPlan = buildPopupClipRenderPlan({
      id,
      opts: directClipOpts,
      infoEvent: event,
      isIos: this._deps.isIOS,
      isCatalyst: this._deps.isCatalyst(),
      isSafari: this._deps.isSafari(),
      supportsNativeHls:
        this._deps.isSafari() && this._deps.supportsNativeHls(),
      includeLookupInfo,
    });
    const requestToken = this._nextPlaybackToken();
    const path = this.buildPopupClipSrc(
      id,
      renderPlan.mediaFile,
      event?.camera || opts.camera,
      event,
    );
    const hlsCtorPromise = isM3u8Url(path) ? this.prepareRecordingPlayback() : null;
    const src = await this._resolveEventMediaSource(path);
    if (!this._isPlaybackTokenCurrent(requestToken)) return false;
    if (!src) {
      this.showUnavailableClipFallback(fallbackEvent, directClipOpts);
      return false;
    }
    const video = this.buildPopupVideo(
      isM3u8Url(src) ? undefined : src,
    );
    this.renderPopupMedia({
      playingId: renderPlan.playingId,
      mediaElement: video,
      mediaType: renderPlan.mediaType,
      infoEvent: renderPlan.infoEvent,
      infoOpts: renderPlan.infoOpts,
      transientNotice: showFallbackNotice
        ? {
            title: "Showing event clip",
            titleKey: "runtime.popup.eventClipFallbackTitle",
            detail: "Extended playback was unavailable.",
            detailKey: "runtime.popup.eventClipFallbackDetail",
            duration: 3500,
          }
        : null,
      onMediaError: isM3u8Url(src)
        ? null
        : () =>
            this.showUnavailableClipFallback(fallbackEvent, directClipOpts),
    });
    if (!isM3u8Url(src)) return true;

    const token = Number(this._host?._playSeq);
    const playable = await this.tryRecordingSource(video, src, {
      hlsCtorPromise,
      playbackToken: token,
    });
    if (!this._isPlaybackTokenCurrent(token)) return false;
    if (playable) return true;

    this.clearRecordingTransport();
    this.showUnavailableClipFallback(fallbackEvent, directClipOpts);
    return false;
  }

  async showClipById(id, opts = {}) {
    if (!id) return;
    const event = this._host._findEventById(id);
    const resolvedOpts = this._withAlertReview(event || id, opts);
    const range = this._resolveEventRecordingRange(event, resolvedOpts);
    if (range) {
      return await this.showEventRecording(event, resolvedOpts, range);
    }
    return await this._showDirectClip(event, resolvedOpts, {
      id,
      includeLookupInfo: true,
    });
  }

  showSnapshot(event, opts = {}) {
    const renderPlan = buildPopupSnapshotRenderPlan({ event, opts });
    this.renderPopupMedia({
      playingId: renderPlan.playingId,
      html: '<img class="snap">',
      snapshotPath: this.buildPopupSnapshotSrc(event),
      mediaType: renderPlan.mediaType,
      infoEvent: renderPlan.infoEvent,
      infoOpts: renderPlan.infoOpts,
      onMediaError: () =>
        this.showUnavailableMedia(event, opts, {
          unavailableType: "snapshot",
          hasClip: event?.has_clip === true,
        }),
    });
  }

  showUnavailableClipFallback(event, opts = {}) {
    if (!event?.id) {
      this.showUnavailableMedia(event, opts, {
        unavailableType: "media",
        hasClip: false,
      });
      return;
    }

    const mediaType = opts.mediaType || "clip";
    this.renderPopupMedia({
      playingId: event.id,
      html: `
        <img class="snap">
        <div class="popup-media-fallback-notice" role="status" aria-live="polite">
          <strong data-fvc-i18n="runtime.popup.clipUnavailable">Clip unavailable</strong>
          <span data-fvc-i18n="runtime.popup.clipFallbackDetail">Showing the event snapshot. Frigate reported a clip for this event, but playback could not be loaded.</span>
        </div>`,
      snapshotPath: this.buildPopupSnapshotSrc(event),
      mediaType,
      infoEvent: event,
      infoOpts: {
        ...opts,
        mediaType,
        displayMediaType: "snapshot",
        hasClip: false,
        hasSnapshot: true,
      },
      onMediaError: () =>
        this.showUnavailableMedia(event, opts, {
          unavailableType: "media",
          hasClip: false,
        }),
    });
  }

  showUnavailableMedia(
    event,
    opts = {},
    { unavailableType = "media", hasClip = false } = {},
  ) {
    const mediaType = opts.mediaType || unavailableType;
    const snapshotOnly = unavailableType === "snapshot";
    const title = snapshotOnly
      ? "Snapshot unavailable"
      : "Media unavailable";
    const titleKey = snapshotOnly
      ? "runtime.popup.snapshotUnavailable"
      : "runtime.popup.mediaUnavailable";
    const detail = snapshotOnly
      ? "The requested snapshot could not be loaded from Frigate."
      : "Frigate reported media for this event, but neither the clip nor snapshot could be loaded.";
    const detailKey = snapshotOnly
      ? "runtime.popup.snapshotUnavailableDetail"
      : "runtime.popup.mediaUnavailableDetail";
    this.renderPopupMedia({
      playingId: event?.id || "",
      html: `
        <div class="popup-media-unavailable" role="status" aria-live="polite">
          <strong data-fvc-i18n="${titleKey}">${title}</strong>
          <span data-fvc-i18n="${detailKey}">${detail}</span>
          <span data-fvc-i18n="runtime.popup.retentionDetail">Media may be missing, may have changed, or may have been removed according to the retention policy configured for this camera. Review the camera's recording retention settings in Frigate.</span>
        </div>`,
      mediaType,
      infoEvent: event,
      infoOpts: {
        ...opts,
        mediaType,
        displayMediaType: snapshotOnly ? "snapshot" : "media",
        hasClip,
        hasSnapshot: false,
      },
    });
  }

  showCarouselEventById(id, mediaType = "", opts = {}) {
    if (!id) return false;
    const event = this._host._findEventById(id);
    const selectionPlan = buildPopupCarouselSelectionPlan({
      event,
      mediaType,
    });
    if (!selectionPlan) return false;
    const presentation =
      opts.presentation || this._lifecycleController?.presentation?.() || "";
    if (selectionPlan.kind === "snapshot") {
      this.showSnapshot(event, {
        mediaType: selectionPlan.mediaType,
        compact: opts.compact === true,
        ...(presentation ? { presentation } : {}),
      });
    } else {
      this.showClip(event, {
        mediaType: selectionPlan.mediaType,
        compact: opts.compact === true,
        ...(presentation ? { presentation } : {}),
      });
    }
    return true;
  }

  async tryRecordingSource(
    video,
    src,
    {
      autoplay = true,
      timeoutMs = 9000,
      hlsCtorPromise = null,
      playbackToken = null,
      startPosition = 0,
    } = {},
  ) {
    if (!video || !src) return false;
    const isHlsSource = isM3u8Url(src);
    this.clearRecordingTransport();

    let HlsCtor = null;
    if (isHlsSource && !this._deps.isCatalyst()) {
      try {
        HlsCtor = await (hlsCtorPromise || this._getHlsJsCtor());
      } catch (_) {
        HlsCtor = null;
      }
    }
    if (playbackToken !== null && !this._isPlaybackTokenCurrent(playbackToken)) {
      return false;
    }
    const usesHlsJs = isHlsSource && HlsCtor?.isSupported?.() === true;

    return await new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(ok);
      };
      const onReady = async () => {
        const desiredStart = Math.max(0, Number(startPosition) || 0);
        if (
          desiredStart > 0 &&
          Math.abs(Number(video.currentTime || 0) - desiredStart) > 0.05
        ) {
          try {
            video.currentTime = desiredStart;
          } catch (_) {}
        }
        if (!autoplay) {
          finish(true);
          return;
        }
        try {
          await video.play?.();
          finish(true);
        } catch (_) {
          finish(true);
        }
      };
      const onErr = () => finish(false);
      let abortAttempt = null;
      const cleanup = () => {
        if (timer !== null) clearTimeout(timer);
        if (this._recordingAttemptAbort === abortAttempt) {
          this._recordingAttemptAbort = null;
        }
        video.removeEventListener("loadedmetadata", onReady);
        video.removeEventListener("canplay", onReady);
        video.removeEventListener("error", onErr);
      };
      // Frigate lets HLS.js own its request retry lifecycle. A short outer
      // timeout aborts healthy remote iOS requests before the proxy completes.
      const timer = usesHlsJs
        ? null
        : setTimeout(() => finish(false), timeoutMs);
      abortAttempt = () => finish(false);
      this._recordingAttemptAbort = abortAttempt;

      video.addEventListener("loadedmetadata", onReady, { once: true });
      video.addEventListener("canplay", onReady, { once: true });
      video.addEventListener("error", onErr, { once: true });

      const boot = async () => {
        try {
          if (!isHlsSource) {
            video.src = src;
            video.load();
            return;
          }

          if (usesHlsJs) {
            const hls = new HlsCtor({
              ...(Number(startPosition) > 0
                ? { startPosition: Number(startPosition) }
                : {}),
              backBufferLength: 60,
              progressive: true,
              fragLoadingTimeOut: 30_000,
              manifestLoadingTimeOut: 30_000,
              levelLoadingTimeOut: 30_000,
              lowLatencyMode: false,
              preferManagedMediaSource: true,
            });
            this._recordingHls = hls;
            hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
              if (data?.fatal) finish(false);
            });
            hls.on(HlsCtor.Events.MEDIA_ATTACHED, () => {
              hls.loadSource(src);
            });
            hls.attachMedia(video);
            return;
          }

          const canNativeHls = !!video.canPlayType(
            "application/vnd.apple.mpegurl",
          );
          if (!canNativeHls) {
            finish(false);
            return;
          }
          video.src = src;
          video.load();
        } catch (_) {
          finish(false);
        }
      };
      void boot();
    });
  }

  async showRecording(start, end, opts = {}) {
    return await this._showRecordingRange(start, end, {
      fallbackOpts: opts,
      compact: opts.compact === true,
    });
  }

  async showEventRecording(event, opts, range) {
    return await this._showRecordingRange(range.start, range.end, {
      event,
      mediaType: opts.mediaType || "clip",
      fallbackOpts: opts,
      range,
    });
  }

  async _resolveRecordingPlaybackAlignment(options) {
    const resolver = this._deps.resolveRecordingPlaybackAlignment;
    if (typeof resolver !== "function") return null;

    let timeout = null;
    try {
      return await Promise.race([
        Promise.resolve(resolver(options)).catch(() => null),
        new Promise((resolve) => {
          timeout = setTimeout(
            () => resolve(null),
            RECORDING_ALIGNMENT_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timeout !== null) clearTimeout(timeout);
    }
  }

  async _showRecordingRange(
    start,
    end,
    {
      event = null,
      mediaType = "recording",
      fallbackOpts = {},
      range = null,
      compact = fallbackOpts?.compact === true,
    } = {},
  ) {
    const presentation = fallbackOpts?.presentation || "";
    this._lifecycleController?.setPresentation?.(presentation);
    this._lifecycleController?.setCompact?.(compact);
    this._lifecycleController?.clearMediaCleanup();
    const token = this._nextPlaybackToken();
    this._lifecycleController?.enter();
    const activeContext = this._host._cc();
    const eventContext = event?.camera
      ? this._host._frigateContextForCameraName?.(event.camera)
      : null;
    const providedContext =
      fallbackOpts?.clientId && fallbackOpts?.camera
        ? {
            clientId: fallbackOpts.clientId,
            cam: fallbackOpts.camera,
          }
        : null;
    const { clientId, cam: activeCamera } =
      eventContext || providedContext || activeContext;
    const cam = event?.camera || fallbackOpts?.camera || activeCamera;
    const alignmentPromise = event
      ? this._resolveRecordingPlaybackAlignment({ clientId, cam, start, end })
      : null;
    const playbackPlan = buildRecordingPlaybackPlan({
      clientId,
      camera: cam,
      start,
      end,
      preferHls: event ? true : this._deps.preferRecordingHls(),
    });
    const renderPlan = event
      ? buildPopupEventRecordingRenderPlan({
          event,
          opts: { ...fallbackOpts, mediaType },
          range,
          playbackPlan,
        })
      : buildPopupRecordingRenderPlan({
          start,
          end,
          playbackPlan,
          opts: { compact },
        });
    let sourceAttemptPlan = buildPopupRecordingSourceAttemptPlan({
      sourceCandidates: renderPlan.sourceCandidates,
    });
    if (
      event &&
      !compact &&
      !isCardViewDrawerPopupPresentation(presentation)
    ) {
      this._carouselController?.render(
        renderPlan.carouselMediaType,
        renderPlan.carouselActiveId,
      );
    } else {
      this._carouselController?.clear?.();
    }
    const seekListenerPlan = resolvePopupRecordingSeekListenerPlan();
    this._lifecycleController?.setMediaState({
      mediaType: renderPlan.popupMediaType,
      playing: renderPlan.playing,
    });
    this._infoController?.render(renderPlan.infoEvent, renderPlan.infoOpts);
    this._lifecycleController?.setMediaCamera?.(cam);
    const viewer = this._host.shadowRoot.querySelector("#viewer");
    viewer.innerHTML = '<div class="ld" data-fvc-i18n="runtime.popup.loading">Loading…</div>';
    applyLocalizedText(viewer, this._host._localization?.t);
    if (this._host._playSeq !== token) return;
    const video = this._deps.createVideoElement(
      this._deps.buildVideoOptionsForView(
        event ? "popup" : "recording",
        {
          muted: true,
          controls: false,
          preload: event ? "auto" : "metadata",
          allowRemotePlayback:
            this._deps.isIOS || this._deps.isSafari(),
        },
        { scopeKey: this._host },
      ),
    );
    this._deps.mountNodeIntoSlot(viewer, video);
    const clearMediaSizing = bindPopupMediaSizing({
      viewer,
      media: video,
      controls: this._host._$?.("#popup-media-controls"),
    });
    const clearVideoReadiness = bindPopupVideoReadiness({ viewer, video });
    const viewResize = this._bindViewResize({
      viewer,
      media: video,
      controls: this._host._$?.("#popup-media-controls"),
    });
    this._placeViewResizeGrip({
      viewer,
      media: video,
      grip: viewResize?.grip,
    });
    this._mediaControlsController?.ensurePlaybackButtons?.(
      renderPlan.popupMediaType,
    );
    this._mediaControlsController?.initialize?.(
      video,
      renderPlan.popupMediaType,
    );
    this._host._scheduleRotateOverlayUpdate?.();
    this._mediaControlsController?.showTemporarily?.();
    let playable = false;
    let activeSource = "";
    const mediaCleanup = [
      () => viewResize?.controller?.dispose?.(),
      clearMediaSizing,
      clearVideoReadiness,
    ];
    let mediaCleaned = false;
    const runMediaCleanup = () => {
      if (mediaCleaned) return;
      mediaCleaned = true;
      for (const fn of mediaCleanup) {
        try {
          fn();
        } catch (_) {}
      }
    };
    this._lifecycleController?.setMediaCleanup?.(runMediaCleanup);
    const firstSourcePath = sourceAttemptPlan.attempts[0]?.path || "";
    const hlsCtorPromise =
      isM3u8Url(firstSourcePath)
        ? this.prepareRecordingPlayback()
        : null;
    const playbackAlignment = alignmentPromise
      ? await alignmentPromise
      : null;
    if (alignmentPromise && this._host._playSeq !== token) return;
    if (playbackAlignment?.transportStart < Number(start)) {
      const alignedPlaybackPlan = buildRecordingPlaybackPlan({
        clientId,
        camera: cam,
        start: playbackAlignment.transportStart,
        end,
        preferHls: true,
      });
      sourceAttemptPlan = buildPopupRecordingSourceAttemptPlan({
        sourceCandidates: alignedPlaybackPlan.sourceCandidates,
      });
      video[POPUP_MEDIA_PLAYBACK_WINDOW] = {
        start: playbackAlignment.startPosition,
        end:
          playbackAlignment.startPosition +
          playbackAlignment.playbackDuration,
      };
    }
    const scrubInitPlan =
      video && !event
        ? buildPopupRecordingScrubInitPlan({
            clientId,
            cam,
            start,
            chunkEnd: renderPlan.chunkEnd,
            token,
            sourceUrl: "",
          })
        : null;
    if (scrubInitPlan) {
      void this._recordingScrubController?.initialize({
        clientId: scrubInitPlan.clientId,
        cam: scrubInitPlan.cam,
        start: scrubInitPlan.start,
        end: scrubInitPlan.end,
        video,
        token: scrubInitPlan.token,
        sourceUrl: scrubInitPlan.sourceUrl,
      });
    }
    if (video) {
      let resumeAfterNativeSeek = false;
      const onSeeking = () => {
        if (!video.seeking) return;
        if (!video.paused) {
          resumeAfterNativeSeek = true;
          video.pause?.();
        }
      };
      const onSeeked = () => {
        if (!resumeAfterNativeSeek) return;
        resumeAfterNativeSeek = false;
        video.play?.().catch(() => {});
      };
      const seekHandlers = {
        pauseForSeek: onSeeking,
        resumeAfterSeek: onSeeked,
      };
      seekListenerPlan.listeners.forEach(({ type, action }) => {
        video.addEventListener(type, seekHandlers[action]);
        mediaCleanup.push(() =>
          video.removeEventListener(type, seekHandlers[action]),
        );
      });

      for (const attempt of sourceAttemptPlan.attempts) {
        if (this._host._playSeq !== token) return;
        const signed = await this._host._signed(attempt.path);
        if (this._host._playSeq !== token) return;
        playable = await this.tryRecordingSource(video, signed, {
          autoplay: attempt.autoplay,
          hlsCtorPromise: isM3u8Url(attempt.path)
            ? hlsCtorPromise
            : null,
          playbackToken: token,
          startPosition: video[POPUP_MEDIA_PLAYBACK_WINDOW]?.start || 0,
        });
        if (this._host._playSeq !== token) return;
        if (playable) {
          activeSource = signed;
          this._recordingScrubController?.setSourceUrl?.(activeSource);
          break;
        }
      }

      if (!playable) {
        const outcomePlan = resolvePopupRecordingLoadOutcomePlan({
          playable,
          popupMediaType: renderPlan.popupMediaType,
          carouselMediaType: renderPlan.carouselMediaType,
          carouselActiveId: renderPlan.carouselActiveId,
          compact,
          presentation,
        });
        runMediaCleanup();
        if (outcomePlan.shouldShowError) {
          viewer.innerHTML = outcomePlan.errorHtml;
          applyLocalizedText(viewer, this._host._localization?.t);
        }
        this._mediaControlsController?.resetWithoutVideo?.();
        if (outcomePlan.shouldTeardownScrub) {
          this._recordingScrubController?.teardown();
        }
        this.clearRecordingTransport();
        this._mediaPresentationController?.clear?.();
        if (event && this._host._playSeq === token) {
          this._showDirectClip(event, {
            ...fallbackOpts,
            mediaType,
            skipPrePostRoll: true,
            showEventClipFallbackNotice: true,
          });
        }
        return;
      }
    }
    const outcomePlan = resolvePopupRecordingLoadOutcomePlan({
      playable,
      popupMediaType: renderPlan.popupMediaType,
      carouselMediaType: renderPlan.carouselMediaType,
      carouselActiveId: renderPlan.carouselActiveId,
      compact,
      presentation,
    });
    if (outcomePlan.shouldEnsureAirPlayButton) {
      this._mediaControlsController?.syncPlaybackButtons?.();
    }
    if (outcomePlan.shouldScheduleRotateOverlay) {
      this._host._scheduleRotateOverlayUpdate();
    }
    if (video && outcomePlan.shouldInitPopupMediaControls) {
      this._mediaControlsController?.update?.(video);
    }
    if (outcomePlan.shouldRenderCarousel) {
      this._carouselController?.render(
        outcomePlan.carouselMediaType,
        outcomePlan.carouselActiveId,
      );
    }
    if (outcomePlan.shouldShowPopupControls) {
      this._mediaControlsController?.showTemporarily();
    }
    this._host._preparePopupPlaybackTarget?.();
  }

  cancelPendingLoad() {
    this._nextPlaybackToken();
    this._recordingScrubController?.teardown?.();
    this._clearTransientNotice();
    this.clearRecordingTransport();
  }

  clearRecordingTransport() {
    const abortAttempt = this._recordingAttemptAbort;
    this._recordingAttemptAbort = null;
    abortAttempt?.();
    if (!this._recordingHls) return;
    try {
      this._recordingHls.destroy();
    } catch (_) {}
    this._recordingHls = null;
  }

  _nextPlaybackToken() {
    const token = (Number(this._host?._playSeq) || 0) + 1;
    if (this._host) this._host._playSeq = token;
    return token;
  }

  _isPlaybackTokenCurrent(token) {
    return Number(this._host?._playSeq) === Number(token);
  }

  prepareRecordingPlayback() {
    return this._deps.isCatalyst() ? null : this._getHlsJsCtor();
  }

  async _getHlsJsCtor() {
    const hlsWindow = globalThis.window;
    const ownedCtor = hlsWindow?.[RECORDING_HLS_JS_CTOR];
    if (ownedCtor) return ownedCtor;
    if (!this._hlsJsCtorPromise) {
      this._hlsJsCtorPromise = new Promise((resolve) => {
        let scriptSrc = "";
        try {
          scriptSrc = this._deps.resolveRecordingHlsJsUrl?.() || "";
        } catch (_) {
          resolve(null);
          return;
        }
        const script = globalThis.document?.createElement?.("script");
        const head = globalThis.document?.head;
        if (!scriptSrc || !script || !head?.appendChild) {
          resolve(null);
          return;
        }
        const previousCtor = hlsWindow?.Hls;
        const finish = (ctor) => {
          script.onload = null;
          script.onerror = null;
          script.remove?.();
          if (hlsWindow) {
            if (ctor) hlsWindow[RECORDING_HLS_JS_CTOR] = ctor;
            if (previousCtor === undefined) {
              delete hlsWindow.Hls;
            } else {
              hlsWindow.Hls = previousCtor;
            }
          }
          resolve(ctor || null);
        };
        script.src = scriptSrc;
        script.async = true;
        script.integrity = RECORDING_HLS_JS_INTEGRITY;
        script.crossOrigin = "anonymous";
        script.referrerPolicy = "no-referrer";
        script.onload = () => finish(hlsWindow?.Hls);
        script.onerror = () => finish(null);
        head.appendChild(script);
      });
    }
    return await this._hlsJsCtorPromise;
  }
}

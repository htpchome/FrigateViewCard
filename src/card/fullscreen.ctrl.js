import {
  exitDocumentFullscreen,
  findFullscreenVideo,
  findVideoDeep,
  requestMediaFullscreen,
} from "../shared/media/fullscreen.js";
import {
  normalizePageRoute,
  PAGE_IDS,
} from "../features/navigation/router.js";
import { resolveFullscreenButtonVisibility } from "../features/live/rotate-overlay-state.js";

export class CardFullscreenController {
  constructor(
    host,
    {
      exitFullscreen = exitDocumentFullscreen,
      findFullscreenMedia = findFullscreenVideo,
      findNestedVideo = findVideoDeep,
      requestFullscreen = requestMediaFullscreen,
      resolveButtonVisibility = resolveFullscreenButtonVisibility,
      getDocument = () => globalThis.document,
      preferNativeVideoFullscreen = () => host._isCatalyst?.() === true,
      icons = {},
      translate = (key) => key,
    } = {},
  ) {
    this._host = host;
    this._exitFullscreen = exitFullscreen;
    this._findFullscreenMedia = findFullscreenMedia;
    this._findNestedVideo = findNestedVideo;
    this._requestFullscreen = requestFullscreen;
    this._resolveButtonVisibility = resolveButtonVisibility;
    this._getDocument = getDocument;
    this._preferNativeVideoFullscreen = preferNativeVideoFullscreen;
    this._icons = icons;
    this._translate = translate;
  }

  findFullscreenVideo(element) {
    return this._findFullscreenMedia(element);
  }

  findVideoDeep(root, maxDepth = 7) {
    return this._findNestedVideo(root, maxDepth);
  }

  requestLive() {
    const liveStage = this._host._$("#live-stage");
    const fullscreenTarget =
      this._host._cardViewPageController?.liveFullscreenTarget?.() ||
      liveStage;
    return this.request(fullscreenTarget, {
      preferLive: true,
      preferElementFullscreen: fullscreenTarget !== liveStage,
    });
  }

  request(element, options = {}) {
    if (!element) return false;
    if (this._fullscreenElement()) return this.exit();
    let video = options.preferLive
      ? this.findVideoDeep(this._host._$("#engine")) ||
        this.findVideoDeep(this._host._engine)
      : null;
    if (!video) video = this.findFullscreenVideo(element);
    if (!video) video = this.findVideoDeep(element);
    const preferNativeVideoFullscreen =
      this._preferNativeVideoFullscreen?.() === true;
    return this._requestFullscreen({
      element,
      video,
      preferElementFullscreen:
        options.preferElementFullscreen === true,
      preferNativeVideoFullscreen,
      preserveNativeVideoMutedState: preferNativeVideoFullscreen,
      onNativeVideoMutedStateChange: (muted) => {
        if (!options.preferLive) return;
        this._host._applyLiveMuteChange?.(muted, {
          source: "native-fullscreen",
        });
      },
      onBeginNativeVideoFullscreen: (fullscreenVideo) => {
        if (!options.preferLive) return;
        this._host._liveFullscreenLifecycleController?.beginNativeVideoFullscreen(
          fullscreenVideo,
        );
      },
      onBeginDocumentFullscreen: (fullscreenVideo) => {
        if (!options.preferLive) return;
        this._host._liveFullscreenLifecycleController?.beginDocumentFullscreen(
          fullscreenVideo,
        );
      },
      onRequestFailure: options.preferLive
        ? () => this._host._liveFullscreenLifecycleController?.cancel()
        : null,
    });
  }

  exit() {
    return this._exitFullscreen(
      this._host.ownerDocument || this._getDocument?.(),
    );
  }

  _fullscreenElement() {
    const documentTarget = this._getDocument?.();
    return (
      documentTarget?.fullscreenElement ||
      documentTarget?.webkitFullscreenElement ||
      null
    );
  }

  _syncTogglePresentation(button, isFullscreen, enterTranslationKey) {
    if (!button) return;
    const translationKey = isFullscreen
      ? "runtime.cardView.exitFullscreen"
      : enterTranslationKey;
    const fallbackLabel = isFullscreen ? "Exit Fullscreen" : "Fullscreen";
    const translatedLabel = this._translate?.(translationKey);
    const label =
      translatedLabel && translatedLabel !== translationKey
        ? translatedLabel
        : fallbackLabel;
    button.innerHTML = isFullscreen
      ? this._icons.fullscreenExit || ""
      : this._icons.expand || "";
    button.title = label;
    button.setAttribute?.("aria-label", label);
    button.setAttribute?.("aria-pressed", String(isFullscreen));
    button.setAttribute?.("data-fvc-i18n-title", translationKey);
    button.setAttribute?.("data-fvc-i18n-aria-label", translationKey);
    button.classList?.toggle?.("is-fullscreen-exit", isFullscreen);
  }

  syncButtonVisibility() {
    const host = this._host;
    const liveButton = host._$("#live-fs-btn");
    const popupControlsButton = host._$("#popup-media-fs");
    const popupMobileButton = host._$("#popup-mobile-fs-btn");
    const popupOpen = host._$("#myPopup")?.classList.contains("is-open");
    const fullscreenElement = this._fullscreenElement();
    const isFullscreen = Boolean(fullscreenElement);
    const pageId = normalizePageRoute(host._pageId);
    const visibility = this._resolveButtonVisibility({
      popupOpen: Boolean(popupOpen),
      isFullscreen,
      inGridMode: host._viewMode === "grid",
      isMobileTabletViewport: host._isMobileTabletViewport(),
      showLiveFullscreenOnMobile:
        pageId === PAGE_IDS.singleView ||
        pageId === PAGE_IDS.mobileView ||
        pageId === PAGE_IDS.cardView,
    });
    if (liveButton) liveButton.hidden = visibility.liveButtonHidden;
    if (popupControlsButton) {
      popupControlsButton.hidden =
        visibility.popupControlsFullscreenHidden;
    }
    if (popupMobileButton) {
      popupMobileButton.hidden = visibility.popupMobileFullscreenHidden;
    }
    this._syncTogglePresentation(
      liveButton,
      isFullscreen,
      "runtime.live.fullscreen",
    );
    this._syncTogglePresentation(
      popupControlsButton,
      isFullscreen,
      "runtime.popup.fullscreen",
    );
    this._syncTogglePresentation(
      popupMobileButton,
      isFullscreen,
      "runtime.popup.fullscreen",
    );
    host._syncTakeSnapshotButtonVisibility();
    return visibility;
  }
}

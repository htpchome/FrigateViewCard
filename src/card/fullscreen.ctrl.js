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
      isAndroidDevice = () => host._isAndroid?.() === true,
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
    this._isAndroidDevice = isAndroidDevice;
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

  handleExitClick(event, target) {
    if (!target?.closest?.("[data-android-fullscreen-exit]")) return false;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    this.exit();
    return true;
  }

  syncButtonVisibility() {
    const host = this._host;
    const liveButton = host._$("#live-fs-btn");
    const popupControlsButton = host._$("#popup-media-fs");
    const popupMobileButton = host._$("#popup-mobile-fs-btn");
    const popupOpen = host._$("#myPopup")?.classList.contains("is-open");
    const documentTarget = this._getDocument?.();
    const fullscreenElement =
      documentTarget?.fullscreenElement ||
      documentTarget?.webkitFullscreenElement ||
      null;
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
    const showAndroidExit =
      isFullscreen &&
      this._isAndroidDevice?.() === true &&
      !fullscreenElement?.querySelector?.(
        "[data-card-view-native-fullscreen-exit]",
      );
    host.shadowRoot
      ?.querySelectorAll?.("[data-android-fullscreen-exit]")
      ?.forEach?.((button) => {
        button.hidden = !(
          showAndroidExit && fullscreenElement?.contains?.(button)
        );
      });
    host._syncTakeSnapshotButtonVisibility();
    return visibility;
  }
}

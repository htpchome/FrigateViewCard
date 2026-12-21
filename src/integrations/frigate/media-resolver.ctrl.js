import { flattenCameraMembers } from "../../features/camera-groups/model.js";
import {
  buildFrigateEventVodPath,
  buildFrigateNotificationMediaPath,
  buildFrigateReviewThumbnailPath,
} from "./url.js";
import {
  buildFrigateReceiverMediaPath,
  buildFrigateReceiverPlaybackContext,
} from "./receiver-media.js";
import { resolveAbsoluteReceiverSourceUrl } from "../home-assistant/receiver-source.js";

export class FrigateMediaResolverController {
  constructor(host) {
    this._host = host;
  }

  contextForCameraName(cameraName = "") {
    const target = String(cameraName || "").trim();
    if (!target) return null;
    for (const camera of flattenCameraMembers(this._host._config?.cameras)) {
      const context = this._host._camCache?.[camera.entity];
      if (
        String(context?.cam || "").trim() === target ||
        String(camera.entity || "").trim() === target
      ) {
        return context || null;
      }
    }
    return null;
  }

  notificationMediaPath(id, file, download = false) {
    return buildFrigateNotificationMediaPath({
      clientId: this._host._cc().clientId,
      eventId: id,
      file,
      download,
    });
  }

  notificationMediaPathForCamera(
    id,
    file,
    cameraName = "",
    download = false,
  ) {
    const context = this.contextForCameraName(cameraName) || this._host._cc();
    return buildFrigateNotificationMediaPath({
      clientId: context?.clientId || "",
      eventId: id,
      file,
      download,
    });
  }

  reviewThumbnailPath(review, cameraName = "") {
    const targetCamera = String(cameraName || review?.camera || "").trim();
    const context =
      this.contextForCameraName(targetCamera) || this._host._cc();
    return buildFrigateReviewThumbnailPath({
      clientId: context?.clientId || "",
      reviewId: review?.id || "",
      camera: targetCamera,
    });
  }

  eventClipPath(id, file, cameraName, event = null) {
    if (file !== "index.m3u8") {
      return this.notificationMediaPathForCamera(id, file, cameraName);
    }
    const context = this.contextForCameraName(cameraName) || this._host._cc();
    return buildFrigateEventVodPath({
      clientId: context?.clientId,
      eventId: id,
      camera: cameraName || context?.cam,
      start: event?.start_time,
      end: event?.end_time,
    });
  }

  async signEventMediaPath(path, expires = 3600) {
    if (!path) return "";
    const signed = await this._host._signed(path, expires);
    return signed && signed !== path ? signed : "";
  }

  signEventThumbnailPath = (path) => this.signEventMediaPath(path, 300);

  async receiverPlaybackSource(context = {}) {
    const media = buildFrigateReceiverMediaPath(context);
    if (!media.ok) return media;
    const signedPath = await this._host._signed(media.path);
    const baseUrl =
      this._host._hass?.config?.internal_url ||
      this._host._hass?.config?.external_url ||
      this._host._hass?.hassUrl?.("/") ||
      (typeof window !== "undefined" ? window.location.href : "");
    const url = resolveAbsoluteReceiverSourceUrl(
      signedPath || media.path,
      baseUrl,
    );
    if (!url) {
      return {
        ok: false,
        message: "The receiver video URL could not be prepared.",
      };
    }
    return {
      ok: true,
      url,
      contentType: media.contentType,
      title: context.title,
      ttlMs: 30 * 60 * 1000,
    };
  }

  receiverPlaybackContext(options = {}) {
    return buildFrigateReceiverPlaybackContext(options);
  }
}

import { escapeHtmlAttribute } from "../../shared/html.js";

const PRIMARY_SOURCE = "data-thumb-primary-src";
const FALLBACK_SOURCE = "data-thumb-fallback-src";
const imageStates = new WeakMap();
const rootObservers = new WeakMap();

export function buildBrowseThumbnailImageMarkup({
  src = "",
  fallbackSrc = "",
  thumbId = "",
  drawer = false,
} = {}) {
  if (!src) return "";
  const fallbackAttribute = fallbackSrc && fallbackSrc !== src
    ? ` ${FALLBACK_SOURCE}="${escapeHtmlAttribute(fallbackSrc)}"`
    : "";
  const drawerAttribute = drawer ? " data-card-view-media-thumbnail" : "";
  return `<img ${PRIMARY_SOURCE}="${escapeHtmlAttribute(src)}" data-thumb-id="${escapeHtmlAttribute(thumbId)}"${fallbackAttribute}${drawerAttribute} loading="lazy" decoding="async" alt="">`;
}

function showPlaceholder(image, show) {
  image.style.display = show ? "none" : "";
  if (image.nextElementSibling?.classList?.contains("tph")) {
    image.nextElementSibling.style.display = show ? "flex" : "none";
  }
}

async function loadThumbnail(image, state, path, fallback = false) {
  const request = { path, fallback };
  state.request = request;
  state.failed = false;
  const source = await state.signPath(path);
  if (state.request !== request || !image.isConnected) return;
  if (!source) {
    handleThumbnailError(image, state);
    return;
  }
  showPlaceholder(image, false);
  image.src = source;
}

function handleThumbnailError(image, state) {
  const fallback = image.getAttribute(FALLBACK_SOURCE);
  if (fallback && !state.request?.fallback) {
    void loadThumbnail(image, state, fallback, true);
    return;
  }
  state.failed = true;
  showPlaceholder(image, true);
}

function startThumbnail(image, signPath) {
  const state = { signPath, request: null, failed: false };
  imageStates.set(image, state);
  image.addEventListener("error", () => handleThumbnailError(image, state));
  void loadThumbnail(image, state, image.getAttribute(PRIMARY_SOURCE));
}

export function loadBrowseThumbnails(root, signPath) {
  if (!signPath) return;
  const images = root?.querySelectorAll?.(`img[${PRIMARY_SOURCE}]`);
  if (!images) return;

  let observer = rootObservers.get(root);
  if (!observer && typeof globalThis.IntersectionObserver === "function") {
    observer = new globalThis.IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !root.contains(target)) continue;
        observer.unobserve(target);
        startThumbnail(target, signPath);
      }
    }, { rootMargin: "160px" });
    rootObservers.set(root, observer);
  }
  observer?.disconnect();

  for (const image of images) {
    const state = imageStates.get(image);
    if (!state) {
      if (observer) observer.observe(image);
      else startThumbnail(image, signPath);
      continue;
    }
    const fallback = image.getAttribute(FALLBACK_SOURCE);
    if (state.request?.fallback && state.request.path !== fallback) {
      void loadThumbnail(image, state, fallback || image.getAttribute(PRIMARY_SOURCE), Boolean(fallback));
    } else if (state.failed && !state.request?.fallback && fallback) {
      void loadThumbnail(image, state, fallback, true);
    }
  }
}

export function syncPreservedBrowseThumbnail(currentImage, nextImage) {
  if (!currentImage || !nextImage) return false;
  if (currentImage.dataset?.thumbId !== nextImage.dataset?.thumbId) return false;
  if (currentImage.getAttribute(PRIMARY_SOURCE) !== nextImage.getAttribute(PRIMARY_SOURCE)) return false;

  const fallback = nextImage.getAttribute(FALLBACK_SOURCE);
  if (fallback) currentImage.setAttribute(FALLBACK_SOURCE, fallback);
  else currentImage.removeAttribute(FALLBACK_SOURCE);

  const placeholder = nextImage.nextElementSibling;
  if (placeholder?.classList?.contains("tph")) {
    placeholder.style.display = currentImage.style.display === "none" ? "flex" : "none";
  }
  return true;
}

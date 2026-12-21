import test from "node:test";
import assert from "node:assert/strict";

import {
  buildBrowseThumbnailImageMarkup,
  loadBrowseThumbnails,
  syncPreservedBrowseThumbnail,
} from "../src/features/browse/thumbnail.tmpl.js";

const primary = "/event/thumbnail.jpg";
const fallback = "/review/front/review_thumbnail.webp";
const createImage = (fallbackSrc = "", { display = "" } = {}) => {
  const attributes = new Map([["data-thumb-primary-src", primary]]);
  if (fallbackSrc) attributes.set("data-thumb-fallback-src", fallbackSrc);
  const image = {
    isConnected: true,
    dataset: { thumbId: "event-1" },
    style: { display },
    nextElementSibling: {
      classList: { contains: (name) => name === "tph" },
      style: { display: display === "none" ? "flex" : "none" },
    },
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    addEventListener: (event, listener) => {
      assert.equal(event, "error");
      image.onError = listener;
    },
  };
  return image;
};

test("thumbnail markup defers both media requests until the URLs can be signed", () => {
  const html = buildBrowseThumbnailImageMarkup({
    src: `${primary}?a=1&b=2`,
    fallbackSrc: fallback,
    thumbId: "event-1",
  });
  assert.doesNotMatch(html, /\ssrc=/);
  assert.match(html, /data-thumb-primary-src="\/event\/thumbnail\.jpg\?a=1&amp;b=2"/);
  assert.match(html, /data-thumb-fallback-src="\/review\/front\/review_thumbnail\.webp"/);
});

test("thumbnail loading signs the primary and its fallback and preserves a failed result", async () => {
  const image = createImage(fallback);
  const root = { querySelectorAll: () => [image] };
  const signedPaths = [];
  const signer = async (path) => {
    signedPaths.push(path);
    return `${path}?authSig=test`;
  };

  loadBrowseThumbnails(root, signer);
  await Promise.resolve();
  assert.equal(image.src, `${primary}?authSig=test`);
  image.onError();
  await Promise.resolve();
  assert.equal(image.src, `${fallback}?authSig=test`);
  image.onError();
  const next = createImage(fallback);
  assert.equal(syncPreservedBrowseThumbnail(image, next), true);
  loadBrowseThumbnails(root, signer);
  assert.deepEqual(signedPaths, [primary, fallback]);
  assert.equal(image.style.display, "none");
  assert.equal(next.nextElementSibling.style.display, "flex");
});

test("a preserved failed thumbnail signs a newly available review fallback", async () => {
  const image = createImage();
  const root = { querySelectorAll: () => [image] };
  const signer = async (path) => path === primary ? "" : `${path}?authSig=test`;

  loadBrowseThumbnails(root, signer);
  await Promise.resolve();
  assert.equal(image.src, undefined);
  assert.equal(image.style.display, "none");

  assert.equal(syncPreservedBrowseThumbnail(image, createImage(fallback)), true);
  loadBrowseThumbnails(root, signer);
  await Promise.resolve();
  assert.equal(image.src, `${fallback}?authSig=test`);
  assert.equal(image.style.display, "");
});

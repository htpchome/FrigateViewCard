# FrigateView Card v1.1.12 release notes

Changes since v1.1.11.

- **Frigate AI analysis:** Added AI titles and detailed analysis across event
  tiles, Timeline, and Card View.
- **Improved recorded-media playback:** Improved alert, clip, and recording
  playback, especially over cellular, VPN, and other remote connections.
- **Faster recordings workflow:** Added progressive recording-list loading,
  faster startup and seeking, and better cache retention.
- **Grid Mode on tablets:** Grid Mode is now available on tablets while
  remaining unavailable on mobile phones. Thanks to
  [@kjappdevelopment](https://github.com/kjappdevelopment) for the core
  contribution.
- **Interface refinements:** Improved theme compatibility, fullscreen controls,
  suspended-camera presentation, popup metadata, and media fallback notices.

## Upgrade notes

Update through the existing **FrigateView Card** listing in HACS, then refresh
the browser. No custom-repository registration is required. For manual
installations, replace every file from `dist/` with files from this release; do
not mix companion or language files from different versions. The card type and
resource filename remain unchanged.

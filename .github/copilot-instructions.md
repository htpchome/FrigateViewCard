# GitHub Copilot Instructions - FrigateView Card

## Project Scope

This repository is a modern JavaScript custom card for Home Assistant.

For architectural rationale and refactor strategy, see `docs/refactor-guidelines.md`. Keep this file focused on hard repository rules.

- Language: JavaScript (ES modules), not TypeScript.
- UI stack: plain Custom Elements, Shadow DOM, and CSS custom properties, not Lit.
- Build output: `dist/frigate-view-card.js` is a generated bundle and must stay aligned with source changes.
- Versioning: bump `src/constants.js` `VERSION` for every behavioral or structural code change.

## Core Coding Standards

- Use standard modern JavaScript with `import` and `export`.
- End statements with semicolons.
- Prefer `const`; use `let` only when reassignment is required.
- Use camelCase for variables, functions, and methods.
- Use kebab-case for custom element names and filename patterns that represent elements or page modules.
- Prefer `async` and `await` over promise chains for primary control flow.
- Use guard clauses instead of deep nesting.
- Keep comments short and focused on why a block exists, not what each line does.
- Add documentation comments only where public API or unusually complex logic benefits from them; do not add JSDoc mechanically.

## Architecture Boundaries

- Treat `ARCHITECTURE.md` as the authoritative ownership contract.
- Keep `src/card/FrigateViewCard.js` focused on card lifecycle, active state,
  high-level composition, transport-mode selection, and event wiring.
- Put live startup, mounting, playback orchestration, and fallback handling in
  `src/features/live/`; put browse loading and windowing in
  `src/features/browse/`; keep integration-specific behavior under
  `src/integrations/`.
- Move deterministic rendering and pure derivation logic into focused helper modules or page controllers.
- If a file needs both layout behavior and server-backed application state, treat it as a controller or model and keep it under `src/features/`.
- If a file is blind to app context and only manipulates data, events, or DOM mechanics, treat it as a shared utility and keep it under `src/shared/`.
- Name new files by stable responsibility, not by temporary placement in the DOM or layout.
- Prefer small, composable helpers over large coupled methods.
- Keep public behavior unchanged unless the task explicitly requests a behavior change.

## Live View And Startup Safety

- Read `docs/live-transport-baseline.md` before changing live transport or
  two-way-talk behavior.
- Do not modify live view mount or playback internals unless the change is explicitly requested or directly fixes a proven defect.
- Preserve startup ordering through explicit controller interfaces: initial
  event window load should complete before live mount.
- Keep Firefox/WebRTC/MSE ordering and fallback race behavior intact unless the task is specifically about that flow.
- Thin compatibility wrappers may remain in `FrigateViewCard` when regressions
  or built-output checks depend on exact method names or literals, but they must
  delegate to the module that owns the behavior and must not accumulate new
  feature logic.

## Rendering And Interaction Rules

- Keep DOM writes intentional and minimal.
- Avoid redundant `innerHTML` rewrites when the rendered result is effectively unchanged.
- Keep thumbnail and media host nodes stable across refreshes, tab switches, and camera switches.
- Camera switches should render cached list data immediately, then refresh in the background.
- Tab switches should update only the affected surface rather than forcing broad rerenders.
- Periodic refresh should not reset browse state when the active window and camera are unchanged.

## Configuration Editor Safety

- Read `docs/config-editor-contract.md` before changing the visual editor,
  configuration serialization, Save-state behavior, or the live editor preview.
- Keep Home Assistant dirty-state notification separate from the card's internal
  visual-preview draft flow.
- Do not emit `config-changed` for every ordinary edit on Home Assistant versions
  that provide dirty-state context; doing so rebuilds preview cards and media.
- Preserve the live engine, media hosts, browse list, scroll state, and active
  camera during ordinary preview-only updates.

## Media And Platform Rules

- On iOS and Mac Catalyst, alerts and clips use the authenticated Frigate VOD
  media playlist (`index.m3u8`).
- Prefer bundled HLS.js for recorded media where supported. Mac Catalyst uses native HLS.
- On iOS, recordings must use m3u8 recording sources only.
- Do not introduce MP4 fallback for iOS recordings.

## Refactor Standards

- Separate data loading, normalization, view-state transitions, and DOM rendering.
- Move deterministic logic into pure utilities that do not read or write `this` when practical.
- Keep class methods primarily for orchestration, minimal state updates, and focused render triggers.
- Avoid hidden side effects and mutation-heavy flows unless they are necessary and well contained.
- Rendering helpers should accept explicit inputs and produce deterministic output for the same inputs.
- When fixing regressions, remove unnecessary complexity before adding new mechanisms.

## Repository Validation

Use the narrowest validation that matches the change.

- For touched source files, prefer `node --check <file>` first.
- When a focused test file exists for the changed surface, run that test before broader validation.
- After structural or behavioral source changes, run `npm run build`.
- For refactor safety, run `node --test tests/refactor-regression.test.mjs` after focused tests and build when the change is compatibility-sensitive.
- Before handing off committable code, run the complete Validate workflow's
  local checks: `npm test`, `npm run test:compat:api`,
  `npm run test:compat:bundle`, and `npm run test:compat:browsers`.
  Focused tests alone do not make a passing handoff. Match CI dependencies,
  resolve failures, and explicitly report any blocked validation. Never present
  local success as proof that a hosted GitHub Actions run passed.

## Release And HACS Publication Gate

- Do not create a release or report that a release/HACS setup is complete until
  the following checks pass.
- FrigateView Card is already accepted and listed in the default HACS store.
  Routine releases must update that existing listing; they must not repeat the
  initial repository-registration or approval process. HACS regularly imports
  new repository metadata and releases, and its **Update information** action
  can be used to request an immediate metadata refresh.
- Confirm the existing HACS listing still resolves to the intended public
  release repository and exposes the expected repository identity and metadata.
  Registration work is required only if the repository identity, ownership, or
  listing itself changes, and must then follow the current HACS migration rules.
- Confirm the release version, Git tag, `src/constants.js`, generated bundle,
  and HACS manifest filename all agree.
- Attach every runtime file from the flat `dist/` package to the GitHub Release
  as an individual release asset. Attaching only `frigate-view-card.js` is
  invalid because the card also requires its lazy-loaded chunks, locales, and
  supporting assets.
- Confirm the release includes the configured HACS main asset
  `frigate-view-card.js`. A tagged source archive alone is not a complete HACS
  release package and cannot provide the asset `download_count` used by HACS.
- Compare the published GitHub Release assets with
  `scripts/list-release-assets.mjs`. Missing or unexpected assets must fail the
  release process.
- After publication, inspect the actual public GitHub Release and verify the
  existing HACS listing discovers the new version and installs through the
  intended release-asset path. A passing listing check, tag, source archive, or
  local build is not sufficient proof of a correct release.
- If any release check cannot be performed or does not pass, stop and report
  the release as incomplete. Never describe a partially verified release or
  HACS setup as fully correct.

## Change Planning Guidance

- Prefer incremental refactor slices over broad rewrites.
- Validate immediately after each meaningful structural edit.
- Do not move risky orchestration code into page modules just to satisfy file-splitting goals.
- If a new helper or file is introduced, keep its ownership boundary obvious from the name and exported API.

## Handoff Guidance

- For every committable turn, include a suggested commit message in the final
  response using `v<VERSION> - <concise description>`, where `<VERSION>` is the
  current value from `src/constants.js`.

# Changelog

All notable changes to ObsYaDisk are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses version numbers in `package.json` and `manifest.json` together.

## [Unreleased]

## [1.3.0-beta.1] - 2026-12-31

### Added

- IDE-style three-way text merge with automatic clean merges, per-block current/incoming/both-in-either-order choices, and persisted common-base snapshots.
- Unit tests for text merging and base snapshot integrity, plus isolated integration tests for synchronization conflict behavior.
- Yandex.Disk folder browser with navigation and new-folder creation in settings.
- Mobile synchronization progress indicator with processed-file count and a stop control.
- Russian and English README files.
- Bilingual synchronization, troubleshooting, and development guides.
- This changelog and an MIT license file.

### Changed

- First-run files with different local and remote content are now conflicts instead of silently overwriting the remote copy.
- Delete/modify situations are conflicts instead of unconditional deletion propagation.
- Unresolved or failed conflict operations no longer advance synchronization state; closing the conflict dialog leaves them visible for the next cycle.
- `prefer-local` and `prefer-remote` transfers are awaited before Git commits and completion status.
- The ribbon icon now opens a quick-action menu for synchronization, history, and settings.
- Updated the ribbon icon artwork and expanded status/menu integration.
- Force-upload documentation now matches the implementation: remote-only files are not deleted, and user glob exclusions are bypassed.

## [1.2.1] - 2026-08-28

### Fixed

- Prevented duplicate day-summary blocks when the day diff button was clicked repeatedly during loading.
- Made general version history available from folder context menus as well as file menus.
- Added an explicit notice when the 300-commit history limit makes the oldest displayed day incomplete.

### Removed

- Removed an unused commit-file diff helper; real call sites use the generalized diff-between-commits API.

## [1.2.0] - 2026-08-28

### Added

- Grouped general version history by local calendar day, with aggregated day diffs and optional per-commit details.
- Added per-file diff drill-down from commit file lists and a general-history context menu entry.
- Added binary-content detection for diff operations.

### Changed

- Commit message date substitution now uses local time consistently with the rest of the UI.
- Changed the default commit message template to `Изменения`.

### Fixed

- Ensured file deletions are staged correctly during version-history commits.

## [1.1.2] - 2026-08-28

### Fixed

- Staged deleted and renamed-away paths with `git.remove()` instead of repeatedly attempting `git.add()` on missing files.

## [1.1.1] - 2026-08-28

### Security

- Removed acceptance of an unverified `access_token` callback parameter. OAuth now relies on authorization code + PKCE, preventing an external callback from substituting an attacker-controlled Yandex.Disk account.

## [1.1.0] - 2026-08-28

### Added

- Optional debounced synchronization after vault file changes.

### Changed

- Reworked the status bar with synchronized icon/text states and a spinning progress indicator.
- Reduced duplicate notices for routine synchronization progress.

### Fixed

- Switched OAuth to authorization code + PKCE so the bundled application can exchange codes without shipping a client secret.
- Improved reporting of Yandex token-exchange errors.

## [1.0.0] - 2026-04-05

### Added

- Two-way Yandex.Disk synchronization with MD5 comparison, mtime caching, deletion propagation, exclusions, and cooperative cancellation.
- Bundled Yandex OAuth, custom OAuth application settings, and manual token entry.
- Conflict resolution with local/remote choices and split or unified text diffs.
- Local isomorphic-git version history, changed-file views, and file restoration.
- Desktop and mobile-compatible Vault adapters and browser-oriented esbuild packaging.

[Unreleased]: https://github.com/sh-alt/obsyadisk/compare/1.2.1...HEAD
[1.2.1]: https://github.com/sh-alt/obsyadisk/compare/1.2.0...1.2.1
[1.2.0]: https://github.com/sh-alt/obsyadisk/compare/1.1.2...1.2.0
[1.1.2]: https://github.com/sh-alt/obsyadisk/compare/1.1.1...1.1.2
[1.1.1]: https://github.com/sh-alt/obsyadisk/compare/1.1.0...1.1.1
[1.1.0]: https://github.com/sh-alt/obsyadisk/compare/1.0.0...1.1.0
[1.0.0]: https://github.com/sh-alt/obsyadisk/releases/tag/1.0.0

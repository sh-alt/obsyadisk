# ObsYaDisk development

**[Русский](development.md) · English**

## Requirements and installation

You need Node.js and npm. The current development environment uses Node 20; no `engines` field is declared in `package.json`.

```bash
npm install
```

Dependencies are resolved through `package-lock.json`, although that file is currently listed in `.gitignore`. Do not edit `node_modules/`.

## Commands

```bash
npm run dev
npm test
npm run build
```

- `npm run dev` runs esbuild and writes `main.js` with an inline sourcemap. Despite the name, this is a one-off build without watch mode.
- `npm test` runs three-way merge and base snapshot unit tests through `tsx`/`node:test`, then bundles the real `SyncEngine` into an isolated integration test with in-memory Vault and Yandex.Disk implementations.
- `npm run build` first runs `tsc -noEmit -skipLibCheck`, then writes a minified production bundle without a sourcemap.

Type checking only:

```bash
./node_modules/.bin/tsc -noEmit -skipLibCheck
```

There is currently no lint script, and isolated integration tests do not replace verification in real Obsidian with the real Yandex.Disk API. A successful type check does not prove synchronization correctness.

`main.js` is generated. Edit files in `src/` and rebuild the bundle. Check `git status` before building so you do not accidentally overwrite someone else's uncommitted `main.js` changes.

## Project structure

| File | Purpose |
|---|---|
| `src/main.ts` | Plugin lifecycle, commands, ribbon menu, status, timers, OAuth callback, and operation launch |
| `src/sync-engine.ts` | Local/remote comparison, sync actions, conflicts, and `.obsyadisk-state.json` |
| `src/yandex-disk-client.ts` | Yandex.Disk REST API through Obsidian `requestUrl` |
| `src/yandex-oauth.ts` | Authorization code flow with PKCE and the `obsidian://obsyadisk-auth` callback |
| `src/git-versioning.ts` | Local commits, logs, diffs, restoration, and the isomorphic-git filesystem adapter |
| `src/settings-tab.ts` | Authorization, synchronization, versioning, and diagnostics settings |
| `src/folder-picker-modal.ts` | Yandex.Disk folder browser and folder creation |
| `src/mobile-sync-progress.ts` | Floating mobile indicator for sync state and progress |
| `src/conflict-modal.ts` | Individual and bulk conflict resolution |
| `src/merge-modal.ts` | Interactive merging of text conflict blocks |
| `src/text-merge.ts` | Three-way merge, two-way fallback, and conflict-block resolution |
| `src/sync-base-store.ts` | Content-addressed base snapshot storage |
| `src/diff-modal.ts` | Split and unified text diff views |
| `src/version-history-modal.ts` | Day/commit history, file lists, diffs, and restoration |
| `src/types.ts` | Settings, defaults, and API/synchronization types |
| `src/utils.ts` | MD5, glob matching, paths, dates, and debounce |
| `src/shims/fs-shim.ts` | Node `fs` stub; real access goes through the Obsidian adapter |
| `styles.css` | Dialog and status bar styles |
| `esbuild.config.mjs` | Build and browser compatibility configuration |

## Runtime model

`src/main.ts` creates the Yandex.Disk client, `SyncEngine`, and `GitVersioning` when the plugin loads. A normal cycle starts manually, on an interval, or after a vault-event debounce. Internal `.obsyadisk-*` events are filtered so synchronization does not retrigger itself.

Synchronization uses binary Vault API operations for uploads and downloads. The local MD5 is compared with Yandex.Disk's `md5` field; an `mtime` cache reduces file reads. See the [synchronization model](sync-model.en.md) for detailed rules and current issues.

OAuth uses `requestUrl` rather than global `fetch` so it works inside a WebView without normal CORS restrictions. The callback must receive `code` in the query string. Do not restore the implicit flow with `access_token` in the URL fragment: Obsidian's protocol handler does not receive that fragment.

## Desktop and mobile builds

esbuild bundles `src/main.ts` as CommonJS with target `es2018` and `platform: browser`. Obsidian, Electron, and CodeMirror packages remain external. Node-compatible modules needed by isomorphic-git are bundled or replaced by adapters.

The `GitFsAdapter` works through `Vault.adapter`, so no separate Node filesystem is required on the device. When writing a `Uint8Array`, respect `byteOffset` and `byteLength`: using its entire `buffer` without slicing can corrupt Git objects.

`manifest.json` declares `isDesktopOnly: false`, but that is a compatibility declaration, not acceptance-test evidence. Mobile scenarios must be checked on a real device before release.

## Manual installation for verification

After building, copy these files into a test vault:

```text
main.js
manifest.json
styles.css
```

Destination:

```text
<test-vault>/.obsidian/plugins/obsyadisk/
```

Restart Obsidian or disable and re-enable the plugin to load the new `main.js`.

Use only a test vault and a separate Yandex.Disk test folder. Never run destructive checks against personal notes.

## Manual verification checklist

Check the developer console, not only notices and the status bar. Known risky scenarios are called out: if the corresponding issue remains unresolved, a failure should block release.

### Build and startup

- [ ] `npm run build` completes successfully.
- [ ] The plugin enables without console exceptions.
- [ ] The ribbon menu, commands, and settings open.

### Authorization

- [ ] Bundled OAuth opens the browser and returns to Obsidian.
- [ ] Status changes to authorized and token validation succeeds.
- [ ] Logout removes the token; reauthorization works.
- [ ] If relevant, manual token entry and a custom OAuth application are tested separately.

### Basic synchronization

- [ ] A new local Markdown file uploads.
- [ ] A new remote file downloads.
- [ ] A small binary file survives both directions unchanged.
- [ ] A local edit uploads and a remote edit downloads.
- [ ] Deletion propagates in each direction using separate test files.
- [ ] Excluded files do not participate in a normal cycle.
- [ ] File-change sync fires after the configured delay; the interval works independently.
- [ ] Stopping a large cycle prevents new operations after the current file finishes.

### First run and conflicts

- [ ] Using disposable data, a first run with differing versions shows a conflict and does not overwrite the remote file automatically.
- [ ] Non-overlapping text edits are merged automatically.
- [ ] For a conflict block, current, incoming, and both application orders are verified.
- [ ] `ask` displays the correct diff and allows either side to be selected.
- [ ] Bulk actions process all conflicts.
- [ ] Delete/modify conflicts offer preservation of the modified version or acceptance of deletion.
- [ ] `prefer-local` and `prefer-remote` finish transfers **before** the Git commit and “done” status.
- [ ] Closing `ask` without choosing preserves the conflict for the next cycle.

### Errors and force operations

- [ ] With networking disabled or a revoked token, the error is visible and is not displayed as success.
- [ ] A failed upload is retried in the next cycle.
- [ ] On test data, force upload overwrites matching files but does not delete remote-only files.
- [ ] Force download overwrites matching files but does not delete local-only files.
- [ ] It is confirmed and documented that force upload bypasses user exclusions.

### Git history

- [ ] Changes, additions, and deletions enter the commit after a normal cycle.
- [ ] An empty cycle does not create a commit.
- [ ] General history groups by day; aggregated and per-commit diffs open.
- [ ] Restoring a text file returns the selected content.
- [ ] Binary files do not produce a corrupted text diff.
- [ ] `{{date}}` in the commit message uses local time.

### Mobile

- [ ] OAuth and the callback work on the device.
- [ ] Synchronization, Git commits, and restoration work without a Node filesystem.
- [ ] A large cycle does not block the UI for long periods.

## Preparing a release

1. Fix or explicitly document known limitations.
2. Complete the manual checklist using test data.
3. Run `npm run build`.
4. Set the same version in `package.json` and `manifest.json`.
5. Update `CHANGELOG.md`, both READMEs, and affected guides in both languages.
6. Inspect `git diff` and `git status`; the release should include `main.js`, `manifest.json`, and `styles.css`.
7. Create a tag and GitHub Release only after verifying the final bundle.

## Security during development

- Never log OAuth tokens, Client Secrets, or user vault contents in logs or issues.
- Do not pass tokens through callback parameters: only authorization code + PKCE is used.
- Validate remote paths for `..` segments before writing locally.
- New destructive operations need an explicit warning and verification on isolated test data.

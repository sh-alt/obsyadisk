# ObsYaDisk — Obsidian ↔ Yandex.Disk sync

**[Русский](README.md) · English**

ObsYaDisk is an [Obsidian](https://obsidian.md) plugin that synchronizes a vault with [Yandex.Disk](https://disk.yandex.ru) through its REST API. It includes local Git-based versioning, diff viewing, and conflict resolution.

> **Status: beta.** Make an independent backup before synchronizing an important vault for the first time. Review the [known limitations](docs/sync-model.en.md#known-limitations-of-the-current-implementation).

## Features

- **Two-way synchronization** — uploads, downloads, and deletion propagation based on MD5 hashes and sync history.
- **Text and binary files** — diffs are available only for text content.
- **A separate folder for each vault** — enter the path manually or browse Yandex.Disk; new folders can be created from the plugin.
- **Flexible triggers** — manual runs, an interval timer, or a configurable debounce after vault changes.
- **Stop synchronization** — cooperative cancellation between file operations.
- **Mobile progress** — a floating indicator shows processed files, percentage, and a stop control.
- **Conflict resolution** — automatic merging of non-overlapping text edits; remaining blocks can keep current, keep incoming, or apply both versions in either order.
- **Split and unified diffs** — compare local, remote, and historical versions.
- **Local Git history** — automatic commits after synchronization, day- and commit-level history, and restoration of individual files.
- **Desktop and mobile** — the manifest allows both platforms; mobile behavior still needs verification on your device.

## Installation

### Installing with BRAT (recommended)

The plugin is not yet listed in Obsidian's official community plugin directory, so the easiest way to install and update it is [BRAT](https://tfthacker.com/brat-quick-guide):

1. In **Settings → Community plugins → Browse**, find **BRAT** by TfTHacker, install it, and enable it.
2. Open the command palette with **Ctrl+P** and run **BRAT: Add a beta plugin for testing**.
3. Paste the repository URL:

   ```text
   https://github.com/sh-alt/obsyadisk
   ```

4. Click **Add Plugin** and wait for the installation to finish.
5. In **Settings → Community plugins**, refresh the list and enable **ObsYaDisk**.
6. Open the ObsYaDisk settings, authorize the plugin, and select the remote folder.

BRAT installs the latest GitHub Release or Pre-release together with `main.js`, `manifest.json`, and `styles.css`. At the moment this is pre-release **1.3.0-beta.1**, including IDE-style conflict merging, the folder browser, and the mobile synchronization indicator. It is published as a Pre-release because verification on real desktop/mobile installations is still in progress.

To update, run **BRAT: Check for updates to all beta plugins and UPDATE**. Frozen-version installation is only needed for special scenarios.

### Manual installation

Create `.obsidian/plugins/obsyadisk/` inside your vault and copy these three files into it:

```text
<your vault>/
└── .obsidian/
    └── plugins/
        └── obsyadisk/
            ├── main.js
            ├── manifest.json
            └── styles.css
```

On Windows, `.obsidian` may be hidden. Enable hidden items in Explorer if necessary.

### 2. Enable the plugin

1. Open **Settings → Community plugins**.
2. Enable community plugins if Obsidian displays a Safe mode warning.
3. Find **ObsYaDisk** in the installed plugins list and enable it.

### 3. Authorize and select a folder

1. Open **Settings → ObsYaDisk**.
2. In **Авторизация** (Authorization), click **«Авторизоваться»**.
3. Sign in to Yandex in the browser and grant access.
4. After returning to Obsidian, the status should change to **«✓ Авторизован»**.
5. Set **«Папка на Яндекс.Диске»**, for example `/ObsidianSync/MyVault`, or click **«Обзор…»** to browse Yandex.Disk.
6. Use a separate folder for each vault and run **«Синхронизировать с Яндекс.Диском»**.

The plugin includes an OAuth application, so registering your own is normally unnecessary. The settings UI is currently in Russian.

### Manual token entry

If the automatic return to Obsidian fails, expand **«Расширенные настройки»** and paste the token into **«OAuth-токен (вручную)»**. You can obtain a token here:

```text
https://oauth.yandex.ru/authorize?response_type=token&client_id=284899b00eb84c77bf1091e65b4bd5ee
```

After authorization, Yandex places the token in the `#access_token=...` fragment of the address bar.

### Custom OAuth application

Use this only if you need a separate request quota or access configuration.

1. Open [oauth.yandex.ru/client/new](https://oauth.yandex.ru/client/new).
2. Select the **Web services** platform.
3. Set the Callback URI to:

   ```text
   obsidian://obsyadisk-auth
   ```

4. Grant these Yandex.Disk scopes:
   - `cloud_api:disk.read`
   - `cloud_api:disk.write`
   - `cloud_api:disk.app_folder`
5. Create the application and enter its Client ID and Client Secret in the plugin's advanced settings.

## Settings

| Setting | Description |
|---|---|
| OAuth token | Yandex.Disk access token; normally filled automatically |
| Client ID / Client Secret | Credentials for a custom OAuth application |
| Yandex.Disk folder | Remote folder for this vault; includes browsing and folder creation |
| Sync interval | Interval in minutes; `0` disables timer-based runs |
| Sync on file changes | Delay in seconds after the last change; `0` disables this trigger |
| Conflict strategy | `ask`, `prefer-local`, or `prefer-remote` |
| Exclusions | Glob patterns to skip files, one per line |
| Git versioning | Enables automatic commits after synchronization |
| Commit message template | Commit text; `{{date}}` inserts the local date and time |

Defaults: a 5-minute interval, file-change sync disabled, the `ask` conflict strategy, and versioning enabled. The default exclusions are `.obsidian/workspace.json`, `.obsidian/workspace-mobile.json`, and `.trash/**`.

## Commands and menus

- **Синхронизировать с Яндекс.Диском** — run a normal synchronization cycle.
- **Остановить синхронизацию** — request cancellation; the current file operation finishes first.
- **Принудительная загрузка на Яндекс.Диск** — uploads every local file except internal `.obsyadisk-*` files and overwrites matching remote files. It **does not delete** remote-only files and does not apply the normal glob exclusions.
- **Принудительная загрузка с Яндекс.Диска** — downloads every remote file and overwrites matching local files. It **does not delete** local-only files.
- **История версий (Git)** — vault history grouped by day, with aggregated day diffs and individual commits.
- **История версий текущего файла** — view diffs and restore the current file from available commits.

History is also available through the ribbon menu and the file explorer context menu. Back up before force operations: matching files on the opposite side are overwritten.

## Documentation

- [Synchronization model and limitations](docs/sync-model.en.md)
- [Troubleshooting](docs/troubleshooting.en.md)
- [Development, building, and manual verification](docs/development.en.md)
- [Tasks and roadmap](docs/TASKS.md)
- [Changelog](CHANGELOG.md)

Each guide links to its Russian version.

## Development

```bash
npm install
npm run dev       # development build with an inline sourcemap
npm test          # merge and base-snapshot unit tests
npm run build     # TypeScript check + production main.js bundle
```

`main.js` is generated by esbuild; edit the sources in `src/`. There is no lint script; `npm test` runs merge/snapshot unit tests and isolated `SyncEngine` integration tests. See the [development guide](docs/development.en.md) for architecture and the manual verification checklist.

## License

[MIT](LICENSE)

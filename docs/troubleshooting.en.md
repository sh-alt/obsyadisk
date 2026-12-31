# Troubleshooting

**[Русский](troubleshooting.md) · English**

Make an independent copy of the vault before force operations, state resets, or file restoration. When possible, back up the remote folder as well.

## Where to find errors

On desktop, open Obsidian's developer console with **Ctrl+Shift+I** and look for messages prefixed with `ObsYaDisk`. Errors for individual files may appear only in the console: the current version sometimes displays “done” after a partial failure.

Also check:

- whether **«✓ Авторизован»** is displayed;
- whether **«Проверить токен»** succeeds;
- whether the correct remote folder is selected;
- whether a glob exclusion skips the required file;
- whether another synchronization is already running.

The settings UI is currently in Russian.

## Authorization problems

### The browser opens but does not return to Obsidian

1. For a custom OAuth application, verify the Callback URI:

   ```text
   obsidian://obsyadisk-auth
   ```

2. Make sure the operating system allows Obsidian to handle the `obsidian://` protocol.
3. Retry authorization from the plugin settings.
4. If the callback still fails, use manual token entry as described in the [README](../README.en.md#manual-token-entry).

### `wrong client secret` or code exchange errors

For the bundled application, leave Client ID empty in advanced settings; the plugin substitutes the bundled value. Authorization uses authorization code + PKCE, so no bundled Client Secret is required.

For a custom application, verify the Client ID, Client Secret, Callback URI, and granted scopes. Do not replace the primary flow with `response_type=token`: the token in the URL fragment is not passed to Obsidian's protocol handler. Manual token entry is a separate fallback.

### The token is invalid

1. Click **«Проверить токен»**.
2. If validation fails, click **«Переавторизоваться»**.
3. If that does not help, click **«Выйти»**, then authorize again.
4. For a manually entered token, copy only the `access_token` value, without `#access_token=` or other URL parameters.

## Remote folder problems

### Folder not found or 404

A normal cycle attempts to create a missing folder automatically. You can also click **«Обзор…»**, navigate to the required parent directory, and create the folder through **«+ Новая папка»**.

If creation fails, check the OAuth application's scopes and token validity. The path must identify a Yandex.Disk folder, for example `/ObsidianSync/MyVault`.

### Files from another vault appear

Check whether two vaults share one remote folder. Stop synchronization on the other devices, assign a separate folder to each vault, and only then restore the required content from backups.

## Synchronization

### A file is not synchronized

- Check the exclusion patterns in settings.
- Make sure its path does not start with `.obsyadisk-`.
- Run synchronization manually; the interval and file-change triggers may be disabled.
- Check the console for an upload or download error for that path.
- If the previous operation failed, do not rely only on the displayed status: the current implementation may already have updated the file state.

### The first run overwrote a remote version

This follows the current first-run rule: without sync history, different content at the same path is resolved in favor of the local version. Restore the remote version from Yandex.Disk trash or an independent backup.

Before the first cycle against an existing remote archive, manually reconcile files that differ.

### A file was deleted unexpectedly

1. Stop automatic synchronization on every connected device.
2. Check Yandex.Disk trash.
3. For a Git-tracked file, open version history and try restoring the required version.
4. If those options are insufficient, use an independent backup.
5. Before running synchronization again, inspect both sides and review the [deletion rules](sync-model.en.md#deletions).

### A conflict appears again

If the `ask` dialog is closed before every file is resolved, unresolved conflicts deliberately remain and appear in the next cycle. This is not a repeated synchronization failure. If applying a resolution is rejected as stale, the local or remote version changed after the dialog opened; wait for the next cycle and compare the versions again.

### Status says “done,” but some files were not transferred

This is a known limitation of the user-facing status. Open the console and look for errors related to specific paths. State for a failed file is not advanced, so the next normal cycle should retry the operation; preserve copies of differing versions before additional actions.

## Force operations

Force upload and force download overwrite matching files but **do not delete** files that exist only on the opposite side. They also do not update synchronization state.

Force upload does not apply user exclusions. Before running it, verify the selected vault and remote folder. Do not use force commands as a replacement for backups or as a way to “fix” a conflict without comparing versions first.

See [force operations](sync-model.en.md#force-operations) for details.

## Git history

### History is empty

- Enable **Git versioning** in settings.
- Run a normal synchronization; commits are created only after a run.
- Open **Diagnostics → Git versioning test** and inspect the console output.

Diagnostics performs test writes inside `.obsyadisk-git/`; do not run it concurrently with synchronization.

### Diff is unavailable

Diffs are supported only for text files. For binary files, the plugin displays a notice instead. Also check whether the selected file exists in the selected commit: the current-file history can include commits that did not change that file.

### Restoration failed

Make sure the file exists in the selected commit. Restoration overwrites the current local version; save that version separately first if it contains changes you need.

## Resetting synchronization state

A state reset is not a routine operation or a universal fix. Without `.obsyadisk-state.json`, the plugin loses previous synchronization information:

- local files are considered new and uploaded;
- remote files are considered new and downloaded;
- when the same path differs, a conflict without a common base version is registered;
- the plugin cannot distinguish a previous deletion from a new file.

If a reset is genuinely required:

1. Stop synchronization on all devices.
2. Back up the vault and remote folder, manually comparing differing versions.
3. Disable ObsYaDisk in Obsidian.
4. Delete or rename `.obsyadisk-state.json` in the vault root.
5. Enable the plugin and verify the remote folder and exclusions before running it.
6. Run a normal cycle and monitor the result in the console.

Do not delete `.obsyadisk-git/` together with the state if you want to preserve local history. Deleting that directory destroys the plugin's version history.

## Reporting a problem

Include:

- ObsYaDisk and Obsidian versions;
- platform and OS version;
- the console error with OAuth tokens and other secrets removed;
- steps to reproduce the problem;
- whether force commands, a state reset, or a remote folder shared by multiple vaults were involved.

Known limitations that do not need to be reported as unknown bugs are listed in the [synchronization model](sync-model.en.md#known-limitations-of-the-current-implementation).

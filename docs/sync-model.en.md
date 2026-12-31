# Synchronization model

**[Русский](sync-model.md) · English**

This document describes the behavior of the current ObsYaDisk implementation, not a target design for future releases. Make an independent backup before synchronizing an important vault.

## Synchronization scope

ObsYaDisk maps files in the current vault to files in the selected Yandex.Disk folder. Local paths are relative to the vault root and have no leading `/`; remote paths are built relative to the configured folder.

Each vault should use a separate remote folder. Sharing one folder between different vaults mixes their states and can overwrite or delete files.

A normal cycle always skips these internal paths:

- `.obsyadisk-state.json` — synchronization state;
- `.obsyadisk-state/` — content-addressed snapshots of common base versions for merging;
- `.obsyadisk-git/` — the plugin's local Git repository.

User-defined glob exclusions are also applied. Defaults:

```text
.obsidian/workspace.json
.obsidian/workspace-mobile.json
.trash/**
```

Exclusions apply to both local and remote file lists. Changing exclusions does not immediately transfer previously excluded files; they simply participate in subsequent cycles.

## Stored data

### Synchronization state

`.obsyadisk-state.json` is stored in the vault root. For each path, it records the last known local and remote hashes, modification time, and markers of previously synchronized content.

This file lets the plugin distinguish a new file from a file deleted on the opposite side. Deleting or damaging it changes the next cycle's behavior — see [resetting synchronization state](troubleshooting.en.md#resetting-synchronization-state).

For small UTF-8 files, the plugin also stores the last successfully synchronized content as a snapshot in `.obsyadisk-state/base/`. Snapshots are addressed by the SHA-256 of their content and are used as the common base for three-way merges. A damaged or missing snapshot is never replaced with guessed content: the file falls back to manual two-way resolution.

### Local history

When versioning is enabled, the plugin uses `.obsyadisk-git/` inside the vault. This is a standalone local [isomorphic-git](https://isomorphic-git.org/) repository, not a clone of the ObsYaDisk project and not a remote Git repository.

Git history excludes `.obsidian/`, `.trash/`, and `.obsyadisk-*`. A commit is created only after a synchronization run and only when changes exist. Editing files between runs does not create a commit by itself.

### Credentials

The OAuth token and custom OAuth application settings are saved through Obsidian's standard plugin data storage. The plugin does not add its own encryption for this data. Restrict access to the vault and its `.obsidian/` directory.

## Normal synchronization cycle

1. Load `.obsyadisk-state.json`.
2. Collect the local file list and recursively collect the remote list.
3. Compute local MD5 hashes. If `mtime` is unchanged, use the cached hash instead of reading the file again.
4. Compare both sides with the previous state and build an action list.
5. Execute actions sequentially while reporting progress. In `ask` mode, try to automatically merge text conflicts whose edits do not overlap.
6. Return only conflicts that could not be merged automatically to the UI.
7. Update synchronization state only for successfully processed files; unresolved conflicts and errors are retried or shown in the next cycle.
8. After conflicts are resolved and if versioning is enabled, create a Git commit when changes exist.

If the configured remote folder does not exist, a normal cycle attempts to create it, including parent directories.

## Action selection rules

| Situation | Action |
|---|---|
| File exists only locally and was not synchronized before | Upload it |
| File exists only locally, previously existed remotely, and is unchanged | Treat it as remotely deleted and delete the local file |
| File exists only locally, previously existed remotely, but changed | Register a delete/modify conflict |
| File exists only remotely and was not synchronized before | Download it |
| File exists only remotely, previously existed locally, and is unchanged | Treat it as locally deleted and delete the remote file |
| File exists only remotely, previously existed locally, but changed | Register a delete/modify conflict |
| Both versions are encountered for the first time and have the same MD5 | No action |
| Both versions are encountered for the first time and differ | Register a conflict without a common base version |
| Only the local version changed since the previous cycle | Upload the local version |
| Only the remote version changed since the previous cycle | Download the remote version |
| Both versions changed since the previous cycle | Register a conflict |
| Neither side changed | No action |

**Important for the first run:** if the same path already exists locally and remotely with different content and no sync history exists, this is a conflict. Automatic three-way merge is impossible because there is no common base version; the user chooses current, incoming, or both complete versions in the selected order.

## Deletions

A deletion is propagated only when the plugin has previous state for the file and the remaining version is unchanged. If one side deleted the file while the other side modified its content, a delete/modify conflict is registered: the user chooses deletion or preservation of the modified version. A file present on only one side without previous state is considered new.

Remote deletion uses `permanently=false`, so Yandex.Disk should move the file to its trash. Local deletion uses `Vault.adapter.remove`; do not rely on the Obsidian or system trash as a guaranteed recovery mechanism. The primary safeguards are an independent backup and local Git history for tracked files.

## Conflicts

A conflict is registered when both local and remote content changed relative to the previous state.

Strategies:

- `ask` — first perform an automatic three-way merge when the base version is known and edits do not overlap. For remaining text blocks, the user chooses: keep current, keep incoming, apply both current-first, or apply both incoming-first. Whole-side choices and bulk actions remain available.
- `prefer-local` — upload local versions without automatic merging.
- `prefer-remote` — download remote versions without automatic merging.

Merging is available for UTF-8 files up to 2 MiB that contain no NUL bytes. Binary files can be synchronized, but only whole-side resolution is available for them. Before applying a resolution, the plugin re-checks that neither the local nor the remote version changed after the dialog opened. If either changed, the new version is not overwritten.

Closing the dialog without resolving every conflict does not advance their state: they appear again in the next cycle. A write failure on one side is not a successful merge either, although the other side may already have been physically updated; the next cycle safely repeats the comparison against the preserved previous base.

## Force operations

Force commands **are not mirror operations** and are not equivalent to a normal cycle.

### Force upload to Yandex.Disk

- Iterates over every local file except `.obsyadisk-git` and `.obsyadisk-state`.
- Overwrites matching remote files.
- Does not delete remote files that are absent locally.
- Does not apply user-defined glob exclusions.
- Does not update `.obsyadisk-state.json` when finished.

### Force download from Yandex.Disk

- Iterates over every file in the selected remote folder.
- Overwrites matching local files.
- Does not delete local files that are absent remotely.
- Does not update `.obsyadisk-state.json` when finished.

The next normal cycle still uses the previously saved state after a force operation. Prefer a normal cycle with explicit exclusions and a conflict strategy when you need controlled behavior.

## History and restoration

The general history loads up to 300 recent commits and groups them by local calendar day. It provides an aggregated day diff and an optional per-commit view.

The current-file history uses up to 50 recent vault commits. The list is not filtered to only commits that changed the selected file; a diff or restoration may be unavailable for commits that do not contain that file version.

Restoration writes the content from a commit over the current local file. The next synchronization can treat the restored content as a new local version and upload it to Yandex.Disk.

## Known limitations of the current implementation

These items describe issues found by source inspection. They must not be interpreted as guarantees of correct behavior.

1. **Errors can look like successful completion.** An unrelated per-file operation error is logged, the cycle continues, and the status may still display “done.” That file's state is not advanced, so the operation should be retried in the next cycle, but the user-facing status can still be misleading.
2. **Force operations bypass parts of the normal model.** They do not apply user exclusions and do not update synchronization state.
3. **Automated tests cover only pure merge and snapshot logic.** Real OAuth, Yandex.Disk behavior, mobile behavior, deletions, write races, and failure scenarios require manual verification.
4. **Textual merge is not semantic.** Non-overlapping lines do not guarantee valid JSON, YAML, Markdown structure, or document meaning.

Do not use the plugin as the only backup mechanism for important data.

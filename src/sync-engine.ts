import { Vault, Notice, normalizePath as obsNormalize } from "obsidian";
import { YandexDiskClient } from "./yandex-disk-client";
import { ObsYaDiskSettings, SyncAction, YaDiskResource } from "./types";
import { isExcluded, computeMd5Hex, stringToBuffer, normalizePath, promiseWithResolvers } from "./utils";
import { decodeMergeText, mergeText, mergeTextWithoutBase } from "./text-merge";
import { SyncBaseStore } from "./sync-base-store";

export interface SyncState {
	/** Map of relative path -> cached file state */
	files: Record<
		string,
		{
			localHash: string;
			mtime: number;        // last-seen local mtime — skip MD5 if unchanged
			remoteHash: string;
			remoteMd5: string;
			lastSyncedHash: string;
			lastSyncedRemoteHash: string;
			/** SHA-256 key of the common-base snapshot, when the file is mergeable text */
			baseHash?: string;
		}
	>;
}

type ConflictAction = Extract<SyncAction, { type: "conflict" }>;

export class SyncEngine {
	private vault: Vault;
	private client: YandexDiskClient;
	private settings: ObsYaDiskSettings;
	private syncState: SyncState;
	private baseStore: SyncBaseStore;
	private isSyncing = false;
	private abortRequested = false;
	private lastSyncAborted = false;

	constructor(vault: Vault, client: YandexDiskClient, settings: ObsYaDiskSettings) {
		this.vault = vault;
		this.client = client;
		this.settings = settings;
		this.syncState = { files: {} };
		this.baseStore = new SyncBaseStore(vault.adapter);
	}

	updateSettings(settings: ObsYaDiskSettings) {
		this.settings = settings;
	}

	getIsSyncing(): boolean {
		return this.isSyncing;
	}

	/** Request cancellation of the current sync */
	abort(): void {
		this.abortRequested = true;
	}

	isAbortRequested(): boolean {
		return this.abortRequested;
	}

	wasAborted(): boolean {
		return this.lastSyncAborted;
	}

	/** Load sync state from a hidden file in the vault */
	async loadState(): Promise<void> {
		const statePath = obsNormalize(".obsyadisk-state.json");
		try {
			if (await this.vault.adapter.exists(statePath)) {
				const content = await this.vault.adapter.read(statePath);
				this.syncState = JSON.parse(content);
			}
		} catch (e) {
			console.warn("ObsYaDisk: Could not load sync state, starting fresh", e);
			this.syncState = { files: {} };
		}
	}

	/** Save sync state */
	async saveState(): Promise<void> {
		const statePath = obsNormalize(".obsyadisk-state.json");
		await this.vault.adapter.write(statePath, JSON.stringify(this.syncState, null, 2));
		try {
			await this.baseStore.prune(
				Object.values(this.syncState.files)
					.map((file) => file.baseHash)
					.filter((hash): hash is string => typeof hash === "string")
			);
		} catch (e) {
			console.warn("ObsYaDisk: Could not prune base snapshots", e);
		}
	}

	/** Build the remote path for a local file */
	private remotePath(localPath: string): string {
		const base = this.settings.remoteFolderPath.replace(/\/+$/, "");
		return `${base}/${localPath}`;
	}

	/** Strip remote base to get local-relative path */
	private localPath(remoteFullPath: string): string {
		const base = this.settings.remoteFolderPath.replace(/\/+$/, "");
		const prefix = `disk:${base}/`;
		let result = remoteFullPath;
		if (result.startsWith(prefix)) {
			result = result.slice(prefix.length);
		} else {
			// Also handle without "disk:" prefix
			const prefix2 = `${base}/`;
			if (result.startsWith(prefix2)) {
				result = result.slice(prefix2.length);
			}
		}
		// Guard against path traversal
		if (result.split("/").some((seg) => seg === "..")) {
			throw new Error(`Path traversal detected in remote path: ${remoteFullPath}`);
		}
		return result;
	}

	private remoteToken(resource: YaDiskResource): string {
		return resource.md5 || resource.modified || "";
	}

	private remoteModifiedTime(resource: YaDiskResource): number {
		const time = resource.modified ? new Date(resource.modified).getTime() : 0;
		return Number.isNaN(time) ? 0 : time;
	}

	private createConflict(
		path: string,
		localModified: number,
		remoteModified: number,
		localHash: string,
		remoteToken: string,
		baseHash: string | undefined,
		kind: ConflictAction["kind"] = "content",
		deletedSide?: ConflictAction["deletedSide"]
	): ConflictAction {
		return {
			type: "conflict",
			path,
			localModified,
			remoteModified,
			localHash,
			remoteToken,
			baseHash,
			kind,
			deletedSide,
		};
	}

	/** Perform a full sync cycle. Returns list of unresolved conflicts for UI handling. */
	async sync(onProgress?: (done: number, total: number, action: string) => void): Promise<SyncAction[]> {
		if (this.isSyncing) {
			new Notice("ObsYaDisk: Sync already in progress");
			return [];
		}

		this.isSyncing = true;
		this.abortRequested = false;
		const conflicts: SyncAction[] = [];

		try {
			await this.loadState();

			// 1. Gather local files
			const localFiles = this.vault.getFiles().filter(
				(f) =>
					!f.path.startsWith(".obsyadisk-git") &&
					!f.path.startsWith(".obsyadisk-state") &&
					!isExcluded(f.path, this.settings.excludePatterns)
			);

			const localFileMap = new Map<string, typeof localFiles[0]>();
			for (const f of localFiles) {
				localFileMap.set(normalizePath(f.path), f);
			}

			// 2. Gather remote files
			const remoteBase = this.settings.remoteFolderPath;
			let remoteFiles: YaDiskResource[] = [];
			try {
				remoteFiles = await this.client.listAllFiles(remoteBase);
			} catch (e) {
				if (e instanceof Error && e.message.includes("404")) {
					// Remote folder doesn't exist yet, create it
					await this.client.mkdir(remoteBase);
				} else {
					throw e;
				}
			}

			const remoteFileMap = new Map<string, YaDiskResource>();
			for (const rf of remoteFiles) {
				const lp = this.localPath(rf.path);
				if (!isExcluded(lp, this.settings.excludePatterns)) {
					remoteFileMap.set(normalizePath(lp), rf);
				}
			}

			// 3. Determine actions
			const actions: SyncAction[] = [];
			// Cache hashes so we don't read each file twice
			const localHashCache = new Map<string, string>();
			// Yield helper — give Obsidian UI a chance to breathe every N files
			let yieldCounter = 0;
			const maybeYield = async () => {
				if (++yieldCounter % 20 === 0) {
					const { promise, resolve } = promiseWithResolvers<void>();
					setTimeout(resolve, 0);
					await promise;
				}
			};

			// 3a. Check local files
			for (const [localPath, file] of localFileMap) {
				await maybeYield();
				// mtime shortcut: skip MD5 if file hasn't changed since last sync
				const cached = this.syncState.files[localPath];
				const mtime = file.stat.mtime;
				let localHash: string;
				if (cached?.mtime === mtime && cached.localHash) {
					localHash = cached.localHash;
				} else {
					const content = await this.vault.readBinary(file);
					localHash = computeMd5Hex(content);
				}
				localHashCache.set(localPath, localHash);
				const state = this.syncState.files[localPath];
				const remote = remoteFileMap.get(localPath);

				if (!remote) {
					// File exists locally but not remotely
					if (state && state.lastSyncedRemoteHash) {
						if (state.localHash !== localHash) {
							// Remote deletion vs local modification.
							actions.push(this.createConflict(
								localPath,
								file.stat.mtime,
								0,
								localHash,
								"",
								state.baseHash,
								"delete-modify",
								"remote"
							));
						} else {
							// Was previously synced and unchanged locally -> propagate remote deletion
							actions.push({ type: "delete-local", path: localPath });
						}
					} else {
						// New local file -> upload
						actions.push({ type: "upload", path: localPath });
					}
				} else if (!state) {
					// First encounter with different content is a manual conflict, not an overwrite.
					const remoteToken = this.remoteToken(remote);
					if (localHash !== remoteToken) {
						actions.push(this.createConflict(
							localPath,
							file.stat.mtime,
							this.remoteModifiedTime(remote),
							localHash,
							remoteToken,
							undefined
						));
					}
				} else {
					const localChanged = state.localHash !== localHash;
					const remoteChanged =
						(state.remoteMd5 || state.remoteHash) !== this.remoteToken(remote);

					if (localChanged && remoteChanged) {
						actions.push(this.createConflict(
							localPath,
							file.stat.mtime,
							this.remoteModifiedTime(remote),
							localHash,
							this.remoteToken(remote),
							state.baseHash
						));
					} else if (localChanged) {
						actions.push({ type: "upload", path: localPath });
					} else if (remoteChanged) {
						actions.push({ type: "download", path: localPath });
					}
					// else: no changes
				}
			}

			// 3b. Check remote-only files (new on remote or deleted locally)
			for (const [remotePath, resource] of remoteFileMap) {
				if (!localFileMap.has(remotePath)) {
					const state = this.syncState.files[remotePath];
					if (state && state.lastSyncedHash) {
						const remoteChanged =
							(state.remoteMd5 || state.remoteHash) !== this.remoteToken(resource);
						if (remoteChanged) {
							// Local deletion vs remote modification.
							actions.push(this.createConflict(
								remotePath,
								0,
								this.remoteModifiedTime(resource),
								"",
								this.remoteToken(resource),
								state.baseHash,
								"delete-modify",
								"local"
							));
						} else {
							// Was previously synced and unchanged remotely -> propagate local deletion
							actions.push({ type: "delete-remote", path: remotePath });
						}
					} else {
						// New remote file -> download
						actions.push({ type: "download", path: remotePath });
					}
				}
			}

			// 4. Execute non-conflict actions and try automatic text merges for ask-mode conflicts
			const executableActions = actions.filter(a => a.type !== "conflict");
			let doneCount = 0;
			onProgress?.(0, executableActions.length, "");
			const handledPaths = new Set<string>();

			for (const action of actions) {
				handledPaths.add(action.path);
				if (this.abortRequested) {
					console.log("ObsYaDisk: Sync aborted by user");
					break;
				}
				try {
					switch (action.type) {
						case "upload": {
							const content = await this.uploadLocalContent(action.path);
							await this.recordSyncedContent(action.path, content);
							break;
						}
						case "download": {
							const content = await this.downloadRemoteContent(action.path);
							await this.recordSyncedContent(action.path, content);
							break;
						}
						case "delete-local":
							await this.executeDeleteLocal(action.path);
							break;
						case "delete-remote":
							await this.executeDeleteRemote(action.path);
							break;
						case "conflict": {
							const prepared = await this.prepareConflict(action);
							if (prepared.merge?.clean && prepared.merge.mergedText !== null) {
								try {
									await this.applyMergedContent(prepared, prepared.merge.mergedText);
									break;
								} catch (e) {
									console.error(`ObsYaDisk: Auto-merge failed for ${action.path}:`, e);
								}
							}
							conflicts.push(prepared);
							break;
						}
					}
					if (action.type !== "conflict") {
						doneCount++;
						onProgress?.(doneCount, executableActions.length, action.path);
					}
				} catch (e) {
					console.error(`ObsYaDisk: Failed to execute ${action.type} for ${action.path}:`, e);
					new Notice(`ObsYaDisk: Error syncing ${action.path}`);
				}
			}

			// 5. Refresh state for untouched converged files. Failed operations and unresolved
			// conflicts are deliberately skipped, so they are retried or shown again next cycle.
			for (const [localPath, file] of localFileMap) {
				if (handledPaths.has(localPath)) continue;
				const remote = remoteFileMap.get(localPath);
				if (!remote) continue;

				const state = this.syncState.files[localPath];
				let baseHash = state?.baseHash;
				if (!baseHash) {
					try {
						const content = await this.vault.adapter.readBinary(obsNormalize(localPath));
						if (decodeMergeText(content) !== null) {
							baseHash = await this.baseStore.put(content);
						}
					} catch (e) {
						console.warn(`ObsYaDisk: Could not store base snapshot for ${localPath}:`, e);
					}
				}

				this.syncState.files[localPath] = {
					localHash: localHashCache.get(localPath) ?? "",
					mtime: file.stat.mtime ?? 0,
					remoteHash: remote.modified ?? "",
					remoteMd5: remote.md5 ?? "",
					lastSyncedHash: localHashCache.get(localPath) ?? "",
					lastSyncedRemoteHash: remote.modified || remote.md5 || "",
					baseHash,
				};
			}

			// Remove bookkeeping for files absent on both sides. Entries for unresolved
			// delete/modify conflicts are retained because exactly one side still exists.
			for (const path of Object.keys(this.syncState.files)) {
				if (!localFileMap.has(path) && !remoteFileMap.has(path)) {
					delete this.syncState.files[path];
				}
			}

			await this.saveState();
		} catch (e) {
			console.error("ObsYaDisk: Sync error:", e);
			new Notice(`ObsYaDisk: Sync failed — ${(e as Error).message}`);
		} finally {
			this.lastSyncAborted = this.abortRequested;
			this.isSyncing = false;
			this.abortRequested = false;
		}

		return conflicts;
	}

	private async prepareConflict(conflict: ConflictAction): Promise<ConflictAction> {
		if (conflict.kind !== "content" || this.settings.conflictStrategy !== "ask") return conflict;
		try {
			const [localContent, remoteContent, baseContent] = await Promise.all([
				this.vault.adapter.readBinary(obsNormalize(conflict.path)),
				this.client.downloadFile(this.remotePath(conflict.path)),
				this.baseStore.get(conflict.baseHash),
			]);

			if (computeMd5Hex(localContent) !== conflict.localHash) return conflict;
			if (/^[0-9a-f]{32}$/i.test(conflict.remoteToken) && computeMd5Hex(remoteContent) !== conflict.remoteToken.toLowerCase()) {
				return conflict;
			}
			const currentText = decodeMergeText(localContent);
			const incomingText = decodeMergeText(remoteContent);
			if (currentText === null || incomingText === null) return conflict;

			const baseText = baseContent === null ? null : decodeMergeText(baseContent);
			const merge = baseText !== null
				? mergeText(baseText, currentText, incomingText)
				: mergeTextWithoutBase(currentText, incomingText);
			return { ...conflict, merge };
		} catch (e) {
			console.warn(`ObsYaDisk: Could not prepare merge for ${conflict.path}:`, e);
			return conflict;
		}
	}

	private async assertConflictUnchanged(conflict: ConflictAction): Promise<void> {
		const normalizedPath = obsNormalize(conflict.path);
		const localExists = await this.vault.adapter.exists(normalizedPath);
		const localHash = localExists
			? computeMd5Hex(await this.vault.adapter.readBinary(normalizedPath))
			: "";
		if (localHash !== conflict.localHash) {
			throw new Error(`Local version of ${conflict.path} changed while resolving the conflict`);
		}

		const remote = await this.client.getResource(this.remotePath(conflict.path));
		const remoteToken = remote ? this.remoteToken(remote) : "";
		if (remoteToken !== conflict.remoteToken) {
			throw new Error(`Remote version of ${conflict.path} changed while resolving the conflict`);
		}
	}

	private async uploadLocalContent(localPath: string): Promise<ArrayBuffer> {
		if (!(await this.vault.adapter.exists(localPath))) {
			throw new Error(`Local file no longer exists: ${localPath}`);
		}
		const content = await this.vault.adapter.readBinary(localPath);
		await this.client.uploadFile(this.remotePath(localPath), content);
		return content;
	}

	private async downloadRemoteContent(localPath: string): Promise<ArrayBuffer> {
		// Guard against path traversal
		if (localPath.split("/").some((seg) => seg === "..")) {
			throw new Error(`Path traversal detected: ${localPath}`);
		}
		const rp = this.remotePath(localPath);
		const content = await this.client.downloadFile(rp);

		// Ensure parent directories exist
		const dir = localPath.replace(/\/[^/]+$/, "");
		if (dir && !(await this.vault.adapter.exists(dir))) {
			await this.vault.adapter.mkdir(dir);
		}

		await this.vault.adapter.writeBinary(obsNormalize(localPath), content);
		return content;
	}

	/** Upload a local file to remote without advancing sync state (used by force upload). */
	async executeUpload(localPath: string): Promise<void> {
		await this.uploadLocalContent(localPath);
	}

	/** Download a remote file to local vault without advancing sync state (used by force download). */
	async executeDownload(localPath: string): Promise<void> {
		await this.downloadRemoteContent(localPath);
	}

	/** Delete a local file */
	async executeDeleteLocal(localPath: string): Promise<void> {
		if (await this.vault.adapter.exists(localPath)) {
			await this.vault.adapter.remove(localPath);
		}
		delete this.syncState.files[localPath];
	}

	/** Delete a remote file */
	async executeDeleteRemote(localPath: string): Promise<void> {
		try {
			await this.client.deleteResource(this.remotePath(localPath));
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			if (!message.includes("404")) throw e;
		}
		delete this.syncState.files[localPath];
	}

	private async recordSyncedContent(localPath: string, content: ArrayBuffer): Promise<void> {
		const localHash = computeMd5Hex(content);
		const resource = await this.client.getResource(this.remotePath(localPath));
		if (!resource) throw new Error(`Remote file is missing after transfer: ${localPath}`);
		if (resource.md5 && resource.md5 !== localHash) {
			throw new Error(`Remote hash does not match transferred content for ${localPath}`);
		}

		let baseHash: string | undefined;
		if (decodeMergeText(content) !== null) {
			baseHash = await this.baseStore.put(content);
		}
		this.syncState.files[localPath] = {
			localHash,
			mtime: 0,
			remoteHash: resource.modified,
			remoteMd5: resource.md5 || localHash,
			lastSyncedHash: localHash,
			lastSyncedRemoteHash: resource.modified || resource.md5 || localHash,
			baseHash,
		};
	}

	private async applyMergedContent(conflict: ConflictAction, mergedText: string): Promise<void> {
		if (conflict.kind !== "content") throw new Error("Text merge is not available for delete conflicts");
		await this.assertConflictUnchanged(conflict);
		const content = stringToBuffer(mergedText);
		await this.client.uploadFile(this.remotePath(conflict.path), content);
		await this.vault.adapter.writeBinary(obsNormalize(conflict.path), content);
		await this.recordSyncedContent(conflict.path, content);
	}

	/** Resolve a conflict by choosing the current local state or the incoming remote state. */
	async resolveConflict(
		conflict: ConflictAction,
		resolution: "local" | "remote"
	): Promise<void> {
		await this.assertConflictUnchanged(conflict);

		if (conflict.kind === "delete-modify") {
			if (conflict.deletedSide === "local") {
				if (resolution === "local") {
					await this.executeDeleteRemote(conflict.path);
				} else {
					const content = await this.downloadRemoteContent(conflict.path);
					await this.recordSyncedContent(conflict.path, content);
				}
			} else {
				if (resolution === "local") {
					const content = await this.uploadLocalContent(conflict.path);
					await this.recordSyncedContent(conflict.path, content);
				} else {
					await this.executeDeleteLocal(conflict.path);
				}
			}
		} else if (resolution === "local") {
			const content = await this.uploadLocalContent(conflict.path);
			await this.recordSyncedContent(conflict.path, content);
		} else {
			const content = await this.downloadRemoteContent(conflict.path);
			await this.recordSyncedContent(conflict.path, content);
		}
		await this.saveState();
	}

	/** Apply a user-reviewed text merge for one content conflict. */
	async resolveMergedConflict(conflict: ConflictAction, mergedText: string): Promise<void> {
		await this.applyMergedContent(conflict, mergedText);
		await this.saveState();
	}

	/** Get text content of a local file; unlike the diff preview fallback, errors stay errors. */
	async getLocalText(path: string): Promise<string> {
		const content = await this.vault.adapter.readBinary(obsNormalize(path));
		const text = decodeMergeText(content);
		if (text === null) throw new Error(`${path} is not mergeable UTF-8 text`);
		return text;
	}

	/** Download and return text content of a remote file. */
	async getRemoteText(path: string): Promise<string> {
		const content = await this.client.downloadFile(this.remotePath(path));
		const text = decodeMergeText(content);
		if (text === null) throw new Error(`${path} is not mergeable UTF-8 text`);
		return text;
	}
}

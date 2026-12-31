import { test } from "node:test";
import { strict as assert } from "node:assert";
import { SyncEngine } from "./sync-engine";
import { DEFAULT_SETTINGS, type SyncAction, type YaDiskResource } from "./types";
import { applyMergeChoices } from "./text-merge";
import { computeMd5Hex } from "./utils";

type FileInput = string | Uint8Array;
type VaultParameter = ConstructorParameters<typeof SyncEngine>[0];
type ClientParameter = ConstructorParameters<typeof SyncEngine>[1];
type ConflictAction = Extract<SyncAction, { type: "conflict" }>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toArrayBuffer(value: FileInput | ArrayBuffer): ArrayBuffer {
	if (value instanceof ArrayBuffer) return copyArrayBuffer(value);
	const bytes = typeof value === "string" ? encoder.encode(value) : value;
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function copyArrayBuffer(content: ArrayBuffer): ArrayBuffer {
	return content.slice(0);
}

class FakeVault {
	private files = new Map<string, { content: ArrayBuffer; mtime: number }>();
	private textFiles = new Map<string, string>();
	private directories = new Set<string>();
	private clock = 1;

	adapter = {
		exists: async (path: string): Promise<boolean> =>
			this.files.has(path) || this.textFiles.has(path) || this.directories.has(path),
		mkdir: async (path: string): Promise<void> => {
			this.directories.add(path);
		},
		writeBinary: async (path: string, content: ArrayBuffer): Promise<void> => {
			this.files.set(path, { content: copyArrayBuffer(content), mtime: this.clock++ });
		},
		readBinary: async (path: string): Promise<ArrayBuffer> => {
			const file = this.files.get(path);
			if (!file) throw new Error(`Missing local file: ${path}`);
			return copyArrayBuffer(file.content);
		},
		list: async (path: string): Promise<{ files: string[]; folders: string[] }> => ({
			files: [...this.files.keys()].filter((file) => file.startsWith(`${path}/`)),
			folders: [],
		}),
		remove: async (path: string): Promise<void> => {
			if (!this.files.delete(path)) throw new Error(`Missing local file: ${path}`);
		},
		read: async (path: string): Promise<string> => {
			const text = this.textFiles.get(path);
			if (text !== undefined) return text;
			const file = this.files.get(path);
			if (!file) throw new Error(`Missing local text file: ${path}`);
			return decoder.decode(copyArrayBuffer(file.content));
		},
		write: async (path: string, content: string): Promise<void> => {
			this.textFiles.set(path, content);
		},
	};

	getFiles(): Array<{ path: string; stat: { mtime: number } }> {
		return [...this.files.entries()].map(([path, file]) => ({
			path,
			stat: { mtime: file.mtime },
		}));
	}

	async readBinary(file: { path: string }): Promise<ArrayBuffer> {
		return this.adapter.readBinary(file.path);
	}

	async writeLocal(path: string, content: FileInput): Promise<void> {
		await this.adapter.writeBinary(path, toArrayBuffer(content));
	}

	async deleteLocal(path: string): Promise<void> {
		await this.adapter.remove(path);
	}

	readLocalText(path: string): string {
		const file = this.files.get(path);
		if (!file) throw new Error(`Missing local file: ${path}`);
		return decoder.decode(copyArrayBuffer(file.content));
	}
}

class FakeYandexDisk {
	private files = new Map<string, { content: ArrayBuffer; modified: string }>();
	private clock = Date.parse("2026-01-01T00:00:00.000Z");
	failNextUpload = false;

	private key(remotePath: string): string {
		const prefix = "/ObsidianSync/";
		return remotePath.startsWith(prefix) ? remotePath.slice(prefix.length) : remotePath;
	}

	private resource(key: string): YaDiskResource {
		const file = this.files.get(key);
		if (!file) throw new Error(`Missing remote file: ${key}`);
		return {
			name: key.slice(key.lastIndexOf("/") + 1),
			path: `disk:/ObsidianSync/${key}`,
			type: "file",
			modified: file.modified,
			md5: computeMd5Hex(copyArrayBuffer(file.content)),
			size: file.content.byteLength,
		};
	}

	async listAllFiles(): Promise<YaDiskResource[]> {
		return [...this.files.keys()].map((key) => this.resource(key));
	}

	async getResource(remotePath: string): Promise<YaDiskResource | null> {
		const key = this.key(remotePath);
		return this.files.has(key) ? this.resource(key) : null;
	}

	async mkdir(): Promise<void> {}

	async uploadFile(remotePath: string, content: ArrayBuffer): Promise<void> {
		if (this.failNextUpload) {
			this.failNextUpload = false;
			throw new Error("injected upload failure");
		}
		this.setContent(remotePath, content);
	}

	async downloadFile(remotePath: string): Promise<ArrayBuffer> {
		const file = this.files.get(this.key(remotePath));
		if (!file) throw new Error(`Missing remote file: ${remotePath}`);
		return copyArrayBuffer(file.content);
	}

	async deleteResource(remotePath: string): Promise<void> {
		if (!this.files.delete(this.key(remotePath))) throw new Error("404 not found");
	}

	setContent(remotePath: string, content: FileInput | ArrayBuffer): void {
		this.files.set(this.key(remotePath), {
			content: toArrayBuffer(content),
			modified: new Date((this.clock += 1000)).toISOString(),
		});
	}

	readText(localPath: string): string {
		const file = this.files.get(localPath);
		if (!file) throw new Error(`Missing remote file: ${localPath}`);
		return decoder.decode(copyArrayBuffer(file.content));
	}
}

function createHarness(
	localFiles: Record<string, FileInput> = {},
	remoteFiles: Record<string, FileInput> = {}
) {
	const vault = new FakeVault();
	const remote = new FakeYandexDisk();
	for (const [path, content] of Object.entries(localFiles)) {
		void vault.writeLocal(path, content);
	}
	for (const [path, content] of Object.entries(remoteFiles)) {
		remote.setContent(path, content);
	}
	const settings = {
		...DEFAULT_SETTINGS,
		enableVersioning: false,
		excludePatterns: [],
		conflictStrategy: "ask" as const,
	};
	const engine = new SyncEngine(
		vault as unknown as VaultParameter,
		remote as unknown as ClientParameter,
		settings
	);
	return { engine, vault, remote };
}

async function createSyncedHarness(content: FileInput) {
	const harness = createHarness({ "note.md": content }, { "note.md": content });
	assert.deepEqual(await harness.engine.sync(), []);
	return harness;
}

function expectContentConflict(action: unknown): ConflictAction {
	if (typeof action !== "object" || action === null) throw new Error("Expected a conflict action");
	const conflict = action as ConflictAction;
	if (conflict.type !== "conflict") throw new Error("Expected a conflict action");
	return conflict;
}

function incomingMergeChoice(conflict: ConflictAction): string {
	assert.ok(conflict.merge, "expected prepared merge");
	const conflictIndex = conflict.merge.blocks.findIndex((block) => block.kind === "conflict");
	assert.notEqual(conflictIndex, -1);
	return applyMergeChoices(conflict.merge, new Map([[conflictIndex, "incoming"]]));
}

test("non-overlapping text edits are merged automatically on both sides", async () => {
	const { engine, vault, remote } = await createSyncedHarness("start\nmiddle\nend\n");
	await vault.writeLocal("note.md", "start\nlocal\nmiddle\nend\n");
	remote.setContent("note.md", "start\nmiddle\nremote\nend\n");

	assert.deepEqual(await engine.sync(), []);
	const expected = "start\nlocal\nmiddle\nremote\nend\n";
	assert.equal(vault.readLocalText("note.md"), expected);
	assert.equal(remote.readText("note.md"), expected);
	assert.deepEqual(await engine.sync(), []);
});

test("an unresolved conflict is repeated and can be resolved from the next cycle", async () => {
	const { engine, vault, remote } = await createSyncedHarness("start\nmiddle\nend\n");
	await vault.writeLocal("note.md", "start\nlocal\nend\n");
	remote.setContent("note.md", "start\nremote\nend\n");

	const first = await engine.sync();
	assert.equal(first.length, 1);
	assert.equal(vault.readLocalText("note.md"), "start\nlocal\nend\n");
	assert.equal(remote.readText("note.md"), "start\nremote\nend\n");

	const repeated = await engine.sync();
	assert.equal(repeated.length, 1);
	const conflict = expectContentConflict(repeated[0]);
	const mergedText = incomingMergeChoice(conflict);
	await engine.resolveMergedConflict(conflict, mergedText);

	assert.equal(vault.readLocalText("note.md"), "start\nremote\nend\n");
	assert.equal(remote.readText("note.md"), "start\nremote\nend\n");
	assert.deepEqual(await engine.sync(), []);
});

test("resolution is rejected when the incoming version changed after conflict detection", async () => {
	const { engine, vault, remote } = await createSyncedHarness("start\nmiddle\nend\n");
	await vault.writeLocal("note.md", "start\nlocal\nend\n");
	remote.setContent("note.md", "start\nremote\nend\n");
	const conflicts = await engine.sync();
	const conflict = expectContentConflict(conflicts[0]);
	remote.setContent("note.md", "start\nnewer remote\nend\n");

	await assert.rejects(
		engine.resolveMergedConflict(conflict, incomingMergeChoice(conflict)),
		/Remote version .*changed/
	);
	assert.equal(vault.readLocalText("note.md"), "start\nlocal\nend\n");
	assert.equal(remote.readText("note.md"), "start\nnewer remote\nend\n");
});

test("first run registers different content as a manual two-way conflict without overwriting", async () => {
	const { engine, vault, remote } = createHarness(
		{ "note.md": "local\n" },
		{ "note.md": "remote\n" }
	);

	const conflicts = await engine.sync();
	assert.equal(conflicts.length, 1);
	const conflict = expectContentConflict(conflicts[0]);
	assert.equal(conflict.baseHash, undefined);
	assert.equal(conflict.merge?.mode, "two-way");
	assert.equal(vault.readLocalText("note.md"), "local\n");
	assert.equal(remote.readText("note.md"), "remote\n");
});

test("delete/modify conflict can restore the modified incoming version", async () => {
	const { engine, vault, remote } = await createSyncedHarness("base\n");
	await vault.deleteLocal("note.md");
	remote.setContent("note.md", "modified remotely\n");

	const conflicts = await engine.sync();
	assert.equal(conflicts.length, 1);
	const conflict = expectContentConflict(conflicts[0]);
	assert.equal(conflict.kind, "delete-modify");
	assert.equal(conflict.deletedSide, "local");

	await engine.resolveConflict(conflict, "remote");
	assert.equal(vault.readLocalText("note.md"), "modified remotely\n");
	assert.equal(remote.readText("note.md"), "modified remotely\n");
	assert.deepEqual(await engine.sync(), []);
});

test("invalid UTF-8 conflict does not auto-merge and strict text access fails", async () => {
	const binary = new Uint8Array([0xff, 0xfe, 0x00]);
	const { engine, vault, remote } = await createSyncedHarness(binary);
	await vault.writeLocal("note.md", new Uint8Array([0xff, 0xfe, 0x01]));
	remote.setContent("note.md", new Uint8Array([0xff, 0xfe, 0x02]));
	const conflicts = await engine.sync();

	assert.equal(conflicts.length, 1);
	const conflict = expectContentConflict(conflicts[0]);
	assert.equal(conflict.merge, undefined);
	await assert.rejects(engine.getLocalText("note.md"), /not mergeable UTF-8/);
});

test("a failed auto-merge upload preserves the conflict for the next successful cycle", async () => {
	const { engine, vault, remote } = await createSyncedHarness("start\nmiddle\nend\n");
	await vault.writeLocal("note.md", "start\nlocal\nmiddle\nend\n");
	remote.setContent("note.md", "start\nmiddle\nremote\nend\n");
	remote.failNextUpload = true;

	const conflicts = await engine.sync();
	assert.equal(conflicts.length, 1);
	assert.equal(vault.readLocalText("note.md"), "start\nlocal\nmiddle\nend\n");
	assert.equal(remote.readText("note.md"), "start\nmiddle\nremote\nend\n");

	assert.deepEqual(await engine.sync(), []);
	const expected = "start\nlocal\nmiddle\nremote\nend\n";
	assert.equal(vault.readLocalText("note.md"), expected);
	assert.equal(remote.readText("note.md"), expected);
});

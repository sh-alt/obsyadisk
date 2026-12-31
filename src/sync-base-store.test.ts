import { test } from "node:test";
import { strict as assert } from "node:assert";
import { SyncBaseStore } from "./sync-base-store";

class FakeAdapter {
	files = new Map<string, ArrayBuffer>();
	directories = new Set<string>();

	async exists(path: string): Promise<boolean> {
		return this.files.has(path) || this.directories.has(path);
	}

	async mkdir(path: string): Promise<void> {
		this.directories.add(path);
	}

	async writeBinary(path: string, content: ArrayBuffer): Promise<void> {
		this.files.set(path, content.slice(0));
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		const content = this.files.get(path);
		if (!content) throw new Error(`Missing ${path}`);
		return content.slice(0);
	}

	async list(path: string): Promise<{ files: string[]; folders: string[] }> {
		const prefix = `${path}/`;
		return {
			files: [...this.files.keys()].filter((file) => file.startsWith(prefix)),
			folders: [],
		};
	}

	async remove(path: string): Promise<void> {
		this.files.delete(path);
	}
}

function createStore(): { store: SyncBaseStore; adapter: FakeAdapter } {
	const adapter = new FakeAdapter();
	return { store: new SyncBaseStore(adapter), adapter };
}

test("snapshot roundtrip is content-addressed", async () => {
	const { store, adapter } = createStore();
	const content = new TextEncoder().encode("base\n").buffer;
	const hash = await store.put(content);
	assert.equal(await store.put(content), hash);
	assert.equal(adapter.files.size, 1);
	assert.equal(new TextDecoder().decode((await store.get(hash))!), "base\n");
});

test("corrupt and missing snapshots are rejected", async () => {
	const { store, adapter } = createStore();
	const hash = await store.put(new TextEncoder().encode("base").buffer);
	await adapter.writeBinary(`.obsyadisk-state/base/${hash}`, new TextEncoder().encode("corrupt").buffer);
	assert.equal(await store.get(hash), null);
	assert.equal(await store.get("0".repeat(64)), null);
	assert.equal(await store.get("../state"), null);
});

test("prune removes only unreferenced snapshots", async () => {
	const { store, adapter } = createStore();
	const keep = await store.put(new TextEncoder().encode("keep").buffer);
	const remove = await store.put(new TextEncoder().encode("remove").buffer);
	await store.prune([keep]);
	assert.notEqual(await store.get(keep), null);
	assert.equal(await store.get(remove), null);
	assert.equal(adapter.files.size, 1);
});

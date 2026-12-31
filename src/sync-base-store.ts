const BASE_ROOT = ".obsyadisk-state";
const BASE_DIRECTORY = `${BASE_ROOT}/base`;
const SHA256_HEX = /^[0-9a-f]{64}$/;

async function sha256Hex(content: ArrayBuffer): Promise<string> {
	if (!globalThis.crypto?.subtle) {
		throw new Error("Web Crypto SHA-256 is unavailable");
	}
	const digest = await globalThis.crypto.subtle.digest("SHA-256", content);
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface SyncBaseAdapter {
	exists(path: string): Promise<boolean>;
	mkdir(path: string): Promise<void>;
	writeBinary(path: string, content: ArrayBuffer): Promise<void>;
	readBinary(path: string): Promise<ArrayBuffer>;
	list(path: string): Promise<{ files: string[]; folders: string[] }>;
	remove(path: string): Promise<void>;
}

/** Content-addressed snapshots of the last successfully synchronized content. */
export class SyncBaseStore {
	constructor(private adapter: SyncBaseAdapter) {}

	private snapshotPath(hash: string): string {
		return `${BASE_DIRECTORY}/${hash}`;
	}

	async put(content: ArrayBuffer): Promise<string> {
		const hash = await sha256Hex(content);
		const path = this.snapshotPath(hash);
		if (await this.adapter.exists(path)) return hash;

		if (!(await this.adapter.exists(BASE_ROOT))) {
			await this.adapter.mkdir(BASE_ROOT);
		}
		if (!(await this.adapter.exists(BASE_DIRECTORY))) {
			await this.adapter.mkdir(BASE_DIRECTORY);
		}
		await this.adapter.writeBinary(path, content);
		return hash;
	}

	async get(hash: string | undefined): Promise<ArrayBuffer | null> {
		if (!hash || !SHA256_HEX.test(hash)) return null;
		const path = this.snapshotPath(hash);
		if (!(await this.adapter.exists(path))) return null;
		const content = await this.adapter.readBinary(path);
		return (await sha256Hex(content)) === hash ? content : null;
	}

	async prune(referencedHashes: Iterable<string>): Promise<void> {
		if (!(await this.adapter.exists(BASE_DIRECTORY))) return;
		const referenced = new Set(referencedHashes);
		const listed = await this.adapter.list(BASE_DIRECTORY);
		await Promise.all(listed.files.map(async (path) => {
			const hash = path.slice(path.lastIndexOf("/") + 1);
			if (!referenced.has(hash)) await this.adapter.remove(path);
		}));
	}
}

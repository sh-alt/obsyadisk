import * as SparkMD5 from "spark-md5";

/** Compute MD5 hash of an ArrayBuffer — result matches Yandex.Disk md5 field */
export function computeMd5Hex(buffer: ArrayBuffer): string {
	return SparkMD5.ArrayBuffer.hash(buffer);
}

/** Convert string to ArrayBuffer (UTF-8) */
export function stringToBuffer(str: string): ArrayBuffer {
	return new TextEncoder().encode(str).buffer;
}

/** Convert ArrayBuffer to string (UTF-8) */
export function bufferToString(buf: ArrayBuffer): string {
	return new TextDecoder().decode(buf);
}

/** Check if a path matches any of the exclude patterns (simple glob) */
export function isExcluded(filePath: string, patterns: string[]): boolean {
	for (const pattern of patterns) {
		if (matchGlob(filePath, pattern)) return true;
	}
	return false;
}

function matchGlob(str: string, pattern: string): boolean {
	// Convert glob to regex
	let regexStr = "^";
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern[i];
		if (c === "*") {
			if (pattern[i + 1] === "*") {
				regexStr += ".*";
				i++; // skip second *
				if (pattern[i + 1] === "/") i++; // skip /
			} else {
				regexStr += "[^/]*";
			}
		} else if (c === "?") {
			regexStr += "[^/]";
		} else if (c === ".") {
			regexStr += "\\.";
		} else if (/[\\^$|+()[\]{}]/.test(c)) {
			regexStr += "\\" + c;
		} else {
			regexStr += c;
		}
	}
	regexStr += "$";
	return new RegExp(regexStr).test(str);
}

/** Format date for commit messages, in local time (toISOString() is always UTC and looks deceptively local) */
export function formatDate(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
		date.getHours()
	)}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Normalize path separators to forward slash and remove leading slash */
export function normalizePath(p: string): string {
	return p.replace(/\\/g, "/").replace(/^\/+/, "");
}

export interface PromiseResolvers<T> {
	promise: Promise<T>;
	resolve: (value: T | PromiseLike<T>) => void;
	reject: (reason?: unknown) => void;
}

/** Promise.withResolvers with a fallback for the older WebViews allowed by minAppVersion 1.4. */
export function promiseWithResolvers<T>(): PromiseResolvers<T> {
	// TypeScript 5.3 predates the standard declaration; runtime support is checked explicitly.
	const promiseConstructor = Promise as PromiseConstructor & {
		withResolvers?: () => PromiseResolvers<T>;
	};
	if (typeof promiseConstructor.withResolvers === "function") return promiseConstructor.withResolvers();
	let resolvePromise!: (value: T | PromiseLike<T>) => void;
	let rejectPromise!: (reason?: unknown) => void;
	const promise = new Promise<T>((resolve, reject) => {
		resolvePromise = resolve;
		rejectPromise = reject;
	});
	return { promise, resolve: resolvePromise, reject: rejectPromise };
}

/** Simple debounce */
export function debounce<T extends (...args: any[]) => any>(
	fn: T,
	delay: number
): (...args: Parameters<T>) => void {
	let timer: ReturnType<typeof setTimeout> | null = null;
	return (...args: Parameters<T>) => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => fn(...args), delay);
	};
}

export class Notice {
	constructor(public message?: string) {}
}

export function normalizePath(path: string): string {
	return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

export async function requestUrl(): Promise<never> {
	throw new Error("requestUrl is unavailable in tests");
}

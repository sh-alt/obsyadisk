import diff3Merge from "diff3";

export const MAX_MERGE_BYTES = 2 * 1024 * 1024;

export type MergeChoice =
	| "current"
	| "incoming"
	| "both-current-first"
	| "both-incoming-first";

export interface CleanMergeBlock {
	kind: "clean";
	text: string;
}

export interface ConflictMergeBlock {
	kind: "conflict";
	base: string;
	current: string;
	incoming: string;
}

export type TextMergeBlock = CleanMergeBlock | ConflictMergeBlock;

export interface TextMergeResult {
	mode: "three-way" | "two-way";
	blocks: TextMergeBlock[];
	clean: boolean;
	mergedText: string | null;
	eol: string;
}

function splitLines(text: string): string[] {
	if (text.length === 0) return [];
	return (text.match(/^.*(?:\r?\n|$)/gm) ?? []).filter((line) => line.length > 0);
}

function detectEol(...texts: string[]): string {
	for (const text of texts) {
		const match = text.match(/\r\n|\n/);
		if (match) return match[0];
	}
	return "\n";
}

function buildResult(
	mode: TextMergeResult["mode"],
	eol: string,
	blocks: TextMergeBlock[]
): TextMergeResult {
	const clean = blocks.every((block) => block.kind === "clean");
	return {
		mode,
		blocks,
		clean,
		mergedText: clean
			? blocks.reduce((output, block) => output + (block.kind === "clean" ? block.text : ""), "")
			: null,
		eol,
	};
}

/** Merge two independently changed versions of a common base. */
export function mergeText(base: string, current: string, incoming: string): TextMergeResult {
	const rawBlocks = diff3Merge(splitLines(current), splitLines(base), splitLines(incoming));
	const blocks: TextMergeBlock[] = rawBlocks.map((block) => {
		if (block.ok) {
			return { kind: "clean", text: block.ok.join("") };
		}
		return {
			kind: "conflict",
			base: block.conflict.o.join(""),
			current: block.conflict.a.join(""),
			incoming: block.conflict.b.join(""),
		};
	});
	return buildResult("three-way", detectEol(current, incoming, base), blocks);
}

/**
 * Build a manual whole-file conflict when no trustworthy common base exists.
 * This function never performs an automatic two-way merge.
 */
export function mergeTextWithoutBase(current: string, incoming: string): TextMergeResult {
	if (current === incoming) {
		return buildResult("two-way", detectEol(current, incoming), [{ kind: "clean", text: current }]);
	}
	return buildResult("two-way", detectEol(current, incoming), [{
		kind: "conflict",
		base: "",
		current,
		incoming,
	}]);
}

function joinBoth(first: string, second: string, eol: string): string {
	if (!first || !second) return first + second;
	const separator = /(?:\r\n|\n)$/.test(first) ? "" : eol;
	return first + separator + second;
}

/** Apply one explicit choice to every conflict block. */
export function applyMergeChoices(
	result: TextMergeResult,
	choices: ReadonlyMap<number, MergeChoice>
): string {
	let output = "";
	for (let index = 0; index < result.blocks.length; index++) {
		const block = result.blocks[index];
		if (block.kind === "clean") {
			output += block.text;
			continue;
		}

		const choice = choices.get(index);
		if (!choice) throw new Error(`Conflict block ${index} has no resolution`);
		switch (choice) {
			case "current":
				output += block.current;
				break;
			case "incoming":
				output += block.incoming;
				break;
			case "both-current-first":
				output += joinBoth(block.current, block.incoming, result.eol);
				break;
			case "both-incoming-first":
				output += joinBoth(block.incoming, block.current, result.eol);
				break;
		}
	}
	return output;
}

/** Decode bounded UTF-8 text without silently replacing invalid input or a BOM. */
export function decodeMergeText(content: ArrayBuffer): string | null {
	if (content.byteLength > MAX_MERGE_BYTES) return null;
	const bytes = new Uint8Array(content);
	if (bytes.includes(0)) return null;
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return null;
	}
}

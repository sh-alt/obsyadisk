import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
	applyMergeChoices,
	decodeMergeText,
	mergeText,
	mergeTextWithoutBase,
	type MergeChoice,
} from "./text-merge";

function choices(index: number, choice: MergeChoice): ReadonlyMap<number, MergeChoice> {
	return new Map([[index, choice]]);
}

test("clean merge combines non-overlapping edits", () => {
	const result = mergeText("a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n");
	assert.equal(result.clean, true);
	assert.equal(result.mergedText, "A\nb\nC\n");
});

test("identical edits are accepted once", () => {
	const result = mergeText("a\nb\n", "a\nsame\n", "a\nsame\n");
	assert.equal(result.clean, true);
	assert.equal(result.mergedText, "a\nsame\n");
});

test("all four choices preserve surrounding clean blocks", () => {
	const result = mergeText("start\nbase\nend\n", "start\ncurrent\nend\n", "start\nincoming\nend\n");
	assert.equal(result.clean, false);
	assert.equal(applyMergeChoices(result, choices(1, "current")), "start\ncurrent\nend\n");
	assert.equal(applyMergeChoices(result, choices(1, "incoming")), "start\nincoming\nend\n");
	assert.equal(applyMergeChoices(result, choices(1, "both-current-first")), "start\ncurrent\nincoming\nend\n");
	assert.equal(applyMergeChoices(result, choices(1, "both-incoming-first")), "start\nincoming\ncurrent\nend\n");
});

test("different insertions at one position remain a conflict", () => {
	const result = mergeText("start\nend\n", "start\ncurrent\nend\n", "start\nincoming\nend\n");
	assert.equal(result.clean, false);
	assert.equal(applyMergeChoices(result, choices(1, "both-current-first")), "start\ncurrent\nincoming\nend\n");
});

test("multiple conflict blocks resolve independently", () => {
	const result = mergeText(
		"x\nb1\nmid\nb2\nz\n",
		"x\nc1\nmid\nc2\nz\n",
		"x\ni1\nmid\ni2\nz\n"
	);
	assert.equal(result.clean, false);
	assert.equal(
		applyMergeChoices(result, new Map<number, MergeChoice>([
			[1, "current"],
			[3, "both-incoming-first"],
		])),
		"x\nc1\nmid\ni2\nc2\nz\n"
	);
});

test("conservative diff3 groups adjacent overlapping regions instead of guessing", () => {
	const result = mergeText("a\nb\nc\nd\n", "A\nB\nc\nd\n", "a\nb\nC\nD\n");
	assert.equal(result.clean, false);
	assert.equal(result.blocks.length, 1);
});

test("missing choice is rejected", () => {
	const result = mergeText("base\n", "current\n", "incoming\n");
	assert.throws(() => applyMergeChoices(result, new Map()), /no resolution/);
});

test("two-way fallback offers whole-file choices without auto-merge", () => {
	const result = mergeTextWithoutBase("current\n", "incoming\n");
	assert.equal(result.clean, false);
	assert.equal(result.mode, "two-way");
	assert.equal(applyMergeChoices(result, choices(0, "both-current-first")), "current\nincoming\n");
});

test("both choices insert an EOL between unterminated EOF alternatives", () => {
	const result = mergeText("start\nbase", "start\ncurrent", "start\nincoming");
	assert.equal(applyMergeChoices(result, choices(1, "both-current-first")), "start\ncurrent\nincoming");
});

test("both choices use CRLF when that is the document EOL", () => {
	const result = mergeText("start\r\nbase", "start\r\ncurrent", "start\r\nincoming");
	assert.equal(applyMergeChoices(result, choices(1, "both-current-first")), "start\r\ncurrent\r\nincoming");
});

test("clean merge preserves empty content and repeated lines", () => {
	assert.equal(mergeText("", "", "").mergedText, "");
	const repeated = mergeText("x\nx\nend\n", "x\nlocal\nx\nend\n", "x\nx\nend\nremote\n");
	assert.equal(repeated.mergedText, "x\nlocal\nx\nend\nremote\n");
});

test("strict decoder preserves BOM and rejects invalid UTF-8, NUL and large input", () => {
	const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);
	assert.equal(decodeMergeText(bom.buffer), "\uFEFFa");
	assert.equal(decodeMergeText(new Uint8Array([0xc3, 0x28]).buffer), null);
	assert.equal(decodeMergeText(new Uint8Array([0x61, 0, 0x62]).buffer), null);
	const large = new Uint8Array(2 * 1024 * 1024 + 1);
	large.fill(0x61);
	assert.equal(decodeMergeText(large.buffer), null);
});

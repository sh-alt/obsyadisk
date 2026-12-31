declare module "diff" {
	export interface Change {
		value: string;
		added?: boolean;
		removed?: boolean;
		count?: number;
	}

	export function diffLines(oldStr: string, newStr: string): Change[];

	export function createTwoFilesPatch(
		oldFileName: string,
		newFileName: string,
		oldStr: string,
		newStr: string,
		oldHeader?: string,
		newHeader?: string,
		options?: { context?: number }
	): string;
}

declare module "diff3" {
	export interface Diff3Conflict {
		a: string[];
		aIndex: number;
		o: string[];
		oIndex: number;
		b: string[];
		bIndex: number;
	}

	export type Diff3MergeBlock =
		| { ok: string[]; conflict?: never }
		| { ok?: never; conflict: Diff3Conflict };

	function diff3Merge(a: string[], o: string[], b: string[]): Diff3MergeBlock[];
	export default diff3Merge;
}

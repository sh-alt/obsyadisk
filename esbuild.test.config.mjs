import esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const outdir = await mkdtemp(join(tmpdir(), "obsyadisk-test-"));
try {
	await esbuild.build({
		entryPoints: ["src/sync-engine.integration.test.ts"],
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		alias: {
			obsidian: "./src/test-obsidian-stub.ts",
		},
		outfile: join(outdir, "sync-engine.integration.test.cjs"),
		logLevel: "warning",
	});
	const result = spawnSync(process.execPath, ["--test", join(outdir, "sync-engine.integration.test.cjs")], {
		stdio: "inherit",
	});
	if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
	await rm(outdir, { recursive: true, force: true });
}

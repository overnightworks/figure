import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const consumerSource = join(dirname(fileURLToPath(import.meta.url)), 'consumer');
const repositoryRoot = resolve(consumerSource, '../../..');
/** The consumer's pages: one that only checks, one that shows looks through the look step. */
const consumerPages = ['index.html', 'look.html'];

/** Packs the working tree into `directory` as pnpm does for a release and returns the tarball's path. */
function packTarball(directory: string): string {
	execFileSync('pnpm', ['pack', '--pack-destination', directory], { cwd: repositoryRoot, stdio: 'pipe' });
	return join(directory, readdirSync(directory).find((name) => name.endsWith('.tgz'))!);
}

export interface BuiltConsumer {
	/** The pages of an app that installed figure and video's browser package. */
	readonly bundleDirectory: string;
	/** The pages of the same app before it added video's package. */
	readonly withoutVideoDirectory: string;
	remove(): void;
}

/** Where the bundle without video's package lies beside the one with it. */
const withoutVideoBeside = (bundleDirectory: string) => join(dirname(bundleDirectory), 'bundle-without-video');

/** The environment variable through which `scripts/run_consumer_check.sh` hands the specs a consumer it built before the drive. */
export const builtConsumerVariable = 'FIGURE_CONSUMER_BUNDLE';

/** The consumer the script built, or a fresh one when the specs run directly (as CI's `pnpm run test:consumer` does); the caller of a handed-over bundle removes it. */
export async function useConsumer(): Promise<BuiltConsumer> {
	const handedOver = process.env[builtConsumerVariable];
	return handedOver === undefined ? buildConsumer() : { bundleDirectory: handedOver, withoutVideoDirectory: withoutVideoBeside(handedOver), remove: () => undefined };
}

/** Fails unless the video package that the installed figure resolves is the one the app itself installed. */
function assertPeerIsTheApps(consumerDirectory: string): void {
	const apps = realpathSync(join(consumerDirectory, 'node_modules', 'overnightworks-video-browser'));
	const figures = realpathSync(join(realpathSync(join(consumerDirectory, 'node_modules', 'overnightworks-figure')), '..', 'overnightworks-video-browser'));
	if (figures !== apps) throw new Error(`figure resolves video's package to ${figures}, the app to ${apps}`);
}

/**
 * Installs the packed tarball into a temporary consumer with pnpm, as a host does, and bundles the consumer's pages for production; then
 * adds video's release tarball to that consumer, whose lockfile already holds figure, and bundles them again.
 */
export async function buildConsumer(): Promise<BuiltConsumer> {
	const workDirectory = mkdtempSync(join(tmpdir(), 'figure-consumer-'));
	const packDirectory = join(workDirectory, 'pack');
	const consumerDirectory = join(workDirectory, 'consumer');
	const bundleDirectory = join(workDirectory, 'bundle');
	const withoutVideoDirectory = withoutVideoBeside(bundleDirectory);
	const { devDependencies, packageManager } = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));
	const install = (tarball: string) => execFileSync('pnpm', ['add', '--ignore-scripts', tarball], { cwd: consumerDirectory, stdio: 'pipe' });
	const bundle = (outDir: string) =>
		build({
			root: consumerDirectory,
			configFile: false,
			logLevel: 'warn',
			build: { outDir, emptyOutDir: true, rollupOptions: { input: consumerPages.map((page) => join(consumerDirectory, page)) } }
		});
	try {
		mkdirSync(packDirectory);
		cpSync(consumerSource, consumerDirectory, { recursive: true });
		const manifest = join(consumerDirectory, 'package.json');
		writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), packageManager }));
		install(packTarball(packDirectory));
		await bundle(withoutVideoDirectory);
		install(devDependencies['overnightworks-video-browser']);
		assertPeerIsTheApps(consumerDirectory);
		await bundle(bundleDirectory);
	} catch (failure) {
		rmSync(workDirectory, { recursive: true, force: true });
		throw failure;
	}
	return { bundleDirectory, withoutVideoDirectory, remove: () => rmSync(workDirectory, { recursive: true, force: true }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	process.stdout.write(`${(await buildConsumer()).bundleDirectory}\n`);
}

import { readFileSync } from 'node:fs';
import { checkClip, checkFigure, checkRoom } from './check.js';
import { refusalDescriptions, type Refusal } from './codes.js';

/** The exit codes are quality's: 0 yes, 1 no, 2 could not answer. */
export const EXIT_PASSED = 0;
export const EXIT_REFUSED = 1;
export const EXIT_UNJUDGED = 2;

export interface Output {
	readonly stdout: (line: string) => void;
	readonly stderr: (line: string) => void;
}

/** The check each value of `--as` runs; a file without `--as` is a figure. */
const checksOfKind = { clip: checkClip, room: checkRoom } as const satisfies Record<string, (bytes: Uint8Array) => Refusal[]>;

function isKind(value: string | undefined): value is keyof typeof checksOfKind {
	return value !== undefined && Object.hasOwn(checksOfKind, value);
}

const USAGE = `usage: figure check [--as ${Object.keys(checksOfKind).join('|')}] <file>...`;

function checkOne(file: string, check: (bytes: Uint8Array) => Refusal[], prefix: string, output: Output): number {
	let bytes: Uint8Array;
	try {
		bytes = readFileSync(file);
	} catch (error) {
		output.stderr(`cannot read ${file}: ${String(error)}`);
		return EXIT_UNJUDGED;
	}
	const refusals = check(bytes);
	if (refusals.length === 0) {
		output.stdout(`${file}: passes every rule`);
		return EXIT_PASSED;
	}
	for (const { code, detail } of refusals) {
		const suffix = detail === undefined ? '' : ` (${detail})`;
		output.stdout(`${prefix}${code}: ${refusalDescriptions[code]}${suffix}`);
	}
	return EXIT_REFUSED;
}

/** The package's one output owner and its one filesystem boundary. */
export function runCommand(argv: readonly string[], output: Output): number {
	const [command, ...checkArguments] = argv;
	if (command !== 'check') {
		output.stderr(`unknown command: ${command ?? '(none)'}; ${USAGE}`);
		return EXIT_UNJUDGED;
	}
	// `--as` comes right after `check`, a key of `checksOfKind` is its value, and files without it are figures.
	const hasKind = checkArguments[0] === '--as';
	const kind = checkArguments[1];
	const files = checkArguments.slice(hasKind ? 2 : 0);
	if ((hasKind && !isKind(kind)) || files.length === 0 || files.includes('--as')) {
		output.stderr(USAGE);
		return EXIT_UNJUDGED;
	}
	const check = hasKind && isKind(kind) ? checksOfKind[kind] : checkFigure;
	let exitCode = EXIT_PASSED;
	for (const file of files) {
		exitCode = Math.max(exitCode, checkOne(file, check, files.length > 1 ? `${file}: ` : '', output));
	}
	return exitCode;
}

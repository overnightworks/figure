import { defaultFraming, isFigureFraming, type FigureFraming } from '../../src/framings.js';
import { figureGesture } from '../../src/gestures.js';
import { mount } from '../../src/draw.js';
import type { FigureMood, MouthShape } from '../../src/expressions.js';
import type { FigureHandle, SpokenSounds } from '../../src/mountOptions.js';
import { figureSignal, type FigureSignal } from '../../src/signals.js';
import { buildConformantVrm } from '../figureFixtures.js';
import { buildRoomGlb } from '../roomBuilder.js';
import { syntheticSequence, syntheticVoice, type SyntheticSequence } from '../syntheticVoice.js';

/** The CSS widths the stage mounts at, in pixels: a phone and a desktop. */
const cssWidths = [390, 1280];
/** The canvas is four units wide and five high: a portrait frame for any of the four framings. */
const heightPerWidth = 1.25;

/** One drawing of the stage: its canvas sits in `mountPoint`, its signal is written beside it. */
interface Slot {
	readonly cssWidth: number;
	readonly mountPoint: HTMLElement;
	readonly signalText: HTMLElement;
	readonly mountAgain: HTMLButtonElement;
	handle: FigureHandle | undefined;
}

/** The figure every drawing mounts: the synthetic one until the visitor picks a file. */
let figureBytes: Uint8Array = buildConformantVrm();

/** The clip the visitor picked for the wave: none until picked, and then every drawing mounts with it. */
let clipBytes: Uint8Array | undefined;

/** The framing the stage shows: a freshly mounted figure is drawn in it at once. */
let framing: FigureFraming = defaultFraming;

/** The room the stage shows while it is on: the synthetic one until the visitor picks a file. */
let roomBytes: Uint8Array = buildRoomGlb();

/** Whether the stage shows its room: a freshly mounted figure is handed it at once. */
let roomShown = false;

/** Whether the stage reports its agent as thinking: a freshly mounted figure is told at once. */
let thinking = false;

/** Whom the stage reports as speaking: nobody, an element at the left edge, one at the right edge, or one the visitor drags. */
type SpeakerChoice = 'nobody' | 'left' | 'right' | 'drag';

/** The element each choice but nobody names, a small marker that sits in the viewport while its choice is the speaker. */
const speakerMarkers = new Map<SpeakerChoice, HTMLElement>();

/** The speaker the stage reports: a freshly mounted figure is told at once. */
let speaker: HTMLElement | null = null;

/** What the stage reports its agent as saying: nothing until the visitor starts a sentence. A freshly mounted figure is told at once. */
type Sentence = { readonly voice?: AudioNode; readonly mood?: FigureMood; readonly sounds?: SpokenSounds } | null;

let sentence: Sentence = null;

/** The mood the visitor chose for what the agent says, none until chosen; it applies to the sentence that plays and to the next ones. */
let mood: FigureMood | undefined;

/** The share of the voices' level the visitor hears. */
const heardGain = 0.3;

/** The stage's one audio context, made on the first click that needs one, and the node that carries the voices to the speakers. */
interface Audio {
	readonly context: AudioContext;
	readonly speakers: GainNode;
}

let audio: Audio | undefined;

/** Ends the sound of the sentence that plays, if any. */
let silence = () => {};

/** Writes a signal beside the slot only while its canvas is the one shown: a replaced canvas still records its own signal. */
function showSignal(slot: Slot, canvas: HTMLCanvasElement, signal: FigureSignal): void {
	canvas.dataset.signal = signal;
	if (!slot.mountPoint.contains(canvas)) return;
	slot.signalText.textContent = signal;
	slot.mountAgain.hidden = signal === figureSignal.drawn;
}

/** Mounts `figureBytes` on a fresh canvas: a freed canvas gives no new context, so a drawing never reuses one. */
async function mountSlot(slot: Slot): Promise<void> {
	slot.handle?.dispose();
	const canvas = document.createElement('canvas');
	canvas.style.width = `${slot.cssWidth}px`;
	canvas.style.height = `${Math.round(slot.cssWidth * heightPerWidth)}px`;
	slot.mountPoint.replaceChildren(canvas);
	slot.signalText.textContent = 'mounting';
	slot.mountAgain.hidden = true;
	const gestures = clipBytes === undefined ? undefined : { [figureGesture.wave]: clipBytes };
	const handle = await mount(canvas, figureBytes, { gestures, framing, room: roomShown ? roomBytes : undefined, onSignal: (signal) => showSignal(slot, canvas, signal) });
	// A mount that resolves after a newer one replaced its canvas is released here, so its context and loop do not leak.
	if (!slot.mountPoint.contains(canvas)) {
		handle.dispose();
		return;
	}
	slot.handle = handle;
	// The mount option is the framing at the call; a choice made while it awaited is told here.
	handle.frame(framing);
	handle.room(roomShown ? roomBytes : null);
	handle.think(thinking);
	handle.listen(speaker);
	handle.speak(sentence);
}

function createSlot(cssWidth: number, stage: HTMLElement): Slot {
	const section = document.createElement('section');
	// The script policy allows no inline style element: the drawing sits at the page's centre, so the left and right speaker markers lie equally far from its centre.
	section.style.width = 'max-content';
	section.style.marginInline = 'auto';
	const heading = document.createElement('h2');
	heading.textContent = `${cssWidth} px`;
	const mountPoint = document.createElement('div');
	const signalText = document.createElement('p');
	const mountAgain = document.createElement('button');
	mountAgain.type = 'button';
	mountAgain.textContent = 'mount again';
	mountAgain.hidden = true;
	section.append(heading, mountPoint, signalText, mountAgain);
	stage.append(section);
	const slot: Slot = { cssWidth, mountPoint, signalText, mountAgain, handle: undefined };
	mountAgain.addEventListener('click', () => void mountSlot(slot));
	return slot;
}

const stage = document.querySelector<HTMLElement>('#stage')!;
const framingButtons = document.querySelector<HTMLFieldSetElement>('#framing')!;
const thinkButton = document.querySelector<HTMLButtonElement>('#think')!;
const picker = document.querySelector<HTMLInputElement>('#picker')!;
const clipPicker = document.querySelector<HTMLInputElement>('#clip-picker')!;
const roomButton = document.querySelector<HTMLButtonElement>('#room')!;
const roomPicker = document.querySelector<HTMLInputElement>('#room-picker')!;
const voiceStatus = document.querySelector<HTMLElement>('#voice-status')!;
const voicePicker = document.querySelector<HTMLInputElement>('#voice-picker')!;
const moodChoice = document.querySelector<HTMLFieldSetElement>('#mood')!;
const slots = cssWidths.map((cssWidth) => createSlot(cssWidth, stage));

/** A marker the visitor can see and, for the dragged one, move with a pointer. */
function createSpeakerMarker(choice: SpeakerChoice, position: Partial<CSSStyleDeclaration>): HTMLElement {
	const marker = document.createElement('div');
	marker.dataset.speaker = choice;
	marker.textContent = 'speaker';
	marker.hidden = true;
	Object.assign(marker.style, { position: 'fixed', padding: '8px', background: 'gold', touchAction: 'none', ...position });
	document.body.append(marker);
	return marker;
}

/** Moves `marker` with the pointer while it is held on it. */
function makeDraggable(marker: HTMLElement): void {
	marker.style.cursor = 'grab';
	marker.addEventListener('pointerdown', (event) => marker.setPointerCapture(event.pointerId));
	marker.addEventListener('pointermove', (event) => {
		if (!marker.hasPointerCapture(event.pointerId)) return;
		marker.style.left = `${event.clientX - marker.offsetWidth / 2}px`;
		marker.style.top = `${event.clientY - marker.offsetHeight / 2}px`;
	});
}

speakerMarkers.set('left', createSpeakerMarker('left', { left: '8px', top: '40%' }));
speakerMarkers.set('right', createSpeakerMarker('right', { right: '8px', top: '40%' }));
speakerMarkers.set('drag', createSpeakerMarker('drag', { left: '50%', top: '60%' }));
makeDraggable(speakerMarkers.get('drag')!);

document.querySelector<HTMLFieldSetElement>('#speaker')!.addEventListener('change', (event) => {
	const choice = (event.target as HTMLInputElement).value as SpeakerChoice;
	speakerMarkers.forEach((marker, name) => {
		marker.hidden = name !== choice;
	});
	speaker = speakerMarkers.get(choice) ?? null;
	slots.forEach((slot) => slot.handle?.listen(speaker));
});

framingButtons.addEventListener('click', (event) => {
	const chosen = (event.target as HTMLElement).dataset.framing;
	if (!isFigureFraming(chosen)) return;
	framing = chosen;
	framingButtons.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.framing === chosen)));
	slots.forEach((slot) => slot.handle?.frame(chosen));
});

thinkButton.addEventListener('click', () => {
	thinking = !thinking;
	thinkButton.setAttribute('aria-pressed', String(thinking));
	slots.forEach((slot) => slot.handle?.think(thinking));
});

/** Tells every figure the room the stage shows now, and shows the choice on the button. */
function showRoomChoice(): void {
	roomButton.setAttribute('aria-pressed', String(roomShown));
	slots.forEach((slot) => slot.handle?.room(roomShown ? roomBytes : null));
}

roomButton.addEventListener('click', () => {
	roomShown = !roomShown;
	showRoomChoice();
});

roomPicker.addEventListener('change', async () => {
	const picked = roomPicker.files?.[0];
	if (picked === undefined) return;
	roomBytes = new Uint8Array(await picked.arrayBuffer());
	roomShown = true;
	showRoomChoice();
});

document.querySelector<HTMLButtonElement>('#wave')!.addEventListener('click', () => {
	slots.forEach((slot) => slot.handle?.gesture(figureGesture.wave));
});

/** Reports the sentence to every figure and shows it. */
function tell(next: Sentence, status: string): void {
	sentence = next;
	voiceStatus.textContent = status;
	slots.forEach((slot) => slot.handle?.speak(sentence));
}

/** The sentence `voice` speaks in the chosen mood, timed by `sounds` where it has them. */
function sentenceOf(voice?: AudioNode, sounds?: SpokenSounds): Sentence {
	return { ...(voice === undefined ? {} : { voice }), ...(sounds === undefined ? {} : { sounds }), ...(mood === undefined ? {} : { mood }) };
}

moodChoice.addEventListener('change', (event) => {
	const chosen = (event.target as HTMLInputElement).value;
	mood = chosen === '' ? undefined : (chosen as FigureMood);
	if (sentence !== null) tell(sentenceOf(sentence.voice, sentence.sounds), voiceStatus.textContent ?? '');
});

/** The number of the control that took the stage last. */
let lastControl = 0;

/** Takes the stage for a control and returns whether it still holds it: a control that waits checks after each wait before it starts audio. */
function takeControl(): () => boolean {
	const mine = ++lastControl;
	return () => mine === lastControl;
}

/** Tells the figures `next` and only then ends the sound of the sentence before it, so a figure releases its tap on a voice before the voice is disconnected; `silenceNext` ends the sound of `next`. */
function replaceSentence(next: Sentence, status: string, silenceNext: () => void = () => {}): void {
	const previous = silence;
	silence = silenceNext;
	tell(next, status);
	previous();
}

/** The audio context, made at the first call and running by the time it returns; a click is the user activation the browser asks for. */
async function runningAudio(): Promise<Audio> {
	if (audio === undefined) {
		const context = new AudioContext();
		const speakers = context.createGain();
		speakers.gain.value = heardGain;
		speakers.connect(context.destination);
		audio = { context, speakers };
	}
	await audio.context.resume();
	return audio;
}

function pickedVowel(): MouthShape {
	return document.querySelector<HTMLInputElement>('input[name="vowel"]:checked')!.value as MouthShape;
}

document.querySelector<HTMLButtonElement>('#speak')!.addEventListener('click', async () => {
	const stillMine = takeControl();
	const { context, speakers } = await runningAudio();
	if (!stillMine()) return;
	const vowel = pickedVowel();
	const voice = syntheticVoice(context, vowel);
	voice.output.connect(speakers);
	replaceSentence(sentenceOf(voice.output), `speaking ${vowel} (audio ${context.state})`, () => {
		voice.stop();
		voice.output.disconnect();
	});
});

voicePicker.addEventListener('change', async () => {
	const picked = voicePicker.files?.[0];
	if (picked === undefined) return;
	const stillMine = takeControl();
	const bytes = await picked.arrayBuffer();
	voicePicker.value = '';
	const { context, speakers } = await runningAudio();
	if (!stillMine()) return;
	let recording: AudioBuffer | undefined;
	try {
		recording = await context.decodeAudioData(bytes);
	} catch {
		recording = undefined;
	}
	if (!stillMine()) return;
	if (recording === undefined) {
		replaceSentence(null, 'not audio');
		return;
	}
	const source = context.createBufferSource();
	source.buffer = recording;
	const player = context.createGain();
	source.connect(player);
	player.connect(speakers);
	source.onended = () => replaceSentence(null, 'quiet');
	source.start();
	replaceSentence(sentenceOf(player), `speaking ${picked.name} (audio ${context.state})`, () => {
		source.onended = null;
		source.stop();
		player.disconnect();
	});
});

/** The sequence's sounds: lips that close on m, b and p between vowels, and `ʘ`, a sound the figure has no shape for, which the voice's own vowel shows. */
const sequenceSounds = ['m', 'a', 'm', 'a', 'b', 'iː', 'b', 'ʊ', 'p', 'ɔ', 'p', 'ɛ', 'ʘ', 'a'];
const sequenceSoundSeconds = 0.22;
/** How long the stall button holds the sequence's position still while its audio goes on, in milliseconds. */
const stallMilliseconds = 1500;

/** The sequence that speaks now, which the stall button holds. */
let sequence: SyntheticSequence | undefined;

/** The sounds the figures are told first by the sequence told in parts; the rest follows on the button, on the same voice and clock. */
const soundsToldFirst = 6;

/** Speaks a sequence over the picked vowel and tells the figures its first `told` sounds. */
async function speakSequence(told: number): Promise<void> {
	const stillMine = takeControl();
	const { context, speakers } = await runningAudio();
	if (!stillMine()) return;
	const vowel = pickedVowel();
	const speaking = syntheticSequence(
		context,
		vowel,
		sequenceSounds.map((ipa, index) => ({ ipa, start: index * sequenceSoundSeconds, end: (index + 1) * sequenceSoundSeconds }))
	);
	speaking.output.connect(speakers);
	sequence = speaking;
	replaceSentence(sentenceOf(speaking.output, { played: speaking.sounds.played, sounds: speaking.sounds.sounds.slice(0, told) }), `speaking a sequence over ${vowel} (audio ${context.state})`, () => {
		if (sequence === speaking) sequence = undefined;
		speaking.stop();
		speaking.output.disconnect();
	});
}

document.querySelector<HTMLButtonElement>('#speak-sequence')!.addEventListener('click', () => void speakSequence(sequenceSounds.length));
document.querySelector<HTMLButtonElement>('#speak-sequence-in-parts')!.addEventListener('click', () => void speakSequence(soundsToldFirst));

document.querySelector<HTMLButtonElement>('#tell-rest-of-sequence')!.addEventListener('click', () => {
	if (sequence !== undefined) tell(sentenceOf(sequence.output, sequence.sounds), voiceStatus.textContent ?? '');
});

document.querySelector<HTMLButtonElement>('#stall-sequence')!.addEventListener('click', () => {
	const stalled = sequence;
	if (stalled === undefined) return;
	stalled.hold();
	setTimeout(() => stalled.release(), stallMilliseconds);
});

document.querySelector<HTMLButtonElement>('#pause-audio')!.addEventListener('click', () => void audio?.context.suspend());
document.querySelector<HTMLButtonElement>('#resume-audio')!.addEventListener('click', () => void audio?.context.resume());

document.querySelector<HTMLButtonElement>('#speak-without-voice')!.addEventListener('click', () => {
	takeControl();
	replaceSentence(sentenceOf(), 'speaking without a voice');
});

document.querySelector<HTMLButtonElement>('#stop')!.addEventListener('click', () => {
	takeControl();
	replaceSentence(null, 'quiet');
});

clipPicker.addEventListener('change', async () => {
	const picked = clipPicker.files?.[0];
	if (picked === undefined) return;
	clipBytes = new Uint8Array(await picked.arrayBuffer());
	await Promise.all(slots.map((slot) => mountSlot(slot)));
});

picker.addEventListener('change', async () => {
	const picked = picker.files?.[0];
	if (picked === undefined) return;
	figureBytes = new Uint8Array(await picked.arrayBuffer());
	await Promise.all(slots.map((slot) => mountSlot(slot)));
});

void Promise.all(slots.map((slot) => mountSlot(slot)));

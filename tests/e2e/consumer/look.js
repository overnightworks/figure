import { preload, show } from 'overnightworks-figure/look';

const sheet = new CSSStyleSheet();
sheet.replaceSync('#host { position: relative; } #host > :is(canvas, video) { width: 240px; height: 300px; }');
document.adoptedStyleSheets = [sheet];

const host = document.getElementById('host');
const figure = { kind: 'figure', path: '/figure.vrm' };
const video = { kind: 'video', path: '/video', iceServers: [] };
const reports = [];
const note = (entry) => {
	reports.push(entry);
	host.dataset.reports = reports.join(', ');
};
const words = (report) => {
	if (report.state === 'none') return 'none';
	if (report.state === 'shown') return `shown ${report.look.kind}`;
	return `ended ${report.look.kind} ${report.reason}${report.wasShown ? ' while shown' : ''}`;
};

window.lookConsumer = {
	preload: (kind) => preload(kind),
	show: () => void show(host, [figure], { onReport: (report) => note(words(report)) }),
	showVideoFirst: () => void show(host, [video, figure], { onReport: (report) => note(words(report)) })
};

// Run by the page itself, because a page a test drives has had a user's gesture: the video is shown muted, then unmuted.
if (location.search === '?unmute-untouched') {
	let ordered = false;
	const step = show(host, [figure], {
		onReport: (report) => {
			note(words(report));
			if (report.state !== 'shown') return;
			if (report.look === video) {
				setTimeout(() => {
					step.mute(false);
					note('unmute returned');
				});
			} else if (!ordered) {
				ordered = true;
				step.mute(true);
				step.order([video, figure]);
			} else console.log('the figure is back');
		}
	});
}

import { preload, show } from 'overnightworks-figure/look';

const sheet = new CSSStyleSheet();
sheet.replaceSync('#host > canvas { width: 240px; height: 300px; }');
document.adoptedStyleSheets = [sheet];

const host = document.getElementById('host');
const reports = [];
window.lookConsumer = {
	preload: () => preload('figure'),
	show: () =>
		void show(host, [{ kind: 'figure', path: '/figure.vrm' }], {
			onReport: (report) => {
				reports.push(report.state === 'ended' ? `ended ${report.reason}` : report.state);
				host.dataset.reports = reports.join(' ');
			}
		})
};

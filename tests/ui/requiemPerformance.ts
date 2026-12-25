import { mount, tick, unmount } from 'svelte';
import ScoreViewer from '../../src/lib/ScoreViewer.svelte';
import { settings } from '../../src/lib/settingsStore';
import '../../src/app.css';

if (!import.meta.env.DEV) throw Error('Development-only fixture');
const result = document.querySelector('#result')!;
const app = document.querySelector<HTMLElement>('#app')!;
const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const p95 = (times: number[]) => +[...times].sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1].toFixed(1);
const button = (name: string) => app.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const canvas = () => app.querySelector<HTMLCanvasElement>('.pdf-canvas')!;
async function painted(check: () => boolean) {
	const deadline = performance.now() + 10000;
	while (!check()) {
		if (performance.now() > deadline) throw Error('Timed out waiting for score pixels');
		if (app.querySelector('.error')) throw Error(app.querySelector('.error')!.textContent ?? 'Viewer failed');
		await frame();
	}
	await frame();
}
try {
	const source = new URLSearchParams(location.search).get('pdf');
	if (!source?.startsWith('/benchmarks/') || !source.endsWith('.pdf') || source.includes('..'))
		throw Error('Supply ?pdf=/benchmarks/<local Requiem filename>.pdf');
	const response = await fetch(source);
	if (!response.ok) throw Error('Could not open local benchmark PDF');
	const blob = await response.blob();
	const bridge = new URLSearchParams(location.search).get('nativeBridge');
	let nativeRasters = 0;
	let nativeReads = 0;
	if (bridge) {
		const endpoint = new URL(bridge);
		if (endpoint.hostname !== '127.0.0.1') throw Error('Benchmark bridge must be on loopback');
		Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {
			async invoke(command: string, args: { page: number; width: number; height: number }) {
				if (command === 'read_score_file_binary') {
					nativeReads++;
					return blob.arrayBuffer();
				}
				if (command !== 'raster_local_scan') throw Error(command);
				endpoint.search = new URLSearchParams(Object.entries(args)
					.filter(([key]) => ['page', 'width', 'height'].includes(key))
					.map(([key, value]) => [key, String(value)])).toString();
				const raster = await fetch(endpoint);
				if (!raster.ok) throw Error('Native benchmark bridge failed');
				nativeRasters++;
				return raster.arrayBuffer();
			}
		} });
	}

	settings.update((value) => ({ ...value, autoLayout: false, dualPages: false, keepAwake: false }));
	const opens: number[] = [];
	const jumps: number[] = [];
	const turns: number[] = [];
	const pans: number[] = [];
	let coldOpenMs = 0;
	const count = Math.max(1, Math.min(30, Number(new URLSearchParams(location.search).get('runs')) || 8));
	for (let run = -1; run < count; run++) {
		const start = performance.now();
		const component = mount(ScoreViewer, {
			target: app,
			props: {
				score: { id: `requiem-run-${run}`, title: 'Fauré Requiem', composer: 'Gabriel Fauré', totalPages: 121, addedAt: 1, pdfBlob: blob, nativePath: bridge ? 'Requiem.pdf' : undefined },
				onClose() {}
			}
		});
		try {
			await painted(() => Boolean(canvas()?.width > 300 && !app.querySelector('.loading')));
			if (run === -1) {
				coldOpenMs = +(performance.now() - start).toFixed(1);
				continue;
			}
			opens.push(performance.now() - start);
			const next = button('Next page');
			await new Promise((resolve) => setTimeout(resolve, 400));
			const forward = performance.now();
			next.click();
			await tick();
			await painted(() => canvas().dataset.renderedPage === '2');
			turns.push(performance.now() - forward);
			const number = app.querySelector<HTMLInputElement>('input[aria-label="Page number"]')!;
			const target = String(57 + run);
			const jump = performance.now();
			number.value = target;
			number.dispatchEvent(new Event('input', { bubbles: true }));
			number.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
			await painted(() => canvas().dataset.renderedPage === target);
			jumps.push(performance.now() - jump);
			const workspace = app.querySelector<HTMLElement>('.workspace')!;
			let previous = await frame();
			for (let i = 0; i < 30; i++) {
				workspace.dispatchEvent(new WheelEvent('wheel', { deltaY: 5, bubbles: true, cancelable: true }));
				const time = await frame();
				pans.push(time - previous);
				previous = time;
			}
		} finally {
			await unmount(component);
		}
	}
		const timings = {
		warmOpenP95Ms: p95(opens), cachedTurnP95Ms: p95(turns),
		uncachedJumpP95Ms: p95(jumps), panFrameP95Ms: p95(pans),
		panFramesOver33Ms: pans.filter((ms) => ms > 33.1).length
	};
	const meetsTargets = coldOpenMs < 750 && timings.warmOpenP95Ms < 250 && timings.cachedTurnP95Ms < 33 &&
		timings.uncachedJumpP95Ms < 150 && timings.panFrameP95Ms <= 18 &&
		timings.panFramesOver33Ms / pans.length < 0.01;
	result.textContent = JSON.stringify({
		meetsTargets,
		status: bridge && (!nativeRasters || !meetsTargets) ? 'FAIL' : 'PASS', nativeReads, nativeRasters, coldOpenMs, pages: 121, bytes: blob.size, runs: opens.length,
		...timings
	}, null, 2);
} catch (error) {
	result.textContent = `FAIL: ${String(error)}`;
}

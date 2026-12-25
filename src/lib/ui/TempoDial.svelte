<script lang="ts">
	let { bpm, setTempo }: { bpm: number; setTempo: (value: number) => void } = $props();
	let gesture: { id: number; x: number; y: number; angle: number | null; tempo: number } | null = null;
	function start(event: PointerEvent) {
		if (event.button !== 0 || gesture) return;
		const ring = event.currentTarget as HTMLElement;
		const rect = ring.getBoundingClientRect();
		const x = rect.left + rect.width / 2;
		const y = rect.top + rect.height / 2;
		const radius = Math.hypot(event.clientX - x, event.clientY - y);
		if (radius < rect.width * 0.37 || radius > rect.width / 2) return;
		ring.focus();
		ring.setPointerCapture(event.pointerId);
		gesture = { id: event.pointerId, x, y, angle: Math.atan2(event.clientY - y, event.clientX - x), tempo: bpm };
	}
	function move(event: PointerEvent) {
		if (!gesture || gesture.id !== event.pointerId) return;
		const x = event.clientX - gesture.x;
		const y = event.clientY - gesture.y;
		if (Math.hypot(x, y) < 25) {
			gesture.angle = null;
			return;
		}
		const angle = Math.atan2(y, x);
		if (gesture.angle !== null) {
			const delta = Math.atan2(Math.sin(angle - gesture.angle), Math.cos(angle - gesture.angle));
			gesture.tempo = Math.max(30, Math.min(240, gesture.tempo + delta * 60 / Math.PI));
			setTempo(Math.round(gesture.tempo));
		}
		gesture.angle = angle;
	}
	function end(event: PointerEvent) {
		if (gesture?.id === event.pointerId) gesture = null;
	}
	function key(event: KeyboardEvent) {
		const values: Record<string, number> = {
			ArrowUp: bpm + 1, ArrowRight: bpm + 1, ArrowDown: bpm - 1, ArrowLeft: bpm - 1,
			PageUp: bpm + 10, PageDown: bpm - 10, Home: 30, End: 240
		};
		if (!Object.hasOwn(values, event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		setTempo(values[event.key]);
	}
</script>

<div class="dial" role="slider" tabindex="0" aria-label="Tempo"
	aria-valuemin={30} aria-valuemax={240} aria-valuenow={bpm} aria-valuetext={`${bpm} BPM`}
	style:--rotation={`${(bpm - 30) * 3}deg`}
	onpointerdown={start} onpointermove={move} onpointerup={end}
	onpointercancel={end} onlostpointercapture={end} onkeydown={key}>
	<span aria-hidden="true"></span>
</div>

<style>
	.dial {
		position: absolute;
		inset: 0;
		border-radius: 50%;
		border: 1px solid var(--sonora-border-strong);
		box-shadow: inset 0 0 0 9px var(--sonora-bg-hover);
		touch-action: none;
		cursor: grab;
	}
	.dial:active { cursor: grabbing; }
	.dial span {
		position: absolute;
		inset: 3px;
		border-radius: inherit;
		transform: rotate(var(--rotation));
		pointer-events: none;
	}
	.dial span::before {
		content: '';
		position: absolute;
		inset: 0 auto auto calc(50% - 2px);
		width: 4px;
		height: 12px;
		border-radius: 2px;
		background: var(--sonora-accent);
	}
</style>

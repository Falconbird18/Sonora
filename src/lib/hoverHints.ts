import { derived, readable } from 'svelte/store';

import { settings } from './settingsStore';

const mouseHover = readable(false, (set) => {
	if (typeof window === 'undefined') return;
	let lastContact = -Infinity;
	const contact = (event: PointerEvent) => {
		if (event.pointerType !== 'mouse') {
			lastContact = performance.now();
			set(false);
		}
	};
	const move = (event: PointerEvent) => {
		if (event.pointerType === 'mouse' && performance.now() - lastContact > 800) set(true);
		else contact(event);
	};
	const dismiss = () => set(false);
	window.addEventListener('pointerdown', contact, true);
	window.addEventListener('pointermove', move, true);
	window.addEventListener('blur', dismiss);
	return () => {
		window.removeEventListener('pointerdown', contact, true);
		window.removeEventListener('pointermove', move, true);
		window.removeEventListener('blur', dismiss);
	};
});

export const hoverHints = derived([mouseHover, settings], ([mouse, preferences]) =>
	mouse && preferences.hoverHints !== false
);

import { writable, derived, get } from 'svelte/store';

export type ThemePreference = 'system' | 'dark' | 'light';
export type Accent = 'oxblood' | 'forest' | 'ocean' | 'plum' | 'ochre';
export type ComposerDisplay = 'full' | 'surname-first' | 'surname' | 'initials';
export type FileOrganization = 'composer' | 'composer-work' | 'flat';
export type ViewerFit = 'page' | 'width';

export type AppSettings = {
	theme: ThemePreference;
	accent: Accent;
	density: 'comfortable' | 'compact' | 'spacious';
	composerDisplay: ComposerDisplay;
	fileOrganization: FileOrganization;
	paperTexture: boolean;
	reduceMotion: boolean;
	hoverHints?: boolean;
	compactLibrary: boolean;
	/** When true, changing a score's composer moves its PDF into {library}/{composerId}/. */
	organizeByComposer: boolean;
	/** Viewer */
	autoLayout: boolean;
	dualPages: boolean;
	keepAwake: boolean;
	defaultFit: ViewerFit;
	viewerMode: 'practice' | 'reading';
	annotationsVisible: boolean;
	pageShadows: boolean;
	textSize: number;
	handwritingPauseMs: number;
	handwritingMode: 'auto' | 'music' | 'text';
};

const STORAGE_KEY = 'sonora-app-settings';

const defaults: AppSettings = {
	theme: 'system',
	accent: 'oxblood',
	density: 'comfortable',
	composerDisplay: 'full',
	fileOrganization: 'composer-work',
	paperTexture: true,
	reduceMotion: false,
	hoverHints: true,
	compactLibrary: false,
	organizeByComposer: true,
	autoLayout: true,
	dualPages: false,
	keepAwake: true,
	defaultFit: 'page',
	viewerMode: 'practice',
	annotationsVisible: true,
	pageShadows: true,
	handwritingPauseMs: 2000,
	handwritingMode: 'auto',
	textSize: 18
};

function load(): AppSettings {
	if (typeof localStorage === 'undefined') return { ...defaults };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		const parsed = (raw ? JSON.parse(raw) : {}) as Partial<AppSettings>;
		return {
			handwritingPauseMs: Math.max(
				1000,
				Math.min(
					5000,
					Number(
						parsed.handwritingPauseMs ??
							localStorage.getItem('sonora-handwriting-pause-ms')
					) || 2000
				)
			),
			handwritingMode:
				parsed.handwritingMode === 'music' || parsed.handwritingMode === 'text'
					? parsed.handwritingMode
					: 'auto',
			accent: ['oxblood', 'forest', 'ocean', 'plum', 'ochre'].includes(
				parsed.accent ?? ''
			)
				? parsed.accent!
				: defaults.accent,
			density: ['comfortable', 'compact', 'spacious'].includes(
				parsed.density ?? ''
			)
				? parsed.density!
				: parsed.compactLibrary
					? 'compact'
					: defaults.density,
			composerDisplay: [
				'full',
				'surname-first',
				'surname',
				'initials'
			].includes(parsed.composerDisplay ?? '')
				? parsed.composerDisplay!
				: defaults.composerDisplay,
			fileOrganization: ['composer', 'composer-work', 'flat'].includes(
				parsed.fileOrganization ?? ''
			)
				? parsed.fileOrganization!
				: defaults.fileOrganization,
			paperTexture: parsed.paperTexture !== false,
			theme: ['system', 'dark', 'light'].includes(parsed.theme as string)
				? (parsed.theme as ThemePreference)
				: defaults.theme,
			reduceMotion: !!parsed.reduceMotion,
			hoverHints: parsed.hoverHints !== false,
			compactLibrary: !!parsed.compactLibrary,
			organizeByComposer:
				typeof parsed.organizeByComposer === 'boolean'
					? parsed.organizeByComposer
					: defaults.organizeByComposer,
			autoLayout: parsed.autoLayout !== false,
			dualPages: !!parsed.dualPages,
			keepAwake: parsed.keepAwake !== false,
			defaultFit: parsed.defaultFit === 'width' ? 'width' : 'page',
			viewerMode: parsed.viewerMode === 'reading' ? 'reading' : 'practice',
			annotationsVisible: parsed.annotationsVisible !== false,
			pageShadows: parsed.pageShadows !== false,
			textSize:
				typeof parsed.textSize === 'number'
					? Math.max(10, Math.min(36, parsed.textSize))
					: defaults.textSize
		};
	} catch {
		return { ...defaults };
	}
}

function systemIsDark(): boolean {
	if (typeof window === 'undefined' || !window.matchMedia) return true;
	return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveTheme(pref: ThemePreference): 'dark' | 'light' {
	if (pref === 'system') return systemIsDark() ? 'dark' : 'light';
	return pref;
}

function applyDom(settings: AppSettings) {
	if (typeof document === 'undefined') return;
	const resolved = resolveTheme(settings.theme);
	document.documentElement.dataset.accent = settings.accent;
	document.documentElement.dataset.density = settings.density;
	document.documentElement.dataset.texture = String(settings.paperTexture);
	document.documentElement.dataset.theme = resolved;
	document.documentElement.style.colorScheme = resolved;
	const meta = document.querySelector('meta[name="theme-color"]');
	if (meta) {
		meta.setAttribute('content', resolved === 'light' ? '#f5f0e6' : '#191714');
	}
	document.documentElement.classList.toggle(
		'reduce-motion',
		settings.reduceMotion
	);
}

function createSettingsStore() {
	const initial = load();
	const { subscribe, set, update } = writable<AppSettings>(initial);

	if (typeof window !== 'undefined') {
		applyDom(initial);
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onChange = () => {
			const current = get({ subscribe });
			if (current.theme === 'system') applyDom(current);
		};
		mq.addEventListener?.('change', onChange);
	}

	subscribe((value) => {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
		}
		applyDom(value);
	});

	return {
		subscribe,
		set,
		update,
		setTheme(theme: ThemePreference) {
			update((s) => ({ ...s, theme }));
		},
		setReduceMotion(reduceMotion: boolean) {
			update((s) => ({ ...s, reduceMotion }));
		},
		setCompactLibrary(compactLibrary: boolean) {
			update((s) => ({
				...s,
				compactLibrary,
				density: compactLibrary ? 'compact' : 'comfortable'
			}));
		},
		setOrganizeByComposer(organizeByComposer: boolean) {
			update((s) => ({ ...s, organizeByComposer }));
		},
		setAutoLayout(autoLayout: boolean) {
			update((s) => ({ ...s, autoLayout }));
		},
		setDualPages(dualPages: boolean) {
			update((s) => ({ ...s, dualPages }));
		},
		setKeepAwake(keepAwake: boolean) {
			update((s) => ({ ...s, keepAwake }));
		},
		setDefaultFit(defaultFit: ViewerFit) {
			update((s) => ({ ...s, defaultFit }));
		},
		setAnnotationsVisible(annotationsVisible: boolean) {
			update((s) => ({ ...s, annotationsVisible }));
		},
		setTextSize(textSize: number) {
			update((s) => ({
				...s,
				textSize: Math.max(10, Math.min(36, textSize))
			}));
		},
		patch(partial: Partial<AppSettings>) {
			update((s) => ({ ...s, ...partial }));
		},
		reset() {
			set({ ...defaults });
		}
	};
}

export const settings = createSettingsStore();

export const resolvedTheme = derived(settings, ($s) => resolveTheme($s.theme));

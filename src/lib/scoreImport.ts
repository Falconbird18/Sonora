import { foldSearchText } from './searchText';
import { invoke } from '@tauri-apps/api/core';
import { COMPOSERS, findComposer } from './composerDatabase';
import { openPdf, closePdf } from './pdfUtils';
import {
	searchImslp,
	getWorkScores,
	parseWorkTitle,
	imslpAvailable
} from './imslp';
import type { ScoreItem } from './types';
import { formatComposer } from './composerDisplay';
const composerTerms = (c: (typeof COMPOSERS)[number]) => [
	c.name,
	formatComposer(c.name, 'surname-first'),
	...c.aliases
];

const normalizeImportText = foldSearchText;

let indexedComposers: typeof COMPOSERS | undefined;
let importTerms: Array<{
	composer: (typeof COMPOSERS)[number];
	terms: string[];
}> = [];
function getImportTerms() {
	if (indexedComposers !== COMPOSERS) {
		indexedComposers = COMPOSERS;
		importTerms = COMPOSERS.map((composer) => ({
			composer,
			terms: composerTerms(composer).map(normalizeImportText)
		}));
	}
	return importTerms;
}

export function suggestFilename(filename: string, text = '') {
	let title = filename
		.replace(/\.pdf$/i, '')
		.replace(/(?:IMSLP|PMLP)\s*\d+(?:[-_ ]+\d+)?/gi, '')
		.replace(/[-_–—]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const normalizedTitle = ` ${normalizeImportText(title)} `;
	const resolve = (source: string, contextual: boolean) => {
		const candidates = getImportTerms().flatMap(({ composer, terms }) => {
			const strength = Math.max(0, ...terms.map((term) => {
				if (term.length < 3 || !source.includes(` ${term} `)) return 0;
				if (term === normalizeImportText(composer.name) || (term.includes(' ') && terms.indexOf(term) === 1)) return 3;
				const given = normalizeImportText(composer.name).split(' ')[0];
				return contextual || term === given ? 0 : 1;
			}));
			return strength ? [{ composer, strength }] : [];
		}).sort((a, b) => b.strength - a.strength);
		return candidates[0]?.strength !== candidates[1]?.strength ? candidates[0]?.composer : undefined;
	};
	const composer = resolve(normalizedTitle, false);
	if (composer) {
		for (const alias of composerTerms(composer).sort(
			(a, b) => b.length - a.length
		)) {
			const pattern = alias
				.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
				.replace(/[\s,_-]+/g, '[\\s,_-]+');
			title = title.replace(
				new RegExp(`(^|[^\\p{L}])${pattern}(?=$|[^\\p{L}])`, 'giu'),
				' '
			);
		}
		title = title
			.replace(/\s+/g, ' ')
			.replace(/^[\s,;:()\[\]-]+|[\s,;:()\[\]-]+$/g, '')
			.trim();
	}
	const normalizedText = !composer
		? ` ${normalizeImportText(text.slice(0, 6000))} `
		: '';
	const recognized = composer || resolve(normalizedText, true);
	return {
		title:
			title ||
			text
				.split(/[\r\n]+/)
				.map((t) => t.trim())
				.find(
					(t) =>
						t.length > 4 &&
						t.length < 140 &&
						!/imslp|copyright|all rights|www\.|https?:/i.test(t) &&
						(!recognized ||
							!composerTerms(recognized).some(
								(a) => normalizeImportText(a) === normalizeImportText(t)
							))
				) ||
			'Untitled score',
		composer: recognized?.name || 'Unknown Composer',
		composerId: recognized?.id,
		composerPeriod: recognized?.period,
		composerCountry: recognized?.country,
		composerBirthPlace: recognized?.birthPlace,
		composerBirthYear: recognized?.birthYear,
		composerDeathYear: recognized?.deathYear,
		catalogue: title.match(
			/\b(?:Op\.?|BWV|K\.?|KV|D\.?|Hob\.)\s*\d+(?:\s*(?:No\.?|n[°º])\s*\d+)?/i
		)?.[0],
		key: title.match(
			/\b[A-G](?:[ #♯♭]| flat| sharp)?\s+(?:major|minor)\b/i
		)?.[0],
		tags: recognized?.period ? recognized.period.split(/\s*\/\s*/) : []
	};
}
export type ImportCandidate = {
	file: File;
	score: ScoreItem;
	selected: boolean;
	status: string;
	error?: string;
	duplicate?: boolean;
	matches?: import('./imslp').ImslpSearchHit[];
};
export async function analyzeImport(
	file: File,
	online: boolean,
	ocr = false
): Promise<ImportCandidate> {
	let text = '',
		ocrStatus = '',
		totalPages = 1,
		thumbnailUrl: string | undefined,
		opened: Awaited<ReturnType<typeof openPdf>> | undefined;
	try {
		opened = await openPdf(file, { background: true });
		totalPages = opened.document.numPages;
		for (let p = 1; p <= Math.min(2, totalPages); p++) {
			const page = await opened.document.getPage(p);
			text +=
				(await page.getTextContent()).items.map((i) => i.str).join('\n') + '\n';
			page.cleanup();
		}
		try {
			const first = await opened.document.getPage(1),
				viewport = first.getViewport({ scale: 1 }),
				preview = await opened.document.renderPage(0, {
					scale: Math.min(0.35, 160 / viewport.width)
				});
			thumbnailUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => resolve(String(reader.result));
				reader.onerror = () => reject(reader.error);
				reader.readAsDataURL(preview.blob);
			});
		} catch {
			/* A missing preview must not block importing a readable score. */
		}
		if (!text.trim() && ocr && imslpAvailable()) {
			try {
				const page = await opened.document.getPage(1),
					viewport = page.getViewport({ scale: 1 }),
					scale = Math.min(2, 1800 / Math.max(viewport.width, viewport.height));
				const image = await opened.document.renderPage(0, { scale });
				text = await invoke<string>('ocr_score_page', {
					image: Array.from(new Uint8Array(await image.blob.arrayBuffer()))
				});
				ocrStatus = text.trim() ? ' · local OCR' : ' · OCR found no text';
			} catch (e) {
				ocrStatus = ` · ${String(e)}`;
			}
		}
	} catch (error) {
		return {
			file,
			score: {
				id: crypto.randomUUID(),
				...suggestFilename(file.name),
				totalPages,
				addedAt: Date.now()
			},
			selected: false,
			status: 'Unreadable PDF',
			error: String(error)
		};
	} finally {
		await closePdf(opened);
	}
	const suggestion = suggestFilename(file.name, text);
	const score: ScoreItem = {
		id: crypto.randomUUID(),
		...suggestion,
		pdfBlob: file,
		thumbnailUrl,
		thumbnailVersion: thumbnailUrl ? 2 : undefined,
		totalPages,
		addedAt: Date.now(),
		fileSize: file.size
	};
	const status =
		(text.trim()
			? ocrStatus
				? 'Filename + local OCR'
				: 'Filename + local PDF text'
			: 'Filename only · scanned PDF') + (text.trim() ? '' : ocrStatus);
	const candidate: ImportCandidate = { file, score, selected: true, status };
	if (online && imslpAvailable()) await enrichImportCandidate(candidate);
	return candidate;
}

export async function enrichImportCandidate(candidate: ImportCandidate) {
	const local = candidate.score;
	try {
		const composer = local.composer === 'Unknown Composer' ? '' : local.composer;
		const matches = await searchImslp(`${local.title} ${composer}`, 6);
		candidate.matches = matches;
		const exact = matches.filter((hit) => {
			const parsed = parseWorkTitle(hit.title);
			return foldSearchText(parsed.title) === foldSearchText(local.title) &&
				(!composer || foldSearchText(parsed.composer) === foldSearchText(composer) ||
					(!!local.composerId && findComposer(parsed.composer)?.id === local.composerId));
		});
		if (exact.length === 1) await applyImslpMatch(candidate, exact[0].title);
		else candidate.status += ' · no exact IMSLP match';
	} catch {
		candidate.status += ' · IMSLP unavailable';
	}
}

export async function fileFingerprint(file: File) {
	return Array.from(
		new Uint8Array(
			await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
		)
	)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function applyImslpMatch(
	candidate: ImportCandidate,
	pageTitle: string
) {
	const parsed = parseWorkTitle(pageTitle),
		details = await getWorkScores(pageTitle),
		composer = findComposer(parsed.composer);
	candidate.score = {
		...candidate.score,
		title: details.metadata.title || parsed.title,
		workTitle: parsed.title,
		workId: `imslp:${pageTitle}`,
		composer: composer?.name || parsed.composer,
		composerId: composer?.id,
		composerPeriod: composer?.period,
		composerCountry: composer?.country,
		composerBirthPlace: composer?.birthPlace,
		composerBirthYear: composer?.birthYear,
		composerDeathYear: composer?.deathYear,
		catalogue: details.metadata.catalogue,
		key: details.metadata.key,
		instruments: details.metadata.instruments,
		compositionDate: details.metadata.compositionDate,
		movements: details.metadata.movements,
		imslpPage: pageTitle,
		tags: [
			...new Set([
				...(candidate.score.tags || []),
				...[details.metadata.period].filter((t): t is string => !!t)
			])
		]
	};
	candidate.status = 'IMSLP metadata applied · review before importing';
}

import { foldSearchText } from './searchText';
import { findComposer, getComposer } from './composerDatabase';
import type { ScoreItem } from './types';
export type LibraryQuery = {
	search: string;
	composer: string | null;
	filter: string;
	sort: string;
};

export function libraryComposerName(score: ScoreItem): string {
	return (score.composerId ? getComposer(score.composerId) : findComposer(score.composer))?.name ??
		(score.composer || 'Unknown Composer');
}

/** Reuse normalized fields and sort order across keystrokes; rebuild when scores change. */
export function createLibraryQuery(scores: ScoreItem[]) {
	const fields = new Map<ScoreItem, string>();
	const orders = new Map<string, ScoreItem[]>();
	const composerNames = new Map<ScoreItem, string>();
	return ({ search, composer, filter, sort }: LibraryQuery): ScoreItem[] => {
		let ordered = orders.get(sort);
		if (!ordered) {
			ordered = [...scores].sort((a, b) =>
				sort === 'title'
					? a.title.localeCompare(b.title)
					: sort === 'composer'
						? a.composer.localeCompare(b.composer) ||
							a.title.localeCompare(b.title)
						: (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt)
			);
			orders.set(sort, ordered);
		}
		const query = foldSearchText(search).split(' ').filter(Boolean).map((token) => ({
			token, number: /^\d+$/.test(token) ? new RegExp(`(?:^|[^0-9])${token}(?![0-9])`) : undefined
		}));
		return ordered.filter((score) => {
			if (composer) {
				let name = composerNames.get(score);
				if (!name) composerNames.set(score, (name = libraryComposerName(score)));
				if (name !== composer) return false;
			}
			if (
				filter !== 'all' &&
				!(filter === 'favorites' ? score.favorite : score.lastOpenedAt)
			)
				return false;
			if (!query.length) return true;
			let terms = fields.get(score);
			if (terms === undefined) {
				terms = foldSearchText([
					score.title,
					score.composer,
					score.workTitle,
					score.edition,
					score.catalogue,
					score.key,
					score.instruments,
					score.publisher,
					score.editor,
					score.arranger,
					...((score.composerId ? getComposer(score.composerId) : findComposer(score.composer))?.aliases ?? []),
					...(score.tags ?? [])
				]
					.filter((value): value is string => typeof value === 'string')
					.join(' '));
				fields.set(score, terms);
			}
			for (const { token, number } of query)
				if (number ? !number.test(terms) : !terms.includes(token)) return false;
			return true;
		});
	};
}

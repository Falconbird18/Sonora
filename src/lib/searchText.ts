const equivalents: Record<string, string> = {
	ł: 'l', ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd'
};

export function foldSearchText(value: string): string {
	let lower = value.toLowerCase();
	if (/[^\x00-\x7f]/.test(lower)) {
		lower = lower.normalize('NFD')
			.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
			.replace(/[łøæœßđ]/g, (letter) => equivalents[letter])
			.replace(/♯/g, ' sharp ')
			.replace(/♭/g, ' flat ');
	}
	lower = lower.replace(/([a-g])#/g, '$1 sharp ');
	const separators = /[^\x00-\x7f]/.test(lower) ? /[^\p{L}\p{M}\p{N}]+/gu : /[^a-z0-9]+/g;
	return lower.replace(separators, ' ')
		.replace(/\b(op|bwv|kv|hob|no|k|d)\s*(\d+)/g, '$1 $2')
		.trim();
}

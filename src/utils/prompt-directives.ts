const WORD_CHARACTER = "[\\p{L}\\p{M}\\p{N}\\p{Pc}\\p{Join_Control}]";
const WORD_START = new RegExp(`^${WORD_CHARACTER}`, "u");
const WORD_END = new RegExp(`${WORD_CHARACTER}$`, "u");

export function matchesPromptDirective(
	text: string,
	prefixes: readonly string[],
	suffixes: readonly string[],
): boolean {
	const prompt = text.trim();

	const hasPrefix = prefixes.some(
		(prefix) =>
			prompt.startsWith(prefix) &&
			!WORD_START.test(prompt.slice(prefix.length)),
	);

	if (hasPrefix) {
		return true;
	}

	const hasSuffix = suffixes.some(
		(suffix) =>
			prompt.endsWith(suffix) &&
			!WORD_END.test(prompt.slice(0, prompt.length - suffix.length)),
	);

	return hasSuffix;
}

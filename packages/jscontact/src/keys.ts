// What a text, a phone number and an email address are compared by, when entries are paired and
// when cards are matched, and how what has one key is paired. A key of "" is no key: a blank
// value pairs with nothing.

/** A text in NFC, lowercased, its white space collapsed: how a name is compared. */
export function textKey(text: string | undefined): string {
	return (text ?? "").normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

/** What a number dials, without `tel:` or separators; letters stay, one without a digit is none. */
export function phoneKey(number: string): string {
	const dialed = number
		.replace(/^\s*tel:/i, "")
		.toLowerCase()
		.replace(/[^\p{Nd}a-z*#]/gu, "");
	return /\p{Nd}/u.test(dialed) ? dialed : "";
}

export function emailKey(address: string): string {
	return address.trim().toLowerCase();
}

const CHUNK = 8192;

/**
 * A function that gives each distinct text a short token. For the keys of a `Map`: V8 hashes
 * a string past 16 383 characters by its length alone, so long keys of one length all collide.
 */
export function tokenizer(): (text: string) => string {
	const tokens = new Map<string, string>();
	return (text) => {
		let token = "";
		for (let at = 0; at === 0 || at < text.length; at += CHUNK) {
			// A token is digits: the `:` ends it, whatever the chunk holds.
			// `join` copies the chunk: a template keeps the slice, and with it the whole text.
			const key = [token, text.slice(at, at + CHUNK)].join(":");
			token = tokens.get(key) ?? String(tokens.size + 1);
			tokens.set(key, token);
		}
		return token;
	};
}

/** The items of two lists paired, and those of each list that are not, all in their order. */
export interface Pairing<T> {
	pairs: [a: T, b: T][];
	onlyA: readonly T[];
	onlyB: readonly T[];
}

/**
 * The items of the same key, first with first; one whose key is undefined pairs with none.
 * No key is asked when a list is empty.
 */
export function pairFirst<T>(
	a: readonly T[],
	b: readonly T[],
	keyOf: (item: T) => string | undefined,
): Pairing<T> {
	if (a.length === 0 || b.length === 0) return { pairs: [], onlyA: a, onlyB: b };
	// A key may be long: no `Map` is keyed by it.
	const tokenOf = tokenizer();
	const token = (item: T): string | undefined => {
		const key = keyOf(item);
		return key === undefined ? undefined : tokenOf(key);
	};
	const slots = b.map((item) => ({ item, key: token(item), isPaired: false }));
	// Last first: `pop` then gives the items of one key in their order, at no cost.
	const waiting = Map.groupBy(slots.toReversed(), ({ key }) => key);
	const pairs: [T, T][] = [];
	const onlyA: T[] = [];
	for (const item of a) {
		const key = token(item);
		const match = key === undefined ? undefined : waiting.get(key)?.pop();
		if (match === undefined) {
			onlyA.push(item);
		} else {
			match.isPaired = true;
			pairs.push([item, match.item]);
		}
	}
	const onlyB = slots.filter(({ isPaired }) => !isPaired).map(({ item }) => item);
	return { pairs, onlyA, onlyB };
}

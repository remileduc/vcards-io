// What a text, a phone number and an email address are compared by, when entries are paired and
// when cards are matched. A key of "" is no key: a blank value pairs with nothing.

/** A text in NFC, lowercased, its white space collapsed: how a name is compared. */
export function textKey(text: string | undefined): string {
	return (text ?? "").normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

/** What a number dials, without `tel:` or separators; letters stay, a SIP address is no number. */
export function phoneKey(number: string): string {
	const dialed = number.replace(/^\s*tel:/i, "").replace(/[^0-9a-z*#]/gi, "");
	return /[0-9]/.test(dialed) ? dialed.toLowerCase() : "";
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
			const key = `${token}:${text.slice(at, at + CHUNK)}`;
			token = tokens.get(key) ?? String(tokens.size + 1);
			tokens.set(key, token);
		}
		return token;
	};
}

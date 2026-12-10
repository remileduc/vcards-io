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

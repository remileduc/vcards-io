import type { Card } from "@vcards-io/jscontact";
import { IssueCollector, type ParseOptions, parseVCards, upgradeTo40 } from "@vcards-io/vcard";
import type { ConvertCode, ConvertIssue } from "./issues.js";
import { vcardToJSContact } from "./to-jscontact.js";

export interface ImportResult {
	/** One Card per vCard of the input, in its order. */
	cards: Card[];
	/** The reader's issues, then those of each card in turn; `card` is the index in `cards`. */
	issues: ConvertIssue[];
}

/**
 * Reads vCards of any version into JSContact Cards: the reader, then normaliser and converter
 * on each card. Never throws on input; RangeError for options that make no sense.
 */
export function importVCards(
	input: string | Uint8Array | ArrayBuffer,
	options?: ParseOptions,
): ImportResult {
	const parsed = parseVCards(input, options);
	// One cap for the whole file, as the reader has: each stage only caps the card it is given.
	const issues = new IssueCollector<ConvertCode>();
	for (const found of parsed.issues) issues.push(found);
	const cards = parsed.cards.map((source, index) => {
		const upgraded = upgradeTo40(source);
		const converted = vcardToJSContact(upgraded.card);
		for (const found of upgraded.issues) issues.push({ ...found, card: index });
		for (const found of converted.issues) issues.push({ ...found, card: index });
		return converted.card;
	});
	return { cards, issues: issues.issues };
}

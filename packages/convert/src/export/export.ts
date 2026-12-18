import type { Card } from "@vcards-io/jscontact";
import { IssueCollector, serializeVCards, type VCard } from "@vcards-io/vcard";
import type { ConvertCode, ConvertIssue } from "../issues.js";
import { type ExportOptions, emitCard, profileOf } from "./to-vcard.js";

export interface ExportResult {
	/**
	 * The file, in the version of the profile: one vCard per Card, in their order, but for a
	 * Card the profile leaves out whole, which a `warning` at the path `""` says.
	 */
	text: string;
	/** Those of each Card in turn, then the writer's; `card` is the index in `cards`. */
	issues: ConvertIssue[];
}

/**
 * Writes valid Cards as vCards a profile's reader takes: the converter on each Card, then the
 * writer. Never throws on a value; RangeError for options that make no sense.
 */
export function exportVCards(cards: readonly Card[], options: ExportOptions): ExportResult {
	const profile = profileOf(options);
	// One cap for the whole file, as on import: each stage only caps what it is given.
	const issues = new IssueCollector<ConvertCode>();
	const vcards: VCard[] = [];
	/** The Card each vCard was made of, and the pointer of each of its properties. */
	const sources: { index: number; paths: string[] }[] = [];
	for (const [index, card] of cards.entries()) {
		const { emitted, issues: found } = emitCard(card, profile, options);
		for (const said of found) issues.push({ ...said, card: index });
		if (emitted === undefined) continue;
		vcards.push({ version: "4.0", properties: emitted.properties });
		sources.push({ index, paths: emitted.paths });
	}
	const written = serializeVCards(vcards, { version: profile.version });
	for (const { propertyIndex, ...found } of written.issues) {
		// The indexes are into a model the caller never sees: the Card and the pointer say the same.
		const filed: ConvertIssue = found;
		const source = sources[found.card ?? -1];
		const path = propertyIndex === undefined ? undefined : source?.paths[propertyIndex];
		if (source !== undefined) filed.card = source.index;
		if (path !== undefined) filed.path = path;
		issues.push(filed);
	}
	return { text: written.text, issues: issues.issues };
}

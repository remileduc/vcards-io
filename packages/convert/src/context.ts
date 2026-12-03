import type { Card, Id } from "@vcards-io/jscontact";
import {
	type GroupIndex,
	groupIndex,
	IssueCollector,
	type IssueSeverity,
	propertyId,
	type VCard,
	type VProperty,
} from "@vcards-io/vcard";
import type { ConvertIssueCode } from "./issue-codes.js";
import type { ConvertCode, ConvertIssue } from "./issues.js";

/** The Id maps of a Card, each with the prefix of the Ids generated for it: `tel1`, `tel2`. */
export const ID_PREFIXES = {
	addresses: "adr",
	anniversaries: "date",
	calendars: "cal",
	cryptoKeys: "key",
	directories: "dir",
	emails: "email",
	links: "link",
	media: "media",
	nicknames: "nick",
	notes: "note",
	onlineServices: "os",
	organizations: "org",
	personalInfo: "info",
	phones: "tel",
	preferredLanguages: "lang",
	pronouns: "pron",
	schedulingAddresses: "sched",
	titles: "title",
} as const;
export type IdCollection = keyof typeof ID_PREFIXES;

/** Longest key taken from the input: escaped, it still fits the path cap of `validateCard`. */
export const MAX_KEY_LENGTH = 255;

/** Whether a key taken from the input cannot be one: assigning `__proto__` sets no own key. */
export function isUnsafeKey(key: string): boolean {
	return key === "__proto__" || key.length > MAX_KEY_LENGTH;
}

/** What the handlers of one card share: the Card being built, its Ids, its groups, its issues. */
export class ConvertContext {
	readonly card: Card = { "@type": "Card", version: "2.0" };
	/** The groups of the source card, indexed once: a handler never scans the card for one. */
	readonly groups: GroupIndex;
	// Same cap as the parser: a card of a million odd lines must not cost a million messages.
	private readonly collector = new IssueCollector<ConvertCode>();
	private readonly counters = new Map<IdCollection, number>();

	constructor(source: VCard) {
		this.groups = groupIndex(source);
	}

	get issues(): ConvertIssue[] {
		return this.collector.issues;
	}

	/** The next Id of a collection. The counter only moves forward: no scan, no Id used twice. */
	nextId(collection: IdCollection): Id {
		const n = (this.counters.get(collection) ?? 0) + 1;
		this.counters.set(collection, n);
		return `${ID_PREFIXES[collection]}${n}`;
	}

	info(code: ConvertIssueCode, message: string, source: VProperty): void {
		this.collector.push(issue("info", code, message, source));
	}

	warn(code: ConvertIssueCode, message: string, source: VProperty): void {
		this.collector.push(issue("warning", code, message, source));
	}

	/** An issue about the Card and no line: `path` is a JSON Pointer into it. */
	report(severity: IssueSeverity, code: ConvertIssueCode, message: string, path: string): void {
		const filed = issue(severity, code, message);
		filed.path = path;
		this.collector.push(filed);
	}
}

/** `line` and `property` are those of the source property, as the normaliser names them. */
function issue(
	severity: IssueSeverity,
	code: ConvertIssueCode,
	message: string,
	source?: VProperty,
): ConvertIssue {
	const out: ConvertIssue = { severity, code, message };
	if (source?.line !== undefined) out.line = source.line;
	if (source !== undefined) out.property = propertyId(source);
	return out;
}

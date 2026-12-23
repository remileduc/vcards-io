import { type Card, type Change, diffCards, jsonEqual, jsonPointer } from "@vcards-io/jscontact";
import type { VCard } from "@vcards-io/vcard";
import { expect } from "vitest";
import {
	type ConvertIssue,
	type ExportOptions,
	type ExportProfile,
	type ExportResult,
	exportVCards,
	importVCards,
	jscontactToVCard,
} from "../../src/index.js";
import { CARD } from "./fixtures.js";

/** A Card of the members given. */
export function cardOf(members: Partial<Card> = {}): Card {
	return { ...CARD, ...members };
}

/** The vCard of a Card its profile writes; throws for one the profile leaves out whole. */
export function vcardOf(
	card: Card,
	options: ExportOptions,
): { card: VCard; issues: ConvertIssue[] } {
	const { card: vcard, issues } = jscontactToVCard(card, options);
	if (vcard === undefined) throw new Error("the profile left the Card out");
	return { card: vcard, issues };
}

/** The lines of a card but those of its name, FN and N, which every card has. */
export function besideName(lines: readonly string[]): string[] {
	return lines.filter((line) => !/^(?:FN|N)[;:]/.test(line));
}

/** The content lines of a file, unfolded, without the BEGIN, VERSION and END of its cards. */
export function contentLines(text: string): string[] {
	return text
		.replace(/\r\n[ \t]/g, "")
		.split("\r\n")
		.filter((line) => !/^(?:BEGIN:VCARD|VERSION:[34]\.0|END:VCARD|)$/.test(line));
}

/** What a Card of the members given is written as, and what is said of it. */
export function written(
	members: Partial<Card>,
	profile: ExportProfile = "rfc",
): { lines: string[]; issues: ConvertIssue[] } {
	const { text, issues } = exportVCards([cardOf(members)], { profile });
	return { lines: contentLines(text), issues };
}

/** An issue without its message: what a test of a rule holds, the wording being held once. */
export function said(issues: readonly ConvertIssue[]) {
	return issues.map(({ severity, code, path }) => ({ severity, code, path }));
}

/** The pointers an export says something of: the `ignore` of a round trip. */
export function pointers(issues: readonly ConvertIssue[], card: number): string[] {
	return issues.flatMap((issue) =>
		issue.card === card && issue.path !== undefined ? [issue.path] : [],
	);
}

type Members = Record<string, unknown>;

function isRecord(value: unknown): value is Members {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The pointers under `base` where one JSON value differs from another: the members of two
 * objects and the items of two lists of one length one by one, any other value whole. No
 * object is an empty one, as the diff has it.
 */
function differences(a: unknown, b: unknown, base: string): string[] {
	const [before, after] = [a ?? (isRecord(b) ? {} : a), b ?? (isRecord(a) ? {} : b)];
	if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
		return before.flatMap((item, index) => differences(item, after[index], `${base}/${index}`));
	}
	if (!isRecord(before) || !isRecord(after)) return jsonEqual(before, after) ? [] : [base];
	const members = new Set([...Object.keys(before), ...Object.keys(after)]);
	return [...members]
		.filter((member) => member !== "@type")
		.flatMap((member) =>
			differences(before[member], after[member], `${base}/${jsonPointer.escape(member)}`),
		);
}

/** What a phone profile says of a value the Card has not: the FN it derives reads back as one. */
const SAID_OF_NOTHING: Record<ExportProfile, readonly string[]> = {
	android: ["/name/full"],
	apple: ["/name/full"],
	rfc: [],
};

type IsSaid = (path: string) => boolean;

/** A map of entries: an object that holds objects alone, as an Id map does. */
const isMap = (value: unknown): value is Members =>
	isRecord(value) && Object.values(value).every(isRecord);

/**
 * Whether the entries of a map pair off with those read back so that every difference is said,
 * one said to go aside: `diffCards` pairs by what an entry says, and twins cross (two births).
 */
function pairOff(member: string, before: Members, after: Members, isSaid: IsSaid): boolean {
	const at = (id: string) => `/${jsonPointer.escape(member)}/${jsonPointer.escape(id)}`;
	const alone = (id: string, entry: unknown) =>
		({ ...CARD, [member]: { [id]: entry } }) as unknown as Card;
	const fits = (id: string, other: string) => {
		const told = diffCards(alone(id, before[id]), alone(id, after[other]), { ignore: [] });
		// Two the diff does not pair are one removed and one added: compared member by member.
		const paths = told.some(({ path }) => path === at(id))
			? differences(before[id], after[other], at(id))
			: told.map(({ path }) => path);
		return paths.every(isSaid);
	};
	const place = ([id, ...rest]: string[], free: readonly string[]): boolean => {
		if (id === undefined) return free.length === 0;
		const without = (other: string) => free.filter((each) => each !== other);
		return (
			free.some((other) => fits(id, other) && place(rest, without(other))) ||
			(isSaid(at(id)) && place(rest, free))
		);
	};
	return place(Object.keys(before), Object.keys(after));
}

/**
 * What the file of a phone says of a pronunciation and the Card does not: its script, read
 * off the letters, and its lines where the import reads none, which is said of the name.
 */
function isOfPronunciation({ op, path, after }: Change, isSaid: IsSaid): boolean {
	if (op !== "add") return false;
	const [name]: unknown[] = Array.isArray(after) ? after : [];
	const isLine = typeof name === "string" && name.startsWith("x-phonetic-");
	const isKept = path.startsWith("/vCardProps/") && isLine && isSaid("/name/components");
	return isKept || path === "/name/phoneticScript";
}

/**
 * Cards written through a profile and read again: no change but under the pointers the export
 * said something of, each of which names a value the Card has, so that it hides no other change.
 */
export function expectRoundTrip(cards: readonly Card[], profile: ExportProfile = "rfc"): void {
	const { text, issues } = exportVCards(cards, { profile });
	// A Card the profile leaves out whole has no vCard, which is said at the path "".
	const leftOut = new Set(issues.flatMap(({ card, path }) => (path === "" ? [card] : [])));
	const written = [...cards.entries()].filter(([index]) => !leftOut.has(index));
	const again = importVCards(text).cards;
	expect(again).toHaveLength(written.length);
	for (const [position, [index, card]] of written.entries()) {
		const ignore = pointers(issues, index);
		const isOfNothing = (path: string) =>
			jsonPointer.get(card, path) === undefined && !SAID_OF_NOTHING[profile].includes(path);
		expect(ignore.filter(isOfNothing), `card ${index}: pointers to nothing`).toEqual([]);
		const isSaid: IsSaid = (path) =>
			ignore.some((pointer) => path === pointer || path.startsWith(`${pointer}/`));
		const read: Members = { ...(again[position] ?? card) };
		const held: Members = { ...card };
		const isExcused = (change: Change) =>
			isSaid(change.path) || (profile !== "rfc" && isOfPronunciation(change, isSaid));
		const unsaid = diffCards(card, again[position] ?? card, { ignore: [] })
			.filter((change) => !isExcused(change))
			.filter(({ path }) => {
				// The member the change is in: where it is a map, its entries may pair otherwise.
				const [member = ""] = jsonPointer.parse(path) ?? [];
				const [before, after] = [held[member] ?? {}, read[member] ?? {}];
				return !(isMap(before) && isMap(after) && pairOff(member, before, after, isSaid));
			});
		expect(unsaid, `card ${index}`).toEqual([]);
	}
}

/** No message grows with its input: a value is quoted in one as an excerpt. */
const MAX_MESSAGE = 500;

/**
 * Cards exported twice: no throw, the Cards left as they were, the same file and the same
 * issues, each about a Card and a value it has, and a file the reader takes, a vCard a Card.
 */
export function expectSound(cards: readonly Card[], profile: ExportProfile): ExportResult {
	const before = structuredClone(cards);
	const result = exportVCards(cards, { profile });
	// As text: the order of the entries of a map is the order of its lines.
	expect(JSON.stringify(cards)).toBe(JSON.stringify(before));
	expect(exportVCards(before, { profile })).toEqual(result);
	const stray = result.issues.filter(({ card = -1, path, message }) => {
		const about = cards[card];
		if (about === undefined || path === undefined || message.length > MAX_MESSAGE) return true;
		const isOfNothing = path !== "" && jsonPointer.get(about, path) === undefined;
		return isOfNothing && !SAID_OF_NOTHING[profile].includes(path);
	});
	expect(stray).toEqual([]);
	const leftOut = new Set(result.issues.flatMap(({ card, path }) => (path === "" ? [card] : [])));
	const again = importVCards(result.text);
	expect(again.cards).toHaveLength(cards.length - leftOut.size);
	expect(again.issues.filter(({ severity }) => severity === "error")).toEqual([]);
	return result;
}

/** The members a Card holds one object under: what is said of a part is said of the object. */
const ONE_OBJECT: ReadonlySet<string> = new Set(["name", "speakToAs"]);

interface Part {
	/** The JSON Pointer of the part in its Card. */
	at: string;
	/** The Card without the part. */
	without: Card;
	isMember: boolean;
}

/** Whether an object says nothing: it holds no member, or members that say nothing. */
function holdsNothing(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	return Object.entries(value).every(([name, held]) => name === "@type" || holdsNothing(held));
}

/** A Card less each part of it in turn: an entry of a member that is a map or a list, or a member. */
function partsOf(card: Card): Part[] {
	const members: Members = { ...card };
	const less = (from: Members, key: string) =>
		Object.fromEntries(Object.entries(from).filter(([name]) => name !== key));
	return Object.entries(members).flatMap(([member, value]): Part[] => {
		// An empty map has no entry, and a Name of no text none to write: neither is a part.
		const isEmpty = ONE_OBJECT.has(member) ? holdsNothing(value) : jsonEqual(value, {});
		if (member === "@type" || member === "version" || isEmpty || jsonEqual(value, []))
			return [];
		const at = `/${jsonPointer.escape(member)}`;
		const holding = (held: unknown) => ({ ...members, [member]: held }) as unknown as Card;
		if (Array.isArray(value)) {
			return value.map((_, index) => ({
				at: `${at}/${index}`,
				without: holding(value.toSpliced(index, 1)),
				isMember: false,
			}));
		}
		if (isRecord(value) && !ONE_OBJECT.has(member)) {
			return Object.keys(value).map((key) => ({
				at: `${at}/${jsonPointer.escape(key)}`,
				without: holding(less(value, key)),
				isMember: false,
			}));
		}
		return [{ at, without: less(members, member) as unknown as Card, isMember: true }];
	});
}

/**
 * Nothing of a Card is left out in silence: without any one part of it the file or what is
 * said is another, unless the export said something of the part or of what holds it. Returns
 * the other parts.
 */
export function silentParts(card: Card, profile: ExportProfile): string[] {
	const whole = exportVCards([card], { profile });
	const paths = whole.issues.flatMap(({ path }) => path ?? []);
	return partsOf(card)
		.filter(({ at, without, isMember }) => {
			const isSaid = paths.some(
				(path) =>
					path === "" ||
					path === at ||
					at.startsWith(`${path}/`) ||
					(isMember && path.startsWith(`${at}/`)),
			);
			// An FN made of the organization is the one the name gave: the issue tells them apart.
			return !isSaid && jsonEqual(exportVCards([without], { profile }), whole);
		})
		.map(({ at }) => at);
}

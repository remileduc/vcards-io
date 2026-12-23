// What the two phone profiles write the same way (docs/plan.md, the table of the profiles):
// the organizations with their titles, the notes and the photos, and the parts of an entry
// both phones hold alike. The name is in `names.ts`.

import {
	type Address,
	type Anniversary,
	jsonPointer,
	type PartialDate,
	type Relation,
	type Timestamp,
	type Title,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import { excerpt, parseDataUri, parseTelUri, type VValue } from "@vcards-io/vcard";
import { ADDRESS, hasDetails, SHORT, withLegacy } from "./addresses.js";
import { dateValue, partialDate } from "./anniversaries.js";
import type { Emitter } from "./context.js";
import { entries, organizationValue, TYPE_OF_FEATURE, text, uri } from "./entries.js";
import { placeComponents, structured, sweepPhonetics } from "./phonetics.js";
import { Source } from "./source.js";
import { isUri, utcTimestamp } from "./values.js";

/**
 * The word of TYPE a feature of a phone is written as: `MAIN` for a main number, the word
 * Apple writes, which Android shows as a label where it has no such type.
 */
export function wordOfFeature(feature: string): string | undefined {
	return feature === "main-number" ? "main" : TYPE_OF_FEATURE.get(feature);
}

/**
 * The number a `tel:` URI names, which a phone is given in its place: said of the entry,
 * another number being another phone to the diff. Undefined for a number that is no such URI.
 */
export function numberOfUri(
	number: string,
	source: Source<{ number: string }>,
	phone: string,
): string | undefined {
	const parsed = isUri(number) ? parseTelUri(number) : null;
	if (parsed === null) return undefined;
	const message = `The number is written as ${excerpt(parsed.number)}: ${phone} reads no tel: URI, and no extension`;
	source.ctx.report("warning", "export-altered", message, source.path);
	return parsed.number;
}

/** The street of RFC 6350: it holds an address said in full. */
const STREET = 2;

/**
 * ADR in the seven components of 3.0, the details of RFC 9554 joined. A phone makes the address
 * in full itself: it is written, as the street, only for an Address of no component. Undefined,
 * and said, for an Address that says where by no text.
 */
export function phoneAddress(source: Source<Address>, phone: string): VValue | undefined {
	const { ctx, object } = source;
	const hasText =
		(object.full ?? "") !== "" || object.components?.some(({ value }) => value !== "");
	if (hasText !== true) {
		ctx.noPlace("An address of no component and no text in full", source.path);
		return undefined;
	}
	const isLong = hasDetails(object);
	const placed = placeComponents(source, isLong ? ADDRESS : SHORT);
	sweepPhonetics(source);
	const values = (isLong ? withLegacy(placed.values, object) : placed.values).slice(
		0,
		SHORT.count,
	);
	if (isLong) {
		// Other components are another address to the diff: said of the entry.
		const message =
			"The components RFC 9554 added are written as one street and one extended address, and read back so";
		ctx.report("warning", "export-altered", message, source.path);
	}
	if (values.some((items) => items.length > 0)) return structured(values);
	const full = source.text("full");
	if (full === undefined) {
		ctx.noPlace("An address whose components are of no kind an ADR has", source.path);
		return undefined;
	}
	const message = `The address in full is written as its street: ${phone} has no other place for it`;
	ctx.report("warning", "export-altered", message, source.path);
	return structured(values.map((items, index) => (index === STREET ? [full] : items)));
}

/**
 * The date a phone holds: a day. Of a point in time it is the day in UTC, the one the import
 * made it from, and the time has no place. `line` is the entry when its line can say a calendar.
 */
export function dayOf(source: Source<Anniversary>, line?: Source<Anniversary>): VValue | undefined {
	const held = new Source(source.take("date"), source.at("date"), source.ctx);
	if (held.object["@type"] !== "Timestamp") {
		const value = partialDate(held as Source<PartialDate>, line);
		held.end();
		return value;
	}
	const utc = (held as Source<Timestamp>).take("utc");
	const value = utcTimestamp(utc, "a date", held.at("utc"), source.ctx);
	if (value === undefined) return undefined;
	// Another date is another anniversary to the diff: said of the entry.
	const message = "A point in time is written as its day in UTC: a phone holds a date";
	source.ctx.report("warning", "export-altered", message, source.path);
	held.end();
	return dateValue({ year: value.year, month: value.month, day: value.day });
}

/**
 * The kinds of a relation as a phone holds them: a line per kind `typeOf` has a type for, and
 * one custom line, which the phone shows by a label, for the others. Returns the types, and
 * the kinds the custom line stands for; says what becomes of a kind that has no type.
 * `isCustomRead` when the import reads a custom line with the typed ones of its relation.
 */
export function relationKinds<Type>(
	source: Source<Relation>,
	typeOf: (kind: string) => Type | undefined,
	phone: string,
	isCustomRead = false,
): { types: Type[]; custom: string[] } {
	const kinds = Object.keys(source.take("relation") ?? {});
	const types = kinds.flatMap((kind) => typeOf(kind) ?? []);
	const untyped = kinds.filter((kind) => typeOf(kind) === undefined);
	const hasLabel = (source.object[VENDOR_LABEL] ?? "") !== "";
	const isCustom = isCustomRead || types.length === 0;
	for (const kind of untyped) {
		const path = `${source.at("relation")}/${jsonPointer.escape(kind)}`;
		if (!isCustom) {
			// A second line that has a label is kept apart by the import: one line a kind.
			source.ctx.noPlace(`The kind ${excerpt(kind)}`, path);
			continue;
		}
		const message = `${phone} has no relation of kind ${excerpt(kind)}: it is written as a custom one, and reads back as its label`;
		// Without a label of its own the entry gains one: said of the entry.
		source.ctx.report("warning", "export-altered", message, hasLabel ? path : source.path);
	}
	return { types, custom: isCustom ? untyped : [] };
}

const TITLE = "title";

/** Writes a title as a TITLE; false when it has no name, which is said. */
function writeTitle(source: Source<Title>): boolean {
	const name = source.required("name");
	if (name === undefined) return false;
	source.take("kind");
	source.take("organizationId");
	source.file("ORG", "TITLE", text(name));
	return true;
}

/**
 * ORG, each followed by the first TITLE that names it, and in no group: a phone gives a title
 * to the first organization that has none, and the import to the one organization of a card.
 */
export const phoneOrganizations: Emitter = {
	members: ["organizations", "titles"],
	emit(card, ctx) {
		// By the organization each names, `""` for none: an Id is short, a key like another.
		const titles = new Map<string, Source<Title>[]>();
		for (const [id, title] of Object.entries(card.titles ?? {})) {
			const source = new Source(title, `/titles/${jsonPointer.escape(id)}`, ctx);
			const kind = title.kind ?? TITLE;
			if (kind !== TITLE) {
				ctx.noPlace(`A title of kind ${excerpt(kind)}`, source.path);
				continue;
			}
			const held = titles.get(title.organizationId ?? "");
			if (held === undefined) titles.set(title.organizationId ?? "", [source]);
			else held.push(source);
		}
		const loose = titles.get("") ?? [];
		titles.delete("");
		const later: Source<Title>[] = [];
		const written: Source<Title>[] = [];
		let organizations = 0;
		// Those a title names go first: a phone gives a title to the first that has none.
		const all = Object.entries(card.organizations ?? {});
		const titled = all.filter(([id]) => titles.has(id));
		for (const [id, organization] of [...titled, ...all.filter(([id]) => !titles.has(id))]) {
			const path = `/organizations/${jsonPointer.escape(id)}`;
			const source = new Source(organization, path, ctx);
			const value = organizationValue(source, false);
			if (value === undefined) {
				source.refuse("it names no organization and no unit");
				continue;
			}
			if (value.kind === "structured" && value.components.length > 2) {
				const message = "A phone holds one department: it shows the units as one";
				ctx.report("warning", "export-altered", message, source.at("units"));
			}
			source.file("ORG", "ORG", value);
			organizations++;
			const [first, ...others] = titles.get(id) ?? [];
			titles.delete(id);
			if (first !== undefined && writeTitle(first)) written.push(first);
			later.push(...others);
		}
		const orphans = [...titles.values()].flat();
		for (const source of orphans) {
			const why = "it names no organization the file has";
			source.notWritten("organizationId", "The organization of the title", why);
		}
		const alone = [...loose, ...orphans].filter(writeTitle);
		written.push(...later.filter(writeTitle));
		// The import links one title to one organization, and no other: the order says the rest
		// to the phone alone.
		const isLinked = organizations === 1 && written.length + alone.length === 1;
		for (const source of isLinked ? alone : []) {
			const message = "TITLE reads back as held in the one organization of the Card";
			ctx.report("info", "export-altered", message, source.path);
		}
		for (const source of isLinked ? [] : written) {
			const message =
				"The organization of TITLE is not written: a phone tells it by the order of the lines, which reads back for one title of one organization only";
			ctx.report("info", "not-exported", message, source.at("organizationId"));
		}
	},
};

export const phoneNotes = entries("notes", (source) => {
	const note = source.required("note");
	if (note !== undefined) source.file("NOTE", "NOTE", text(note));
});

const PHOTO = "photo";

/**
 * PHOTO as inline base64, the writer decoding its `data:` URI: a phone fetches no picture, and
 * AOSP would show a logo as one more photo of the contact. With `only`, the line says its
 * format and, of what the photo kept, those parameters alone: iOS hides a card for a parameter
 * of a PHOTO it does not know (docs/interop.md).
 */
export function phoneMedia(only?: ReadonlySet<string>): Emitter {
	return entries("media", (source) => {
		const { kind, uri: address, mediaType } = source.object;
		if (kind !== PHOTO) {
			source.ctx.noPlace(`An entry of kind ${excerpt(kind)}`, source.path);
			return;
		}
		const parsed = parseDataUri(address);
		if (parsed === null) {
			source.ctx.noPlace(
				"A photo that is no data: URI, which a phone does not fetch,",
				source.path,
			);
			return;
		}
		source.take("kind");
		source.take("uri");
		// The type of the data is in the URI; said beside it, the same type says nothing more.
		if (parsed.mediaType === undefined) {
			source.params.set("MEDIATYPE", source.text("mediaType"));
		} else if (mediaType === parsed.mediaType) {
			source.take("mediaType");
			const message = "The media type is the one of the data: it reads back in the URI alone";
			source.ctx.report("info", "export-altered", message, source.at("mediaType"));
		}
		if (only === undefined) source.mostPreferred();
		else if (source.params.keepOnly(only)) {
			const what = "A parameter of a PHOTO that the phone does not write";
			source.ctx.noPlace(what, source.at("vCardParams"));
		}
		source.file("PHOTO", "PHOTO", uri(address));
	});
}

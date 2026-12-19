// The emitters of the `android` profile: what AOSP's importer reads (docs/interop.md), where
// that is not the form the other profiles write. The tables of the normaliser, read backwards.

import {
	type Address,
	ANNIVERSARY_OTHER,
	type Anniversary,
	isListed,
	type JSContactObject,
	jsonPointer,
	NICKNAME_KIND,
	NICKNAME_KINDS,
	type OnlineService,
	type PartialDate,
	type Phone,
	type Timestamp,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import {
	ANDROID_EVENT_TYPES,
	ANDROID_MIME,
	ANDROID_NICKNAME_KINDS,
	excerpt,
	formatDateAndOrTime,
	handleToUri,
	LEGACY_IM,
	parseTelUri,
	RELATION_MAPPINGS,
	URI_SCHEME,
	type VValue,
} from "@vcards-io/vcard";
import { ADDRESS, hasDetails, SHORT, TYPE_OF_ADDRESS_CONTEXT, withLegacy } from "./addresses.js";
import { dateValue, isPlaceholderYear, partialDate } from "./anniversaries.js";
import { type Emitter, type Place, property } from "./context.js";
import {
	entries,
	IMPP,
	TYPE_OF_CONTEXT,
	TYPE_OF_FEATURE,
	text,
	typeOfRelation,
	uri,
} from "./entries.js";
import { placeComponents, structured, sweepPhonetics } from "./phonetics.js";
import { Source } from "./source.js";
import { isKey, isUri, utcTimestamp } from "./values.js";

/** A Card AOSP would import as one more contact is left out whole; any other kind has no place. */
export const androidKind: Emitter = {
	members: ["kind"],
	emit(card, ctx) {
		if (card.kind === "group") {
			ctx.leaveOut("it is a group, which Android would import as a contact");
		} else if (card.kind !== undefined) {
			ctx.noPlace(`The kind ${excerpt(card.kind)}`, "/kind");
		}
	},
};

type Labelled = JSContactObject & { label?: string; [VENDOR_LABEL]?: string };

/** The properties AOSP reads a custom type of. */
type Typed = "TEL" | "EMAIL" | "ADR";

/** The words AOSP reads as no type and no label: a fax is one of the type beside it. */
const NOT_SHOWN: Readonly<Record<Typed, ReadonlySet<string>>> = {
	TEL: new Set(["pref", "fax"]),
	EMAIL: new Set(["pref"]),
	ADR: new Set(["pref", "parcel", "dom", "intl"]),
};

/** A word of TYPE as the 3.0 writer writes it: in capitals, but a custom one. */
const asWritten = (word: string) => (/^x-/i.test(word) ? word : word.toUpperCase());

/** The places of a `HashSet` of Java that holds up to twelve texts. */
const BUCKETS = 16;

/** Where such a set holds a text: by its `String.hashCode`, spread. */
function bucketOf(text: string): number {
	let hash = 0;
	for (let at = 0; at < text.length; at++) hash = (Math.imul(31, hash) + text.charCodeAt(at)) | 0;
	return (hash ^ (hash >>> 16)) & (BUCKETS - 1);
}

/**
 * The words of one TYPE in the order AOSP reads them: that of the `HashSet` it holds them
 * in, by the hash of each as written, and not that of the line (docs/interop.md). A line
 * of more than twelve words, which no phone writes, is held in more places: not followed.
 */
function readOrder(words: readonly string[]): string[] {
	const placed = words.map((word): [number, string] => [bucketOf(asWritten(word)), word]);
	// Words of one place stay in the order of the line: the sort is stable.
	return placed.sort(([a], [b]) => a - b).map(([, word]) => word);
}

/**
 * The label as `TYPE=X-<label>`. AOSP shows a type it knows for the property, else the first
 * word it reads that it does not know: when that is not the label, the label is not shown,
 * which is said.
 */
function customType(
	source: Source<Labelled>,
	member: "label" | typeof VENDOR_LABEL,
	name: Typed,
	known: ReadonlySet<string>,
): void {
	const label = source.typeLabel(member, name);
	if (label === undefined) return;
	const types = readOrder(source.params.types);
	const shown =
		types.find((word) => known.has(word.toLowerCase())) ??
		types.find((word) => !NOT_SHOWN[name].has(word.toLowerCase()));
	// A word the entry kept that says the label again is the label: the writer writes one.
	if (shown === undefined || shown.toLowerCase() === label.toLowerCase()) return;
	const message = `Android shows ${excerpt(shown)} and not the label: it holds one type, or one label`;
	source.ctx.report("warning", "export-altered", message, source.at(member));
}

/** Leaves out the words of the kept TYPE that `isLeftOut` names, which is said once. */
function dropTypes(
	source: Source<JSContactObject>,
	isLeftOut: (word: string) => boolean,
	why: string,
): void {
	const dropped: string[] = [];
	source.params.mapKeptTypes((word) => {
		if (!isLeftOut(word.toLowerCase())) return word;
		dropped.push(word);
		return undefined;
	});
	if (dropped.length === 0) return;
	const message = `The word ${excerpt(dropped.join(", "))} of TYPE is not written: ${why}`;
	source.ctx.report("info", "not-exported", message, `${source.at("vCardParams")}/type`);
}

/** The words AOSP knows a type of phone by: the first one it reads is the type it shows. */
const PHONE_TYPES: ReadonlySet<string> = new Set([
	...["home", "work", "cell", "car", "pager", "isdn", "other", "voice"],
	...["callback", "company-main", "radio", "tty-tdd", "assistant"],
]);

/** The types AOSP gives up for any other it knows: what a number is when nothing says more. */
const PHONE_DEFAULTS: ReadonlySet<string> = new Set(["voice", "other"]);

/** The features AOSP has a type for; a fax is one of the type beside it. */
const PHONE_FEATURES: ReadonlySet<string> = new Set(["mobile", "voice", "fax", "pager"]);

/** The word Apple writes for a main number: what a phone shows, where AOSP has no such type. */
const MAIN_NUMBER = "main";

/** What says nothing of a number: AOSP formats the digits again. */
const DIALLED = /^\+?[\d*#pw\s().\-/]*$/i;

/**
 * The number as AOSP reads one: a text, of which it keeps the digits, `*` and `#`, a `+` at
 * the start, and `p` and `w` as a pause and a wait. What else a number holds is said.
 */
function dialled(number: string, source: Source<{ number: string }>): string {
	const parsed = isUri(number) ? parseTelUri(number) : null;
	const written = parsed?.number ?? number;
	if (parsed !== null) {
		// Another number is another phone to the diff: said of the entry.
		const message = `The number is written as ${excerpt(written)}: Android reads no tel: URI, and no extension`;
		source.ctx.report("warning", "export-altered", message, source.path);
	} else if (!DIALLED.test(written.trim())) {
		const message = `The number ${excerpt(written)} holds more than Android keeps: the digits, * and #, and a + at the start`;
		source.ctx.report("warning", "export-altered", message, source.at("number"));
	}
	return written;
}

/** Where the Card says a word of TYPE: a context, a feature, else a word the import kept. */
function pathOfType(source: Source<Phone>, word: string): string {
	const members = [
		["contexts", TYPE_OF_CONTEXT],
		["features", TYPE_OF_FEATURE],
	] as const;
	for (const [member, typeOf] of members) {
		const key = Object.keys(source.object[member] ?? {}).find(
			(said) => typeOf.get(said)?.toLowerCase() === word.toLowerCase(),
		);
		if (key !== undefined) return `${source.at(member)}/${jsonPointer.escape(key)}`;
	}
	return `${source.at("vCardParams")}/type`;
}

/**
 * AOSP holds one type for a number: of two it knows, the first it reads, whatever the line
 * says first. The other is written as Android writes it, and said not to be shown.
 */
function hiddenTypes(source: Source<Phone>): void {
	const said = new Set<string>();
	let shown: string | undefined;
	for (const word of readOrder(source.params.types)) {
		const type = word.toLowerCase();
		if (!PHONE_TYPES.has(type) || PHONE_DEFAULTS.has(type) || said.has(type)) continue;
		said.add(type);
		if (shown === undefined) {
			shown = word;
			continue;
		}
		const message = `Android shows the type ${asWritten(shown)} and not ${asWritten(word)}: it holds one type for a number, and reads the words in an order of its own`;
		source.ctx.report("warning", "export-altered", message, pathOfType(source, word));
	}
}

export const androidPhones = entries("phones", (source) => {
	const number = source.required("number");
	if (number === undefined) return;
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	const features = source.words("features", (feature) => {
		const word = feature === "main-number" ? MAIN_NUMBER : TYPE_OF_FEATURE.get(feature);
		if (word === undefined || PHONE_FEATURES.has(feature)) return word;
		const message = `Android has no type of phone for ${excerpt(feature)}: it shows the word as a custom label`;
		const path = `${source.at("features")}/${jsonPointer.escape(feature)}`;
		source.ctx.report("warning", "export-altered", message, path);
		return word;
	});
	source.params.addTypes(features);
	customType(source, "label", "TEL", PHONE_TYPES);
	hiddenTypes(source);
	source.file("TEL", "TEL", text(dialled(number, source)));
});

const EMAIL_TYPES: ReadonlySet<string> = new Set(["home", "work", "cell"]);

/** The words Android would show as a custom label on an email, where each says the default. */
const EMAIL_DEFAULTS: ReadonlySet<string> = new Set(["internet", "other"]);

export const androidEmails = entries("emails", (source) => {
	const address = source.required("address");
	if (address === undefined) return;
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	const why = "Android shows an email of no type as Other, and the word as a custom label";
	dropTypes(source, (word) => EMAIL_DEFAULTS.has(word), why);
	customType(source, "label", "EMAIL", EMAIL_TYPES);
	source.file("EMAIL", "EMAIL", text(address));
});

const ADDRESS_TYPES: ReadonlySet<string> = new Set(["home", "work", "company"]);

/** The word Android writes for its type Other on an address, which it reads as Home without. */
const OTHER_ADDRESS = "X-OTHER";

/** The extended address and the street of RFC 6350: the street holds an address said in full. */
const EXTENDED = 1;
const STREET = 2;

/**
 * ADR in the seven components of 3.0, the details of RFC 9554 joined. AOSP makes the address
 * in full itself: it is written, as the street, only for an Address of no component.
 */
function addressValue(source: Source<Address>): VValue | undefined {
	const { ctx, object } = source;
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
	if ((values[EXTENDED]?.length ?? 0) > 0) {
		const message = "Android holds no extended address: it shows it at the end of the street";
		ctx.report("warning", "export-altered", message, source.at("components"));
	}
	if (values.some((items) => items.length > 0)) return structured(values);
	const full = source.text("full");
	if (full === undefined) return undefined;
	const message =
		"The address in full is written as its street: Android has no other place for it";
	ctx.report("warning", "export-altered", message, source.path);
	return structured(values.map((items, index) => (index === STREET ? [full] : items)));
}

export const androidAddresses: Emitter = {
	members: ["addresses"],
	emit(card, ctx) {
		for (const [id, address] of Object.entries(card.addresses ?? {})) {
			const source = new Source(address, `/addresses/${jsonPointer.escape(id)}`, ctx);
			const hasText =
				(address.full ?? "") !== "" ||
				address.components?.some(({ value }) => value !== "");
			if (hasText !== true) {
				ctx.noPlace("An address of no component and no text in full", source.path);
				continue;
			}
			const value = addressValue(source);
			if (value === undefined) {
				ctx.noPlace("An address whose components are of no kind an ADR has", source.path);
				continue;
			}
			source.mostPreferred();
			source.contexts(TYPE_OF_ADDRESS_CONTEXT);
			source.params.mapKeptTypes((word) =>
				word.toLowerCase() === "other" ? OTHER_ADDRESS : word,
			);
			customType(source, VENDOR_LABEL, "ADR", ADDRESS_TYPES);
			source.file("ADR", "ADR", value);
		}
	},
};

/** AOSP has one kind of website: what else a link says of itself has no place. */
export const androidLinks = entries("links", (source) => {
	const address = source.required("uri");
	if (address !== undefined) source.file("URL", "URL", uri(address));
});

/** The columns of an X-ANDROID-CUSTOM row after its MIME type: AOSP writes them all. */
const ROW_COLUMNS = 15;

/** The type of a row whose label says what it is. */
const CUSTOM_ROW = 0;

/** A column of a row. AOSP splits a row at every `;`, an escaped one too: a text has none. */
function column(value: string, path: string, source: Source<JSContactObject>): string {
	if (!value.includes(";")) return value;
	const message = `${excerpt(value)} is written with a space for each semicolon: Android would split the row there`;
	source.ctx.report("warning", "export-altered", message, path);
	return value.replaceAll(";", " ");
}

/** Files a row of `mime`: its value, its type and its label. A row has no parameter. */
function fileRow(
	source: Source<JSContactObject>,
	place: Place,
	mime: string,
	columns: readonly [value: string, type: number, label?: string],
): void {
	const [value, type, label = ""] = columns;
	const said = [value, String(type), label];
	const empty = Array.from({ length: ROW_COLUMNS - said.length }, () => "");
	const row = structured([`${ANDROID_MIME}${mime}`, ...said, ...empty].map((item) => [item]));
	source.ctx.add(place, source.path, property("X-ANDROID-CUSTOM", row));
}

/** The type of a nickname row for each vendor kind. */
const NICKNAME_TYPES = new Map(
	[...ANDROID_NICKNAME_KINDS].map(([type, kind]): [string | null, number] => [kind, type]),
);

/**
 * NICKNAME for a nickname that says no more than its name; AOSP reads one of a kind, or with
 * a label, from a row.
 */
export const androidNicknames = entries("nicknames", (source) => {
	const name = source.required("name");
	if (name === undefined) return;
	const kind = source.take(NICKNAME_KIND);
	const isKnown = isListed(NICKNAME_KINDS, kind);
	if (kind !== undefined && !isKnown) {
		source.ctx.noPlace(`The kind ${excerpt(String(kind))}`, source.at(NICKNAME_KIND));
	}
	const type = isKnown ? NICKNAME_TYPES.get(kind) : undefined;
	const hasLabel = (source.object[VENDOR_LABEL] ?? "") !== "";
	if (type === undefined && !hasLabel) {
		// One per line: AOSP does not split a list.
		source.file("NICKNAME", "NICKNAME", { kind: "text-list", values: [name] });
		return;
	}
	if (name.trim() === "") {
		source.refuse("a row of no name is none to Android");
		return;
	}
	if (type === undefined) {
		const message = "The label makes the nickname one of kind custom: Android has no other";
		source.ctx.report("info", "export-altered", message, source.path);
	}
	// Android reads the label of a custom row only: beside another kind it is swept.
	const isCustom = (type ?? CUSTOM_ROW) === CUSTOM_ROW;
	const label = isCustom ? (source.text(VENDOR_LABEL) ?? "") : "";
	fileRow(source, "NICKNAME", "nickname", [
		column(name, source.at("name"), source),
		type ?? CUSTOM_ROW,
		column(label, source.at(VENDOR_LABEL), source),
	]);
	source.end();
});

/** The type of an event row for each kind of date a phone holds. */
const EVENT_TYPES: ReadonlyMap<string, number> = new Map([
	["birth", ANDROID_EVENT_TYPES.birthday],
	["wedding", ANDROID_EVENT_TYPES.anniversary],
	[ANNIVERSARY_OTHER, ANDROID_EVENT_TYPES.other],
]);

const BDAY = "BDAY";

/**
 * The date a phone holds: a day. Of a point in time it is the day in UTC, the one the import
 * made it from, and the time has no place.
 */
function dayOf(source: Source<Anniversary>, line?: Source<Anniversary>): VValue | undefined {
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
 * The last birth as BDAY, and every other date a phone holds as an event row, which is what
 * AOSP writes itself: it reads no ANNIVERSARY, and one BDAY. Of several birthdays it writes
 * back the first it holds, and holds a row before the BDAY: so the first birth is a row.
 */
export const androidAnniversaries: Emitter = {
	members: ["anniversaries"],
	emit(card, ctx) {
		const dates = Object.entries(card.anniversaries ?? {});
		const isBirth = ([, { kind }]: [string, Anniversary]) =>
			EVENT_TYPES.get(kind) === ANDROID_EVENT_TYPES.birthday;
		const [lastBirth] = dates.findLast(isBirth) ?? [];
		for (const [id, anniversary] of dates) {
			const source = new Source(anniversary, `/anniversaries/${jsonPointer.escape(id)}`, ctx);
			const kind = source.take("kind");
			const type = EVENT_TYPES.get(kind);
			if (type === undefined) {
				ctx.noPlace(`A date of kind ${excerpt(kind)}`, source.path);
				continue;
			}
			const isBirthday = id === lastBirth;
			const value = dayOf(source, isBirthday ? source : undefined);
			if (value?.kind !== "date-and-or-time") {
				source.refuse("its date is one no calendar has");
				continue;
			}
			if (isPlaceholderYear(value, source)) {
				const message =
					"The year of the date reads back as no year: it is the one Apple writes for a date without one";
				ctx.report("warning", "export-altered", message, source.path);
			}
			if (isBirthday) {
				source.file("BDAY", BDAY, value);
				continue;
			}
			// A date that is none of the three is told by its label, when it has one.
			const isCustom =
				type === ANDROID_EVENT_TYPES.other && (anniversary[VENDOR_LABEL] ?? "") !== "";
			const label = isCustom ? (source.text(VENDOR_LABEL) ?? "") : "";
			fileRow(source, "BDAY", "contact_event", [
				formatDateAndOrTime(value.value, { extended: true }),
				isCustom ? ANDROID_EVENT_TYPES.custom : type,
				column(label, source.at(VENDOR_LABEL), source),
			]);
			source.end();
		}
	},
};

/** The type of a relation row for each word of TYPE the import reads a kind from. */
const RELATION_TYPES_OF_WORD: ReadonlyMap<string, number> = new Map(
	RELATION_MAPPINGS.filter(({ android }) => android !== CUSTOM_ROW).map(
		({ type, android }): [string, number] => [type, android],
	),
);

/**
 * A row per kind Android has a type for. Of no such kind, one custom row whose label is the
 * label of the relation, else the words of its kinds: Android shows that text.
 */
export const androidRelatedTo: Emitter = {
	members: ["relatedTo"],
	emit(card, ctx) {
		for (const [key, relation] of Object.entries(card.relatedTo ?? {})) {
			const source = new Source(relation, `/relatedTo/${jsonPointer.escape(key)}`, ctx);
			if (!isKey(key, source.path, ctx)) continue;
			if (isUri(key)) {
				ctx.noPlace("A relation to a card, where Android names a person,", source.path);
				continue;
			}
			if (key.trim() === "") {
				source.refuse("a row of no name is none to Android");
				continue;
			}
			const name = column(key, source.path, source);
			const kinds = Object.keys(source.take("relation") ?? {});
			const typeOf = (kind: string) => RELATION_TYPES_OF_WORD.get(typeOfRelation(kind) ?? "");
			const untyped = kinds.filter((kind) => typeOf(kind) === undefined);
			const pointer = (kind: string) =>
				`${source.at("relation")}/${jsonPointer.escape(kind)}`;
			for (const kind of kinds) {
				const type = typeOf(kind);
				if (type !== undefined) fileRow(source, "RELATED", "relation", [name, type]);
			}
			if (untyped.length < kinds.length) {
				// A second row that has a label is kept apart by the import: one row a kind.
				for (const kind of untyped) ctx.noPlace(`The kind ${excerpt(kind)}`, pointer(kind));
				source.end();
				continue;
			}
			const label = source.text(VENDOR_LABEL);
			const from = label === undefined ? source.path : source.at(VENDOR_LABEL);
			const shown = column(label ?? untyped.join(", "), from, source);
			fileRow(source, "RELATED", "relation", [name, CUSTOM_ROW, shown]);
			for (const kind of untyped) {
				const message = `Android has no relation of kind ${excerpt(kind)}: it is written as a custom one, and reads back as its label`;
				// Without a label of its own the entry gains one: said of the entry.
				const path = label === undefined ? source.path : pointer(kind);
				ctx.report("warning", "export-altered", message, path);
			}
			source.end();
		}
	},
};

/** The legacy properties AOSP reads an account from, and the two it writes and does not read. */
const IM_READ = [
	...["X-AIM", "X-MSN", "X-YAHOO", "X-ICQ", "X-JABBER", "X-SKYPE-USERNAME"],
	"X-GOOGLE-TALK",
];
const IM_NOT_READ: readonly string[] = ["X-QQ", "X-NETMEETING"];

/** The property of each service, by the name the normaliser gives the service, in small letters. */
const IM_OF_SERVICE: ReadonlyMap<string, string> = new Map(
	[...IM_READ, ...IM_NOT_READ].map((name): [string, string] => [
		LEGACY_IM.get(name)?.service?.toLowerCase() ?? "",
		name,
	]),
);

/** The property of an account that names no service: the first AOSP reads for its scheme. */
function imOfScheme(address = ""): string | undefined {
	const scheme = URI_SCHEME.exec(address)?.[0].slice(0, -1).toLowerCase() ?? "";
	return IM_READ.find((name) => LEGACY_IM.get(name)?.scheme === scheme);
}

/** The handle a URI names: what follows its scheme, decoded. */
function handleOf(address: string): string {
	const path = address.slice(address.indexOf(":") + 1);
	try {
		return decodeURIComponent(path);
	} catch {
		// Not percent-encoding: the text as it is.
		return path;
	}
}

/**
 * An IMPP account as the legacy property AOSP reads for its service, or for its scheme when it
 * names none, and a `sip:` address as the one IMPP it reads. AOSP reads no label of either,
 * and writes one: so does this.
 */
export const androidOnlineServices = entries("onlineServices", (source: Source<OnlineService>) => {
	const { ctx } = source;
	const { uri: address, service = "", vCardName } = source.object;
	const name = service === "" ? imOfScheme(address) : IM_OF_SERVICE.get(service.toLowerCase());
	const isSip = /^sip:/i.test(address ?? "");
	if (vCardName !== IMPP || address === undefined || (name === undefined && !isSip)) {
		ctx.noPlace("An account of a service Android has no property for", source.path);
		return;
	}
	const handle = handleOf(address);
	if (handle.trim() === "") {
		source.refuse("its address names no account");
		return;
	}
	source.take("vCardName");
	source.take("uri");
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	source.typeLabel("label", name ?? "IMPP");
	if (name === undefined) {
		source.file("IMPP", "IMPP", uri(address));
		return;
	}
	const { scheme = "", service: written } = LEGACY_IM.get(name) ?? {};
	source.take("service");
	const read = handleToUri(scheme, handle);
	if (read !== address) {
		// Another address is another account to the diff: said of the entry.
		const message = `The address is written as the handle ${excerpt(handle)} of ${name}, and reads back as ${excerpt(read ?? "")}`;
		ctx.report("warning", "export-altered", message, source.path);
	}
	if (service === "") {
		// Without a service of its own the entry gains one: said of the entry.
		const message = `The account is written as ${name}, for the scheme of its address: it reads back as one of ${written}`;
		ctx.report("info", "export-altered", message, source.path);
	} else if (written !== service) {
		const message = `The service ${excerpt(service)} reads back as ${written}, the name of ${name}`;
		ctx.report("info", "export-altered", message, source.at("service"));
	}
	if (IM_NOT_READ.includes(name)) {
		const message = `Android writes ${name} and reads none: the account does not reach the phone`;
		ctx.report("warning", "export-altered", message, source.path);
	}
	source.file("IMPP", name, text(handle));
});

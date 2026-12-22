// The emitters of the `apple` profile: the dialect Apple Contacts writes (docs/interop.md),
// where that is not the form the other profiles write. The tables of the normaliser, read
// backwards; a label is the X-ABLabel of a group, in Apple's own form for a word of its list.

import {
	ANNIVERSARY_OTHER,
	type Anniversary,
	type JSContactObject,
	jsonPointer,
	type OnlineService,
	type Relation,
	VENDOR_LABEL,
} from "@vcards-io/jscontact";
import {
	APPLE_BUILTIN_LABEL,
	appleBuiltinLabel,
	excerpt,
	RELATION_MAPPINGS,
	relationMappingForLabel,
	SOCIAL_SERVICES,
	socialService,
	URI_SCHEME,
	type VValue,
} from "@vcards-io/vcard";
import { countryCode } from "../addresses.js";
import { MAX_KEY_LENGTH } from "../keys.js";
import { TYPE_OF_ADDRESS_CONTEXT } from "./addresses.js";
import { dateValue, isPlaceholderYear, PLACEHOLDER_YEAR } from "./anniversaries.js";
import { membersAs } from "./card-values.js";
import { type Emitter, type ExportContext, LABEL, type Place, property } from "./context.js";
import {
	entries,
	IMPP,
	inverse,
	repeatsService,
	TYPE_OF_CONTEXT,
	text,
	typeOfRelation,
	uri,
} from "./entries.js";
import { dayOf, numberOfUri, phoneAddress, relationKinds, wordOfFeature } from "./phone.js";
import { isTypeWord, Source } from "./source.js";
import { isKey, isUri } from "./values.js";

/** The phone, for a message of what the two phones write alike. */
const PHONE = "Apple";

/** Apple's own properties for a group and for a company; any other kind has no place. */
export const appleKind: Emitter = {
	members: ["kind"],
	emit(card, ctx) {
		if (card.kind === "group") {
			ctx.add("KIND", "/kind", property("X-ADDRESSBOOKSERVER-KIND", text("group")));
		} else if (card.kind === "org") {
			ctx.add("KIND", "/kind", property("X-ABShowAs", text("COMPANY")));
		} else if (card.kind !== undefined) {
			ctx.noPlace(`The kind ${excerpt(card.kind)}`, "/kind");
		}
	},
};

export const appleMembers = membersAs("X-ADDRESSBOOKSERVER-MEMBER");

/** One name alone: Apple holds no kind of nickname, and no label for it. */
export const appleNicknames = entries("nicknames", (source) => {
	const name = source.required("name");
	if (name !== undefined)
		source.file("NICKNAME", "NICKNAME", { kind: "text-list", values: [name] });
});

const OTHER = "other";

/**
 * A kept `other` as the label Apple writes for it on an email and on a link, where it has no
 * such type. Beside a label of the entry the word stays a word: a line has one label.
 */
function otherAsLabel(source: Source<JSContactObject>): void {
	if (source.hasLabel) return;
	let isOther = false;
	source.params.mapKeptTypes((word) => {
		if (word.toLowerCase() !== OTHER) return word;
		isOther = true;
		return undefined;
	});
	if (isOther) source.labelAs(appleBuiltinLabel("Other"), `${source.at("vCardParams")}/type`);
}

/** The features Apple has a type of phone for; a fax is one of the type beside it. */
const PHONE_FEATURES: ReadonlySet<string> = new Set([
	...["mobile", "voice", "fax", "pager", "main-number"],
]);

export const applePhones = entries("phones", (source) => {
	const number = source.required("number");
	if (number === undefined) return;
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	const features = source.words("features", (feature) => {
		const word = wordOfFeature(feature);
		if (word === undefined || PHONE_FEATURES.has(feature)) return word;
		const message = `Apple has no type of phone for ${excerpt(feature)}: the word is written, and the phone may not show it`;
		const path = `${source.at("features")}/${jsonPointer.escape(feature)}`;
		source.ctx.report("warning", "export-altered", message, path);
		return word;
	});
	source.params.addTypes(features);
	source.label("label");
	// As held: Apple keeps a number as it was typed, its spaces and its letters.
	source.file("TEL", "TEL", text(numberOfUri(number, source, PHONE) ?? number));
});

export const appleEmails = entries("emails", (source) => {
	const address = source.required("address");
	if (address === undefined) return;
	// Apple writes the word on every email: the import reads it as the default it is.
	source.params.addTypes(["INTERNET"]);
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	source.label("label");
	otherAsLabel(source);
	source.file("EMAIL", "EMAIL", text(address));
});

/** The post office box and the extended address of RFC 6350, which Apple writes empty. */
const NOT_HELD = [0, 1];

/** The country code of an Address as X-ABADR says it; one that is none is said. */
function countryOf(source: Source<{ countryCode?: string }>): string | undefined {
	const held = source.text("countryCode");
	if (held === undefined) return undefined;
	const code = countryCode(held);
	if (code === undefined) {
		const why = "it is no two letters of ISO 3166-1";
		source.notWritten("countryCode", `The country code ${excerpt(held)}`, why);
	} else if (code !== held) {
		const message = `The country code ${excerpt(held)} reads back in capitals`;
		source.ctx.report("info", "export-altered", message, source.at("countryCode"));
	}
	// In small letters, as Apple writes it.
	return code?.toLowerCase();
}

/**
 * ADR in a group that holds its country code as X-ABADR, and its label. The import reads an
 * X-ABADR with the first ADR of its group: a later one of a kept group cannot say its own.
 */
export const appleAddresses: Emitter = {
	members: ["addresses"],
	emit(card, ctx) {
		// The groups that hold an ADR so far; one over the length of a key is not held.
		const taken = new Set<string>();
		for (const [id, address] of Object.entries(card.addresses ?? {})) {
			const source = new Source(address, `/addresses/${jsonPointer.escape(id)}`, ctx);
			const value = phoneAddress(source, PHONE);
			if (value === undefined) continue;
			const isHeld = (index: number) =>
				value.kind === "structured" && (value.components[index]?.length ?? 0) > 0;
			if (NOT_HELD.some(isHeld)) {
				const message =
					"Apple holds no post office box and no extended address: each is written in its component, and the phone may show it with the street or not at all";
				ctx.report("warning", "export-altered", message, source.at("components"));
			}
			source.mostPreferred();
			source.contexts(TYPE_OF_ADDRESS_CONTEXT);
			source.label(VENDOR_LABEL);
			const code = countryOf(source);
			// A labelled line is given its group when it is filed.
			if (code !== undefined && !source.hasLabel) source.params.group ??= ctx.newGroup();
			const group = source.file("ADR", "ADR", value);
			if (group === null) continue;
			const isHeldGroup = group.length <= MAX_KEY_LENGTH;
			if (code !== undefined && (!isHeldGroup || taken.has(group))) {
				const why = `X-ABADR is read with the first ADR of its group ${excerpt(group)}, which this one is not known to be`;
				source.notWritten("countryCode", "The country code", why);
			} else if (code !== undefined) {
				const said = { group, name: "X-ABADR", params: new Map(), value: text(code) };
				// Read with its ADR: it is no member of the group to the import.
				ctx.add("ADR", source.at("countryCode"), said, "none");
			}
			if (isHeldGroup) taken.add(group);
		}
	},
};

/** A link as a URL, whatever its kind: Apple has one property for a website. */
export const appleLinks = entries("links", (source) => {
	const address = source.required("uri");
	if (address === undefined) return;
	source.mostPreferred();
	source.contexts(TYPE_OF_CONTEXT);
	source.label("label");
	otherAsLabel(source);
	source.file("URL", "URL", uri(address));
});

/** The word of `type=` Apple writes for each service it knows; any other is written as held. */
const TYPE_OF_SOCIAL_SERVICE = inverse(SOCIAL_SERVICES);

/**
 * The service of a social profile as a word of TYPE, which is where Apple says it. Returns
 * no word for no service, and for one a word cannot say or the import reads as a place.
 */
function socialTypes(source: Source<OnlineService>, service: string | undefined): string[] {
	if (service === undefined) return [];
	const word = TYPE_OF_SOCIAL_SERVICE.get(service) ?? service;
	// The normaliser reads `pref` on any line as a preference.
	const isWord = isTypeWord(word) && word.toLowerCase() !== "pref";
	// A space at an end of a word is not read.
	const read = isWord ? socialService(word.trim()) : undefined;
	if (read === undefined) {
		const why =
			"a word of TYPE says it, which is not blank, is none of home, work, other and pref, and holds no comma, quote or control character";
		source.notWritten("service", `The service ${excerpt(service)}`, why);
		return [];
	}
	if (read !== service) {
		const message = `The service ${excerpt(service)} reads back as ${excerpt(read)}: a word of TYPE says it, read as a name when it is all in one case, and without a space at its end`;
		source.ctx.report("info", "export-altered", message, source.at("service"));
	}
	return [word];
}

/** Whether the import drops an X-ABLabel of that text beside an IMPP of that service. */
function isDroppedAsService(service: string): boolean {
	return isTypeWord(service) && service === service.trim() && !APPLE_BUILTIN_LABEL.test(service);
}

/**
 * The X-ABLabel of an IMPP: the label of the account, else its service, which is what Apple
 * writes there and what the import drops for saying the service again.
 */
function labelAccount(source: Source<OnlineService>, service: string | undefined): void {
	if (repeatsService(source.object.label, service)) {
		const message = `The label ${excerpt(source.take("label") ?? "")} reads back as none: the import drops a label that says the service of an IMPP again`;
		source.ctx.report("warning", "export-altered", message, source.at("label"));
	} else {
		source.label("label");
	}
	// Apple's own files label by its service a line that says no place: beside one, not known.
	const isPlaced = source.params.types.some((word) => socialService(word) === undefined);
	if (source.hasLabel || isPlaced || service === undefined) return;
	if (isDroppedAsService(service)) source.labelAs(service, source.at("service"));
}

/**
 * An account as Apple writes one: an IMPP with X-SERVICE-TYPE, in a group labelled by its
 * service, and any other as an X-SOCIALPROFILE, its service a word of TYPE and its user X-USER.
 */
export const appleOnlineServices = entries("onlineServices", (source: Source<OnlineService>) => {
	const address = source.text("uri");
	const isImpp = source.object.vCardName === IMPP && address !== undefined;
	// Apple holds no user name beside the address of an IMPP.
	const user = isImpp ? undefined : source.text("user");
	if (address === undefined && user === undefined) {
		source.refuse("it has no uri and no user");
		return;
	}
	const service = source.text("service");
	source.mostPreferred();
	if (isImpp) {
		source.take("vCardName");
		source.params.set("X-SERVICE-TYPE", service);
		source.contexts(TYPE_OF_CONTEXT);
		labelAccount(source, service);
		source.file("IMPP", "IMPP", uri(address));
		return;
	}
	const types = socialTypes(source, service);
	source.params.addTypes(types);
	const kept = source.params.keptValues("TYPE") ?? [];
	const taken = types.length > 0 ? undefined : kept.find((word) => socialService(word));
	if (taken !== undefined) {
		const message = `The word ${excerpt(taken)} of TYPE reads back as the service of the account: Apple says the service there`;
		source.ctx.report("info", "export-altered", message, source.path);
	}
	source.contexts(TYPE_OF_CONTEXT);
	if (address !== undefined) source.params.set("X-USER", user);
	source.label("label");
	const written = address ?? user ?? "";
	// The import tells an address from a user name by its scheme, the property having one value.
	if (URI_SCHEME.test(written) !== (address !== undefined)) {
		const message =
			address === undefined
				? `The user name ${excerpt(written)} reads back as the address of the account: it has the scheme of one`
				: `The address ${excerpt(written)} reads back as a user name: it has no scheme`;
		source.ctx.report("warning", "export-altered", message, source.path);
	}
	source.file("IMPP", "X-SOCIALPROFILE", address === undefined ? text(written) : uri(written));
});

const BIRTH = "birth";
const WEDDING = "wedding";

/** The kinds of date Apple holds: one birthday, and dates told by a label. */
const DATE_KINDS: ReadonlySet<string> = new Set([BIRTH, WEDDING, ANNIVERSARY_OTHER]);

/** The parameter that says the year of a date is Apple's placeholder for none. */
const OMIT_YEAR = "X-APPLE-OMIT-YEAR";

/**
 * A day as Apple reads one: a whole date, in the year 1604 and with its flag when the Card
 * says no year. A year 1604 of the Card reads back as none, and a date of no day may not be read.
 */
function appleDate(value: VValue | undefined, source: Source<Anniversary>): VValue | undefined {
	if (value?.kind !== "date-and-or-time") return undefined;
	const { year, day } = value.value;
	if (isPlaceholderYear(value, source)) {
		const message =
			"The year of the date reads back as no year: it is the one Apple writes for a date without one";
		source.ctx.report("warning", "export-altered", message, source.path);
	}
	if (year === undefined) {
		source.params.set(OMIT_YEAR, String(PLACEHOLDER_YEAR));
		return dateValue({ ...value.value, year: PLACEHOLDER_YEAR });
	}
	if (day === undefined) {
		const message =
			"Apple holds whole dates: one of no day is written as it is, and may not reach the phone";
		source.ctx.report("warning", "export-altered", message, source.path);
	}
	return value;
}

/** The label that tells a date which is not the birthday: Apple's own word for two kinds. */
function labelDate(source: Source<Anniversary>, kind: string): void {
	if (kind === WEDDING) {
		source.labelAs(appleBuiltinLabel("Anniversary"), source.at("kind"));
		return;
	}
	if (kind === BIRTH) {
		const message =
			"Apple holds one birthday: a later one is written as a date labelled Birthday, and reads back as one";
		source.ctx.report("warning", "export-altered", message, source.path);
		source.labelAs("Birthday", source.at("kind"), true);
		return;
	}
	source.label(VENDOR_LABEL);
	if (!source.hasLabel) source.labelAs(appleBuiltinLabel("Other"), source.at("kind"));
}

/**
 * The first birth as BDAY, and every other date a phone holds as a labelled X-ABDATE, which
 * is what Apple writes itself: it has one birthday, and no ANNIVERSARY.
 */
export const appleAnniversaries: Emitter = {
	members: ["anniversaries"],
	emit(card, ctx) {
		let hasBirthday = false;
		for (const [id, anniversary] of Object.entries(card.anniversaries ?? {})) {
			const source = new Source(anniversary, `/anniversaries/${jsonPointer.escape(id)}`, ctx);
			const kind = source.take("kind");
			if (!DATE_KINDS.has(kind)) {
				ctx.noPlace(`A date of kind ${excerpt(kind)}`, source.path);
				continue;
			}
			const value = appleDate(dayOf(source, source), source);
			if (value === undefined) {
				source.refuse("its date is one no calendar has");
				continue;
			}
			// The first birth that is written: one whose date cannot be leaves the BDAY to the next.
			if (kind === BIRTH && !hasBirthday) {
				hasBirthday = true;
				source.file("BDAY", "BDAY", value);
				continue;
			}
			labelDate(source, kind);
			source.file("BDAY", "X-ABDATE", value);
		}
	},
};

/** The relations Apple has no label of its own for: Google's words, written as they read. */
const NOT_BUILTIN: ReadonlySet<string> = new Set(["x-domestic-partner", "x-referred-by", "kin"]);

/** The label of each word of TYPE the import reads a kind of relation from. */
const RELATION_LABELS: ReadonlyMap<string, string> = new Map(
	RELATION_MAPPINGS.flatMap(({ type, label }): [string, string][] => {
		if (label === undefined) return [];
		return [[type, NOT_BUILTIN.has(type) ? label : appleBuiltinLabel(label)]];
	}),
);

const RELATED_NAMES = "X-ABRELATEDNAMES";

/** One more line of an entry, in a group of its own with its X-ABLabel. */
function fileLabelled(
	ctx: ExportContext,
	place: Place,
	path: string,
	line: { name: string; value: VValue; label: string },
): void {
	const group = ctx.newGroup();
	ctx.add(place, path, { group, name: line.name, params: new Map(), value: line.value });
	const label = { group, name: LABEL, params: new Map(), value: text(line.label) };
	// Read with what it labels: it is no member of the group to the import.
	ctx.add(place, path, label, "none");
}

/**
 * The label of the custom line of a relation: its own, else the words of the kinds Apple has
 * no label for; undefined when it has neither. A text the import reads a kind from comes
 * back as that kind and no label, which is said of the entry: the kind is one it has not.
 */
function customLabel(source: Source<Relation>, kinds: readonly string[]): string | undefined {
	source.label(VENDOR_LABEL);
	const own = source.hasLabel ? source.object[VENDOR_LABEL] : undefined;
	const shown = own ?? kinds.join(", ");
	if (shown === "") return undefined;
	if (own === undefined) source.labelAs(shown, source.path, true);
	const read = relationMappingForLabel(shown);
	if (read !== undefined) {
		const message = `The label ${excerpt(shown)} reads back as a relation of kind ${read.type}, and no label`;
		source.ctx.report("info", "export-altered", message, source.path);
	}
	return shown;
}

/**
 * A line per kind Apple has a label for, each in its group, after the custom line: the one
 * labelled by the label of the relation, else by the words of the kinds Apple has no label
 * for. The import gives the kinds of the lines that follow the first to its relation.
 */
export const appleRelatedTo: Emitter = {
	members: ["relatedTo"],
	emit(card, ctx) {
		for (const [key, relation] of Object.entries(card.relatedTo ?? {})) {
			const source = new Source(relation, `/relatedTo/${jsonPointer.escape(key)}`, ctx);
			if (!isKey(key, source.path, ctx)) continue;
			if (isUri(key)) {
				ctx.noPlace("A relation to a card, where Apple names a person,", source.path);
				continue;
			}
			const labelOf = (kind: string) => RELATION_LABELS.get(typeOfRelation(kind) ?? "");
			const { types, custom } = relationKinds(source, labelOf, PHONE, true);
			const kinds = source.at("relation");
			const [first, ...others] = types;
			const isCustom = customLabel(source, custom) !== undefined;
			if (!isCustom) source.labelAs(first ?? appleBuiltinLabel("Other"), kinds);
			source.file("RELATED", RELATED_NAMES, text(key));
			// With no parameter: the import adds the kind of such a line to the first.
			for (const label of isCustom ? types : others) {
				fileLabelled(ctx, "RELATED", kinds, {
					name: RELATED_NAMES,
					value: text(key),
					label,
				});
			}
		}
	},
};

/** What Apple writes on a PHOTO beside its format: the square of the picture it shows. */
export const PHOTO_PARAMS: ReadonlySet<string> = new Set(["X-ABCROP-RECTANGLE"]);

/** What Apple Contacts holds one of, by the property that says it. */
const HELD_ONCE: readonly (readonly [Place, string, string])[] = [
	["NICKNAME", "NICKNAME", "nickname"],
	["ORG", "ORG", "organization"],
	["ORG", "TITLE", "job title"],
	["NOTE", "NOTE", "note"],
	["PHOTO", "PHOTO", "photo"],
];

/**
 * Says each line after the first of a property Apple holds one value of: which of several it
 * keeps is not known (docs/interop.md). After the emitters of those lines, before the kept ones.
 */
export const appleHeldOnce: Emitter = {
	members: [],
	emit(_card, ctx) {
		for (const [place, name, what] of HELD_ONCE) {
			for (const path of ctx.pathsOf(place, name).slice(1)) {
				const message = `Apple holds one ${what}: a second ${name} may not reach the phone`;
				ctx.report("warning", "export-altered", message, path);
			}
		}
	},
};

// Cards as someone could write them by hand: every type and member of RFC 9553, whatever
// `validateCard` accepts in them. No import makes most of these, and an export takes them all.

import { readFileSync } from "node:fs";
import {
	ANNIVERSARY_OTHER,
	BUILTIN_LABEL,
	type Card,
	NICKNAME_KIND,
	NICKNAME_KINDS,
	VENDOR_LABEL,
	VENDOR_PREFIX,
	VENDOR_RELATIONS,
	validateCard,
} from "@vcards-io/jscontact";
import * as fc from "fast-check";
import { MANDATORY } from "../../../jscontact/test/helpers/mandatory.js";
import { fixtureRoot } from "./fixtures.js";

interface Registry {
	/** The members of each type, each with the type the RFC gives it: `Id[Phone]`, `String`. */
	properties: Record<string, Record<string, string>>;
	enumValues: { property: string; contexts: string[]; values: string[] }[];
}

const registry = JSON.parse(
	readFileSync(`${fixtureRoot}jscontact/rfc9553-registry.json`, "utf-8"),
) as Registry;

const one = <T>(...values: T[]): fc.Arbitrary<T> => fc.constantFrom(...values);

/** What trips a writer or a reader: the separators, the line breaks, the words of the vendors. */
const HOSTILE = one(
	"",
	" ",
	"a,b;c:d",
	"two\\nlines",
	"line\nbreak",
	"carriage\rreturn",
	"lone \ud800 surrogate",
	'"quoted"',
	"x-boat",
	"X-OTHER",
	"Other",
	"_$!<Other>!$_",
	"_$!<Son>!$_",
	"_$!<>!$_",
	"BEGIN",
	"item1",
	"1",
	"1604",
);

const UID = "urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af";
const WORD = fc.string({ unit: "grapheme", maxLength: 12 });
const URI = one(
	"https://example.com/a",
	"tel:+1-555-0100;ext=5",
	"sip:a@b.example",
	"SIP:a@b.example",
	"xmpp:a@b.example",
	"aim:a%20b",
	"mailto:a@b.example",
	"geo:46.2,6.1",
	"data:image/png;base64,AAAA",
	"data:image/png;base64,not base64",
	"data:,x",
	UID,
);
const INSTANT = one(
	"2020-01-01T00:00:00Z",
	"2016-12-31T23:59:60Z",
	"2020-01-01T00:00:00.5Z",
	"2020-01-01T00:00:00+01:00",
	"2020-13-45T25:00:00Z",
	"soon",
);

/** A value a reader would take for each member that is read as more than a text. */
const BY_MEMBER: Readonly<Record<string, fc.Arbitrary<string>>> = {
	uri: URI,
	uid: URI,
	number: one("+1 555 0100", "0800-CALL-NOW", "+1-555-0100;ext=5", "tel:+15550100", "12p34"),
	address: one("a@b.example", "not an address"),
	coordinates: one("geo:46.2,6.1", "geo:1,2;u=3", "46.2;6.1"),
	timeZone: one("Europe/Paris", "+0100", "Etc/GMT+1", "no zone"),
	countryCode: one("fr", "FR", "FRA", "1"),
	language: one("fr", "fr-CA", "zh-Hant", "not a tag"),
	mediaType: one("image/png", "image/jpeg", "text/plain", "none"),
	phoneticScript: one("Latn", "Kana", "Zzzz", "latn"),
	calendarScale: one("gregorian", "chinese"),
	service: one("Skype", "skype", "AIM", "Twitter", "Mastodon"),
	vCardName: one("impp", "socialprofile", "x-foo", "adr"),
	defaultSeparator: one(" ", ", ", "\n"),
	// The words `builtinLabel` takes too, so that the two say the same now and then.
	label: one("Boat", "Son", "Other", "Home"),
};

/** The whole numbers a profile tells apart: a rank, a month and a day no calendar has, a year. */
const COUNT = one(0, 1, 2, 12, 13, 29, 31, 32, 100, 101, 1604, 1990, 2024, 1_000_000_000);

const ID = one("a", "b", "c", "tel1", "org1", "k-1", "X_y", "0");

/** The words RFC 9553 lists for a member of a type, with those of the vendor extensions. */
function wordsOf(member: string, type: string): string[] {
	const listed = registry.enumValues
		.filter(({ property, contexts }) => property === member && contexts.includes(type))
		.flatMap(({ values }) => values);
	if (type === "Anniversary" && member === "kind") return [...listed, ANNIVERSARY_OTHER];
	// A group more often than its turn: its members are written for no other kind.
	if (type === "Card" && member === "kind") return [...listed, "group", "group"];
	if (type === "Relation" && member === "relation") {
		return [...listed, ...VENDOR_RELATIONS.map((name) => `${VENDOR_PREFIX}${name}`)];
	}
	return listed;
}

/** A text of a member: a word of its list when it has one, what a reader expects, or anything. */
function text(member: string, type: string): fc.Arbitrary<string> {
	const words = wordsOf(member, type);
	return fc.oneof(
		{ weight: words.length > 0 ? 6 : 0, arbitrary: one("", ...words) },
		{ weight: member in BY_MEMBER ? 6 : 0, arbitrary: BY_MEMBER[member] ?? WORD },
		{ weight: 2, arbitrary: WORD },
		{ weight: 2, arbitrary: HOSTILE },
	);
}

const PARAM_WORDS = ["item1", "a", "1", "home", "x-boat", "X-OTHER", "text", "true", "a,b"];

const PARAM_NAMES = [
	...["group", "type", "pref", "altid", "language", "label", "derived", "mediatype"],
	...["phonetic", "x-apple-omit-year", "x-a", "cc"],
];

/** Parameters as jCard holds them, the names an import reads among them. */
const paramsOf = (names: string[], words: string[], minLength: number) =>
	fc.dictionary(
		one(...names),
		fc.oneof(one(...words), fc.array(one(...words), { minLength, maxLength: 3 })),
		{ maxKeys: 3 },
	);

/** `vCardParams`: one time in four the one group, so that two objects of a Card share it. */
const PARAMS = fc.oneof(
	{ weight: 3, arbitrary: paramsOf(PARAM_NAMES, PARAM_WORDS, 1) },
	{ weight: 1, arbitrary: fc.constant({ group: "item1" }) },
);

/**
 * What a kept property alone holds, an object being free to hold nothing else: a key in
 * capitals, a parameter the writer owns and never writes as held, one of no value.
 */
const KEPT_PARAMS = paramsOf(
	[...PARAM_NAMES, "TYPE", "value", "charset", "encoding"],
	[...PARAM_WORDS, ""],
	0,
);

const JCARD_TEXT = fc.oneof(WORD, HOSTILE, URI, one("1990-01-01", "19900101", "--0412", "+0100"));

const JCARD_NAME = one(
	...["x-foo", "X-FOO", "fn", "n", "uid", "kind", "prodid", "rev", "created", "language"],
	...["gramgender", "tel", "note", "email", "url", "adr", "org", "title", "nickname", "bday"],
	...["birthplace", "photo", "related", "member", "categories", "impp", "x-aim", "x-ablabel"],
	...["x-abadr", "x-abdate", "x-android-custom", "x-phonetic-first-name", "sort-string"],
	...["source"],
);

/** An entry of `vCardProps` a line can hold: a name of a property, a text or a URI. */
const KEPT_LINE = fc
	.tuple(JCARD_NAME, KEPT_PARAMS, one("text", "text", "unknown", "uri"), JCARD_TEXT)
	.map((entry): unknown[] => entry);

/** One as no import writes it, which is mostly refused: any name, any type, any values. */
const KEPT_ANYTHING = fc
	.tuple(
		fc.oneof(JCARD_NAME, one("x-\u017f", "a b", "", "begin", "end", "version")),
		KEPT_PARAMS,
		one(
			...["text", "uri", "unknown", "date-and-or-time", "timestamp", "utc-offset"],
			...["integer", "float", "boolean", "language-tag", "TEXT", "date", "x-foo"],
		),
		fc.array(
			fc.oneof(
				{ weight: 6, arbitrary: JCARD_TEXT },
				{ weight: 1, arbitrary: fc.integer({ min: -2, max: 2 }) },
				{ weight: 1, arbitrary: fc.boolean() },
				{
					weight: 2,
					arbitrary: fc.array(
						fc.oneof(JCARD_TEXT, fc.array(JCARD_TEXT, { maxLength: 2 })),
						{ maxLength: 7 },
					),
				},
			),
			{ minLength: 1, maxLength: 3 },
		),
	)
	.map(([name, params, type, values]): unknown[] => [name, params, type, ...values]);

const JCARD_PROP = fc.oneof(
	{ weight: 3, arbitrary: KEPT_LINE },
	{ weight: 2, arbitrary: KEPT_ANYTHING },
);

const PATCHES = fc.dictionary(
	one("fr", "jp"),
	fc.dictionary(one("name/full", "phones/a/number"), fc.oneof(WORD, fc.constant(null)), {
		maxKeys: 2,
	}),
	{ maxKeys: 2 },
);

const types = new Map<string, fc.Arbitrary<object>>();

/** At most this many of the members a type does not ask for: a Card of every member is slow. */
const MAX_OPTIONAL = 8;
const MAX_OPTIONAL_OF_A_CARD = 12;

/** An object of a type of RFC 9553: the mandatory members, some of the others and of the vendor's. */
export function objectOf(type: string): fc.Arbitrary<object> {
	const made = types.get(type);
	if (made !== undefined) return made;
	const members = new Map<string, fc.Arbitrary<unknown>>([
		...Object.entries(registry.properties[type] ?? {}).map(
			([member, is]): [string, fc.Arbitrary<unknown>] => [
				member,
				member === "@type" ? fc.constant(type) : holding(is, member, type),
			],
		),
		[VENDOR_LABEL, text("label", type)],
		[BUILTIN_LABEL, one("Son", "Other", "Home", "")],
		[NICKNAME_KIND, one(...NICKNAME_KINDS, "pet")],
		["example.com:x", fc.constant(1)],
	]);
	const mandatory: readonly string[] = MANDATORY[type as keyof typeof MANDATORY] ?? [];
	const optional = [...members.keys()].filter((member) => !mandatory.includes(member));
	const object = fc
		.subarray(optional, {
			maxLength: Math.min(
				optional.length,
				type === "Card" ? MAX_OPTIONAL_OF_A_CARD : MAX_OPTIONAL,
			),
		})
		.chain((chosen) =>
			fc.record(
				Object.fromEntries(
					[...mandatory, ...chosen].map((member) => [
						member,
						members.get(member) ?? fc.constant(undefined),
					]),
				),
			),
		);
	types.set(type, object);
	return object;
}

/** A value of a type as the registry writes it: `Id[Phone]`, `String[Boolean]`, `OrgUnit[]`. */
function holding(is: string, member: string, type: string): fc.Arbitrary<unknown> {
	const map = /^(Id|String)\[(.+)\]$/.exec(is);
	if (is === "String[String|String[]]") return PARAMS;
	if (is === "String[PatchObject]") return PATCHES;
	if (is === "JCardProp[]") return fc.array(JCARD_PROP, { maxLength: 4 });
	if (map?.[2] === "Boolean") {
		// A set: the words of its list, a uid for a member of a group, or any text.
		const key = fc.oneof(text(member, type), member === "members" ? URI : WORD);
		return fc.dictionary(key, fc.constant(true), { maxKeys: 3 });
	}
	if (map !== null) {
		// The sort keys of a Name are named after the kinds of its components.
		const named = member === "sortAs" ? text("kind", "NameComponent") : fc.oneof(URI, WORD);
		const key = map[1] === "Id" ? ID : named;
		return fc.dictionary(key, holding(map[2] ?? "", member, type), { maxKeys: 3 });
	}
	if (is.endsWith("[]"))
		return fc.array(holding(is.slice(0, -2), member, type), { maxLength: 4 });
	if (is.includes("|"))
		return fc.oneof(...is.split("|").map((each) => holding(each, member, type)));
	// The two versions the validator knows: any other text is the one Card it refuses.
	if (member === "version") return one("2.0", "2.0", "1.0");
	if (is === "String") return text(member, type);
	if (is === "UTCDateTime") return INSTANT;
	if (is === "UnsignedInt") return COUNT;
	if (is === "Boolean") return fc.boolean();
	if (is === "Id") return ID;
	return objectOf(is);
}

/** The members of each type of RFC 9553, by the name of the type. */
export const MEMBERS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
	Object.entries(registry.properties).map(([type, members]) => [type, Object.keys(members)]),
);

/** A Card of any member and any value the types allow; `validateCard` accepts each. */
export const HAND_WRITTEN: fc.Arbitrary<Card> = objectOf("Card")
	// A guard: the members are made valid, and a random key might still be one no Card may hold.
	.filter((card) => validateCard(card).card !== null)
	.map((card) => card as Card);

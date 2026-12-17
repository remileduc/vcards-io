import { readFileSync } from "node:fs";
import { type Card, validateCard } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { jscontactToVCard } from "../../src/index.js";
import { cardOf } from "../helpers/export.js";
import { fixtureRoot } from "../helpers/fixtures.js";

// Nothing is left out in silence: an object that holds every member its type has, a vendor
// property and kept parameters is written through rfc, and what has no place is said.

type Registry = { properties: Record<string, Record<string, string>> };
const registry = JSON.parse(
	readFileSync(`${fixtureRoot}jscontact/rfc9553-registry.json`, "utf-8"),
) as Registry;

const VENDOR = "example.com:x";
const PARAMS = { "x-a": "b" };

/** Every member of a type, each with a value of the type the registry gives it. */
function holding(type: string, values: Record<string, unknown>): Record<string, unknown> {
	const members = Object.entries(registry.properties[type] ?? {})
		.filter(([name]) => name !== "@type")
		.map(([name, is]): [string, unknown] => {
			if (Object.hasOwn(values, name)) return [name, values[name]];
			if (is === "String") return [name, "x"];
			if (is === "UTCDateTime") return [name, "2026-12-16T00:00:00Z"];
			if (is === "Boolean") return [name, true];
			if (is === "UnsignedInt") return [name, 1];
			return [name, is.endsWith("[]") ? [] : {}];
		});
	const stated = Object.hasOwn(values, "@type") ? { "@type": values["@type"] } : {};
	return { ...stated, ...Object.fromEntries(members), vCardParams: PARAMS, [VENDOR]: 1 };
}

/** What every object holds that no property says. */
const NEVER = ["vCardName", VENDOR];
/** An object that is the line of no property has nowhere to write its parameters. */
const NO_LINE = ["vCardName", "vCardParams", VENDOR];

const URI = "https://a.example/";
const DATE = { year: 1990 };

interface Case {
	/** The JSON Pointer of the object in the Card. */
	at: string;
	/** The members given a value that can be written; the others take one of their type. */
	values?: Record<string, unknown>;
	/** The Card around the object. */
	card: (object: never) => Partial<Card>;
	/** The members of the object the profile has no place for. */
	noPlace: string[];
}

const CASES: Record<string, Case> = {
	Relation: { at: "/relatedTo/k", card: (k) => ({ relatedTo: { k } }), noPlace: NEVER },
	Name: {
		at: "/name",
		values: { components: [{ kind: "given", value: "A" }] },
		card: (name) => ({ name }),
		// A script and a system are those of a pronunciation, and the components have none.
		noPlace: ["defaultSeparator", "isOrdered", "phoneticScript", "phoneticSystem", ...NEVER],
	},
	NameComponent: {
		at: "/name/components/0",
		values: { kind: "given" },
		card: (component) => ({ name: { components: [component], phoneticSystem: "ipa" } }),
		noPlace: NO_LINE,
	},
	Nickname: { at: "/nicknames/n", card: (n) => ({ nicknames: { n } }), noPlace: NEVER },
	Organization: {
		at: "/organizations/o",
		card: (o) => ({ organizations: { o } }),
		noPlace: NEVER,
	},
	OrgUnit: {
		at: "/organizations/o/units/0",
		card: (unit) => ({ organizations: { o: { name: "O", units: [unit] } } }),
		noPlace: NO_LINE,
	},
	SpeakToAs: {
		at: "/speakToAs",
		values: { grammaticalGender: "neuter" },
		card: (speakToAs) => ({ speakToAs }),
		noPlace: NEVER,
	},
	Pronouns: {
		at: "/speakToAs/pronouns/p",
		card: (p) => ({ speakToAs: { pronouns: { p } } }),
		noPlace: NEVER,
	},
	Title: {
		at: "/titles/t",
		values: { kind: "role", organizationId: "o" },
		card: (t) => ({ titles: { t }, organizations: { o: { name: "O" } } }),
		noPlace: NEVER,
	},
	EmailAddress: { at: "/emails/e", card: (e) => ({ emails: { e } }), noPlace: NEVER },
	OnlineService: {
		at: "/onlineServices/s",
		values: { uri: "xmpp:a@b.example", vCardName: "impp", service: "Jabber" },
		card: (s) => ({ onlineServices: { s } }),
		noPlace: [VENDOR],
	},
	Phone: { at: "/phones/p", card: (p) => ({ phones: { p } }), noPlace: NEVER },
	LanguagePref: {
		at: "/preferredLanguages/l",
		values: { language: "en" },
		card: (l) => ({ preferredLanguages: { l } }),
		noPlace: NEVER,
	},
	Calendar: {
		at: "/calendars/c",
		values: { kind: "calendar", uri: URI },
		card: (c) => ({ calendars: { c } }),
		noPlace: NEVER,
	},
	SchedulingAddress: {
		at: "/schedulingAddresses/s",
		values: { uri: "mailto:a@b.example" },
		card: (s) => ({ schedulingAddresses: { s } }),
		noPlace: NEVER,
	},
	Address: {
		at: "/addresses/a",
		values: {
			components: [{ kind: "locality", value: "Town" }],
			countryCode: "FR",
			coordinates: "geo:1,2",
			timeZone: "Europe/Paris",
		},
		card: (a) => ({ addresses: { a } }),
		noPlace: ["defaultSeparator", "isOrdered", "phoneticScript", "phoneticSystem", ...NEVER],
	},
	AddressComponent: {
		at: "/addresses/a/components/0",
		values: { kind: "locality" },
		card: (component) => ({
			addresses: { a: { components: [component], phoneticSystem: "ipa" } },
		}),
		noPlace: NO_LINE,
	},
	CryptoKey: {
		at: "/cryptoKeys/k",
		values: { uri: URI, kind: "example.com:pgp" },
		card: (k) => ({ cryptoKeys: { k } }),
		noPlace: ["kind", ...NEVER],
	},
	Directory: {
		at: "/directories/d",
		values: { kind: "directory", uri: URI },
		card: (d) => ({ directories: { d } }),
		noPlace: NEVER,
	},
	Link: {
		at: "/links/l",
		values: { kind: "contact", uri: URI },
		card: (l) => ({ links: { l } }),
		noPlace: NEVER,
	},
	Media: {
		at: "/media/m",
		values: { kind: "photo", uri: URI },
		card: (m) => ({ media: { m } }),
		noPlace: NEVER,
	},
	Anniversary: {
		at: "/anniversaries/d",
		values: { kind: "birth", date: DATE, place: { full: "Town" } },
		card: (d) => ({ anniversaries: { d } }),
		noPlace: NEVER,
	},
	PartialDate: {
		at: "/anniversaries/d/date",
		values: { calendarScale: "gregorian" },
		card: (date) => ({ anniversaries: { d: { kind: "birth", date } } }),
		noPlace: NO_LINE,
	},
	Timestamp: {
		at: "/anniversaries/d/date",
		values: { "@type": "Timestamp" },
		card: (date) => ({ anniversaries: { d: { kind: "birth", date } } }),
		noPlace: NO_LINE,
	},
	Note: {
		at: "/notes/n",
		values: { author: { name: "A" } },
		card: (n) => ({ notes: { n } }),
		noPlace: NEVER,
	},
	Author: {
		at: "/notes/n/author",
		values: { uri: URI },
		card: (author) => ({ notes: { n: { note: "a", author } } }),
		noPlace: NO_LINE,
	},
	PersonalInfo: {
		at: "/personalInfo/i",
		values: { kind: "hobby", level: "high" },
		card: (i) => ({ personalInfo: { i } }),
		noPlace: NEVER,
	},
};

/** The place of a date is an Address of which a vCard holds the text, or the coordinates. */
const PLACE: Case = {
	at: "/anniversaries/d/place",
	values: { components: [{ kind: "locality", value: "Town" }], coordinates: "geo:1,2" },
	card: (place) => ({ anniversaries: { d: { kind: "birth", date: DATE, place } } }),
	noPlace: [
		...["components", "contexts", "coordinates", "countryCode", "defaultSeparator"],
		...["isOrdered", "phoneticScript", "phoneticSystem", "pref", "timeZone", ...NEVER],
	],
};

function leftOut(type: string, { at, values = {}, card }: Case) {
	const object = holding(type, values);
	const whole = cardOf(card(object as never));
	expect(validateCard(whole).issues.filter(({ severity }) => severity === "error")).toEqual([]);
	const { issues } = jscontactToVCard(whole, { profile: "rfc" });
	const members = `${at}/`;
	// The members of the object itself: what it holds deeper is another object's to say.
	const own = issues.filter(({ path = "" }) => {
		return path.startsWith(members) && !path.slice(members.length).includes("/");
	});
	return {
		noPlace: own
			.filter(({ code, severity }) => code === "not-exported" && severity === "info")
			.map(({ path }) => path?.slice(members.length)),
		others: own.filter(({ code, severity }) => code !== "not-exported" || severity !== "info"),
	};
}

describe("rfc says each member of an object that it does not write, and nothing else", () => {
	test("every type of object the registry has is held here", () => {
		const types = Object.keys(registry.properties).filter((type) => type !== "Card");
		expect(Object.keys(CASES).sort()).toEqual(types.sort());
	});

	test.each(Object.entries(CASES))("%s", (type, held) => {
		const { noPlace, others } = leftOut(type, held);
		expect(noPlace.toSorted()).toEqual(held.noPlace.toSorted());
		expect(others).toEqual([]);
	});

	test("Address, as the place of a date", () => {
		const { noPlace, others } = leftOut("Address", PLACE);
		expect(noPlace.toSorted()).toEqual(PLACE.noPlace.toSorted());
		expect(others).toEqual([]);
	});
});

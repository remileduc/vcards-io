import { readFileSync } from "node:fs";
import { type Card, type JCardProp, validateCard } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { HANDLERS } from "../../src/handlers.js";
import { EXPORT_PROFILES, type ExportProfile } from "../../src/index.js";
import { vcardOf } from "../helpers/export.js";
import { fixtureRoot } from "../helpers/fixtures.js";

// What M5 has still to write. A checkpoint that writes a part takes it off these lists, and
// the tests below fail until it does: the lists cannot say more, or less, than the code.

const PHONE_MEMBERS = [
	...["addresses", "anniversaries", "emails", "kind", "links", "media", "members"],
	...["nicknames", "notes", "onlineServices", "organizations", "phones", "relatedTo", "titles"],
];

/** The members of a Card no emitter of the profile names yet. */
const PENDING_MEMBERS: Record<ExportProfile, string[]> = {
	android: [],
	apple: PHONE_MEMBERS,
	rfc: [],
};

/** What RFC 9555 lets any object hold of the property it came from: a Card came from none. */
const OF_NO_PROPERTY = ["vCardName", "vCardParams"];

const PHONE_NO_PLACE = [
	...["calendars", "created", "cryptoKeys", "directories", "language", "localizations"],
	...["personalInfo", "preferredLanguages", "schedulingAddresses", "speakToAs"],
	...OF_NO_PROPERTY,
];

/** The members of a Card a profile has no place for: the "no place" cells of plan.md. */
const NO_PLACE: Record<ExportProfile, string[]> = {
	// A group is left out whole: the Card of the test is of another kind, which has no place.
	android: [...PHONE_NO_PLACE, "kind", "members"],
	apple: PHONE_NO_PLACE,
	rfc: ["localizations", ...OF_NO_PROPERTY],
};

/** The members of a Name that wait for the N of a phone: all but `full`. */
const PHONE_NAME = [
	...["components", "defaultSeparator", "isOrdered", "phoneticScript", "phoneticSystem"],
	...["sortAs", "vCardName", "vCardParams"],
];

/** What N has no place for, the script and the system being those of no pronunciation. */
const NAME_NO_PLACE = [
	...["defaultSeparator", "isOrdered", "phoneticScript", "phoneticSystem", "vCardName"],
];

/**
 * What is left out of a Name that holds every member: for apple, what waits for its N; for
 * the two others, what N has no place for, and on a phone the sort keys.
 */
const NAME_LEFT_OUT: Record<ExportProfile, string[]> = {
	android: [...NAME_NO_PLACE, "sortAs"].sort(),
	apple: PHONE_NAME,
	rfc: NAME_NO_PLACE,
};

/**
 * The properties that have a handler and are written back from `vCardProps`: all of them,
 * but for a profile that has still to write its own.
 */
const WRITTEN: Record<ExportProfile, string[]> = {
	android: [...HANDLERS.keys()].sort(),
	apple: ["CATEGORIES", "FN", "PRODID", "REV", "UID"],
	rfc: [...HANDLERS.keys()].sort(),
};

type Registry = { properties: Record<string, Record<string, string>> };
const registry = JSON.parse(
	readFileSync(`${fixtureRoot}jscontact/rfc9553-registry.json`, "utf-8"),
) as Registry;

/** The members of a type of RFC 9553 with a value of the type the registry gives each. */
function holding(type: string, values: Record<string, unknown> = {}): Record<string, unknown> {
	const members = Object.entries(registry.properties[type] ?? {})
		.filter(([name]) => name !== "@type" && name !== "version")
		.map(([name, is]) => {
			if (is === "String") return [name, values[name] ?? "x"];
			if (is === "UTCDateTime") return [name, "2026-12-16T00:00:00Z"];
			if (is === "Boolean") return [name, true];
			return [name, is.endsWith("[]") ? [] : {}];
		});
	return Object.fromEntries(members);
}

/** A valid Card that holds every member a Card has, each with as little as it may. */
function full(kind: string): Card {
	return {
		...holding("Card", { kind, language: "en" }),
		"@type": "Card",
		version: "2.0",
	} as Card;
}

/** The pointers of what an export leaves out, without its first `/`. */
function leftOut(card: Card, profile: ExportProfile, under = "/"): string[] {
	return vcardOf(card, { profile })
		.issues.filter(({ code, path }) => code === "not-exported" && path?.startsWith(under))
		.map(({ path }) => path?.slice(under.length) ?? "")
		.sort();
}

describe.each(EXPORT_PROFILES)("what %s has still to write", (profile) => {
	test("the members of a Card that have no emitter yet, and those that never will", () => {
		const card = full(profile === "android" ? "org" : "group");
		expect(validateCard(card).issues).toEqual([]);
		const unwritten = [...PENDING_MEMBERS[profile], ...NO_PLACE[profile]];
		expect(leftOut(card, profile)).toEqual(unwritten.sort());
	});

	test("the members of a Name that holds them all", () => {
		const card = { "@type": "Card", version: "2.0", name: holding("Name") } as Card;
		expect(validateCard(card).issues).toEqual([]);
		expect(leftOut(card, profile, "/name/")).toEqual(NAME_LEFT_OUT[profile]);
	});

	test("a kept property whose emitter is not written waits for it in vCardProps", () => {
		const names = [...HANDLERS.keys()].sort();
		const vCardProps = names.map((name): JCardProp => [name.toLowerCase(), {}, "unknown", "x"]);
		const { card, issues } = vcardOf(
			{ "@type": "Card", version: "2.0", vCardProps },
			{ profile },
		);
		// The name is written twice: the lines of the Card, and those that were kept.
		const isName = (name: string) => name === "FN" || name === "N";
		const written = card.properties.map((p) => p.name).filter((name) => !isName(name));
		expect(written.toSorted()).toEqual(WRITTEN[profile].filter((name) => !isName(name)));
		const waiting = issues
			.filter(({ code }) => code === "not-exported")
			.map(({ path }) => names[Number(path?.split("/").at(-1))] ?? "");
		expect([...written, ...waiting].filter((name) => !isName(name)).sort()).toEqual(
			names.filter((name) => !isName(name)),
		);
		// A kept RELATED is written to a phone that reads none, which is a warning.
		const louder = issues.filter(({ severity }) => severity !== "info");
		expect(louder.map(({ code, path }) => ({ code, path }))).toEqual(
			profile === "android"
				? [{ code: "export-altered", path: `/vCardProps/${names.indexOf("RELATED")}` }]
				: [],
		);
	});
});

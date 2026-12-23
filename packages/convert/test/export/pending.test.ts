import { readFileSync } from "node:fs";
import { type Card, type JCardProp, validateCard } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { HANDLERS } from "../../src/handlers.js";
import { EXPORT_PROFILES, type ExportProfile } from "../../src/index.js";
import { besideName, said, vcardOf, written } from "../helpers/export.js";
import { fixtureRoot } from "../helpers/fixtures.js";

// What each profile writes of a Card and what it never will. M5 was built checkpoint by
// checkpoint against these lists, a part without its emitter being on them: nothing is now.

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
	// The Card of the test is a group, which Apple has its own properties for.
	apple: PHONE_NO_PLACE,
	rfc: ["localizations", ...OF_NO_PROPERTY],
};

/** What N has no place for, the script and the system being those of no pronunciation. */
const NAME_NO_PLACE = [
	...["defaultSeparator", "isOrdered", "phoneticScript", "phoneticSystem", "vCardName"],
];

/** What is left out of a Name that holds every member: on a phone the sort keys too. */
const NAME_LEFT_OUT: Record<ExportProfile, string[]> = {
	android: [...NAME_NO_PLACE, "sortAs"].sort(),
	apple: [...NAME_NO_PLACE, "sortAs"].sort(),
	rfc: NAME_NO_PLACE,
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

describe.each(EXPORT_PROFILES)("what %s writes of a Card", (profile) => {
	test("the members of a Card it has no place for, and no other", () => {
		const card = full(profile === "android" ? "org" : "group");
		expect(validateCard(card).issues).toEqual([]);
		expect(leftOut(card, profile)).toEqual(NO_PLACE[profile].toSorted());
	});

	test("the members of a Name that holds them all", () => {
		const card = { "@type": "Card", version: "2.0", name: holding("Name") } as Card;
		expect(validateCard(card).issues).toEqual([]);
		expect(leftOut(card, profile, "/name/")).toEqual(NAME_LEFT_OUT[profile]);
	});

	test("every kept property that has a handler is written back from vCardProps", () => {
		const names = [...HANDLERS.keys()].sort();
		const vCardProps = names.map((name): JCardProp => [name.toLowerCase(), {}, "unknown", "x"]);
		const { card, issues } = vcardOf(
			{ "@type": "Card", version: "2.0", vCardProps },
			{ profile },
		);
		// The name is written twice: the lines of the Card, and those that were kept.
		const isName = (name: string) => name === "FN" || name === "N";
		const written = card.properties.map((p) => p.name).filter((name) => !isName(name));
		expect(written.toSorted()).toEqual(names.filter((name) => !isName(name)));
		// A kept RELATED is written to a phone that reads none, which is a warning.
		const louder = issues.filter(({ severity }) => severity !== "info");
		expect(louder.map(({ code, path }) => ({ code, path }))).toEqual(
			profile === "rfc"
				? []
				: [{ code: "export-altered", path: `/vCardProps/${names.indexOf("RELATED")}` }],
		);
	});
});

describe("what the order of the emitters of android holds", () => {
	test("a group is left out before any other emitter has a word to say of it", () => {
		const name: Card["name"] = { components: [{ kind: "given", value: "A" }] };
		const { lines, issues } = written({ kind: "group", name }, "android");
		expect({ lines, issues: said(issues) }).toEqual({
			lines: [],
			issues: [{ severity: "warning", code: "not-exported", path: "" }],
		});
	});

	test("the photo of the Card comes before one that was kept as it came", () => {
		const media = { m1: { kind: "photo", uri: "data:image/jpeg;base64,/9j/4AAQ" } } as const;
		const vCardProps: JCardProp[] = [["photo", { type: "mime" }, "unknown", "<<part3@host>"]];
		const { lines, issues } = written({ name: { full: "A" }, media, vCardProps }, "android");
		expect(besideName(lines)).toEqual([
			"PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ",
			"PHOTO;TYPE=MIME:<<part3@host>",
		]);
		expect(issues).toEqual([]);
	});

	test("the FN it makes of the components has no space at an end", () => {
		const name: Card["name"] = { components: [{ kind: "given", value: "A " }] };
		const { lines, issues } = written({ name }, "android");
		expect({ lines, issues: said(issues) }).toEqual({
			lines: ["FN:A", "N:;A ;;;"],
			issues: [{ severity: "info", code: "export-altered", path: "/name/full" }],
		});
	});
});

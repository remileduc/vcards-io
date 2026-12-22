import type { Card } from "@vcards-io/jscontact";
import { serializeVCards } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import {
	EXPORT_PROFILES,
	type ExportOptions,
	exportVCards,
	jscontactToVCard,
	PROFILE_VERSIONS,
} from "../../src/index.js";
import { cardOf, vcardOf } from "../helpers/export.js";

const FULL = cardOf({
	prodId: "p",
	updated: "1995-10-31T22:27:10Z",
	created: "1994-09-30T14:00:00Z",
	uid: "urn:uuid:1",
	language: "en",
	members: { "urn:uuid:2": true },
	kind: "group",
	keywords: { a: true },
	vCardProps: [["x-a", {}, "unknown", "1"]],
	name: { full: "The Does" },
});

describe("jscontactToVCard", () => {
	test("gives a card of 4.0 semantics whatever the profile: the writer gives it its version", () => {
		for (const profile of EXPORT_PROFILES) {
			const { card } = vcardOf(cardOf({ uid: "urn:uuid:1" }), { profile });
			expect(card.version).toBe("4.0");
			expect(card.properties.at(-1)).toEqual({
				group: null,
				name: "UID",
				params: new Map(),
				value: { kind: "uri", value: "urn:uuid:1" },
			});
		}
	});

	test("its card written in the version of the profile is the file of exportVCards", () => {
		expect(PROFILE_VERSIONS).toEqual({ android: "3.0", apple: "3.0", rfc: "4.0" });
		const card = cardOf({ uid: "urn:uuid:1", updated: "1995-10-31T22:27:10Z" });
		for (const profile of EXPORT_PROFILES) {
			const { card: vcard } = vcardOf(card, { profile });
			const { text } = serializeVCards([vcard], { version: PROFILE_VERSIONS[profile] });
			expect(text).toBe(exportVCards([card], { profile }).text);
		}
	});

	test("writes the properties in the canonical order, whatever the order of the Card", () => {
		const { card, issues } = vcardOf(FULL, { profile: "rfc" });
		expect(card.properties.map((p) => p.name)).toEqual([
			"FN",
			"CATEGORIES",
			"KIND",
			"MEMBER",
			"LANGUAGE",
			"UID",
			"CREATED",
			"REV",
			"PRODID",
			"X-A",
		]);
		expect(issues).toEqual([]);
		const reversed = Object.fromEntries(Object.entries(FULL).toReversed()) as Card;
		expect(jscontactToVCard(reversed, { profile: "rfc" })).toEqual({ card, issues });
	});

	test("leaves the Card as it was", () => {
		const before = structuredClone(FULL);
		for (const profile of EXPORT_PROFILES) jscontactToVCard(FULL, { profile });
		expect(FULL).toEqual(before);
	});

	test("makes no property of what the Card says of itself, and has nothing to say of it", () => {
		for (const profile of EXPORT_PROFILES) {
			const { card: vcard, issues } = vcardOf(cardOf(), { profile });
			// The name alone, which every profile writes: a phone with its N.
			const names = profile === "rfc" ? ["FN"] : ["FN", "N"];
			expect(vcard.properties.map((p) => p.name)).toEqual(names);
			expect(issues).toEqual([]);
		}
	});

	test("gives no vCard for a Card the profile leaves out whole, and says so of the Card", () => {
		expect(jscontactToVCard(FULL, { profile: "android" })).toEqual({
			card: undefined,
			issues: [
				{
					severity: "warning",
					code: "not-exported",
					message:
						"The card is not written: it is a group, which Android would import as a contact",
					path: "",
				},
			],
		});
	});

	test("says that a Card of another version is read back as one of 2.0", () => {
		const card: Card = { "@type": "Card", version: "1.0", uid: "urn:uuid:1" };
		for (const profile of EXPORT_PROFILES) {
			expect(jscontactToVCard(card, { profile }).issues).toEqual([
				{
					severity: "info",
					code: "not-exported",
					message:
						'The version "1.0" of the Card is not written: a file is read as a Card of version 2.0',
					path: "/version",
				},
			]);
		}
	});

	test("says each member no emitter of the profile names, at its pointer", () => {
		const card = cardOf({
			localizations: { fr: { "name/full": "Jeanne" } },
			"example.com:a/b~c": { any: "thing" },
		});
		for (const profile of EXPORT_PROFILES) {
			expect(jscontactToVCard(card, { profile }).issues).toEqual([
				{
					severity: "info",
					code: "not-exported",
					message: `"localizations" is not written: the ${profile} profile has no place for it`,
					path: "/localizations",
				},
				{
					severity: "info",
					code: "not-exported",
					message: `"example.com:a/b~c" is not written: the ${profile} profile has no place for it`,
					path: "/example.com:a~1b~0c",
				},
			]);
		}
	});

	test("a phone has no place for created and language, which rfc writes", () => {
		const card = cardOf({ created: "1994-09-30T14:00:00Z", language: "en" });
		for (const profile of ["android", "apple"] as const) {
			const { card: vcard, issues } = vcardOf(card, { profile });
			expect(vcard.properties.map((p) => p.name).filter((name) => name !== "N")).toEqual([
				"FN",
			]);
			expect(issues.map(({ severity, code, path }) => ({ severity, code, path }))).toEqual([
				{ severity: "info", code: "not-exported", path: "/created" },
				{ severity: "info", code: "not-exported", path: "/language" },
			]);
		}
	});

	test("caps the issues of a code", () => {
		const vendor = Object.fromEntries(
			Array.from({ length: 1500 }, (_, index) => [`example.com:p${index}`, index]),
		);
		const { issues } = jscontactToVCard(cardOf(vendor), { profile: "rfc" });
		expect(issues).toHaveLength(1001);
		expect(issues.at(-1)?.code).toBe("issues-truncated");
	});

	test.each([
		["a profile that is none", { profile: "universal" }],
		["a member of every object", { profile: "constructor" }],
		["__proto__", { profile: "__proto__" }],
		["no profile", {}],
		["an empty prodId", { profile: "rfc", prodId: "" }],
	])("throws a RangeError for options that make no sense: %s", (_what, options) => {
		expect(() => jscontactToVCard(cardOf(), options as ExportOptions)).toThrow(RangeError);
		// With no Card to write too: the options come from settings.
		expect(() => exportVCards([], options as ExportOptions)).toThrow(RangeError);
	});
});

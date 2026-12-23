import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Card, diffCardSets, parseCards } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { type ConvertIssue, exportVCards, importVCards } from "../../src/index.js";
import { pointers, said } from "../helpers/export.js";
import { fixtureRoot as root, vcardFixtures } from "../helpers/fixtures.js";

// The promise of a phone profile (docs/plan.md, "What the import read is written back"): an
// export of the phone, imported and written through its profile, imports as the same Cards.

const snapshots = fileURLToPath(new URL("./snapshots/", import.meta.url));

const PHONES = ["android", "apple"] as const;
type Phone = (typeof PHONES)[number];

/**
 * The fixtures whose exported file is a snapshot, reviewed line by line against what the phone
 * stores (docs/interop.md). An export found beside them and not committed has none.
 */
const REVIEWED: Record<Phone, string[]> = {
	android: [
		"android/cozy-android-full.vcf",
		"android/cozy-android-quotedprintable.vcf",
		"android/cozy-android.vcf",
		"android/cozy-contactA-android.vcf",
		"android/pixel7a-lineageos24-device-run.vcf",
	],
	apple: [
		"apple/cozy-apple.vcf",
		"apple/cozy-contactA-ios.vcf",
		"apple/cozy-ios-complex-types.vcf",
		"apple/cozy-ios-full.vcf",
	],
};

type Said = { severity: string; code: string; path: RegExp };

/** What Android does not read of its own export as it wrote it: said, and no loss of ours. */
const NOT_READ_BY_ANDROID: readonly Said[] = [
	// An X-QQ or X-NETMEETING account, which AOSP writes and does not read.
	{ severity: "warning", code: "export-altered", path: /^\/onlineServices\/[^/]+$/ },
	// A Work Mobile or a Work Pager number: AOSP writes both words, and shows one type for them.
	{
		severity: "warning",
		code: "export-altered",
		path: /^\/phones\/[^/]+\/(?:features\/mobile|contexts\/work)$/,
	},
];

/** What a phone does not read of its own export: no such thing is known of Apple. */
const NOT_READ: Record<Phone, readonly Said[]> = { android: NOT_READ_BY_ANDROID, apple: [] };

const isAllowed = (issue: ConvertIssue, allowed: readonly Said[]) =>
	allowed.some(
		({ severity, code, path }) =>
			issue.severity === severity && issue.code === code && path.test(issue.path ?? ""),
	);

/** A change to a card of a set, without its values. */
type Unsaid = { card: number; op: string; path: string };

/**
 * Cards written through a profile and read again: the same Cards, one for one, but under the
 * pointers the export said something of, and for `added`, the entries that come back as
 * others than were said to go. Returns the file and what was said.
 */
function writtenBack(cards: readonly Card[], profile: Phone, added: readonly Unsaid[] = []) {
	const { text, issues } = exportVCards(cards, { profile });
	const again = importVCards(text);
	// The file is one the reader takes without a word of its own.
	expect(again.issues.filter((issue) => issue.severity !== "info")).toEqual([]);
	const diff = diffCardSets(cards, again.cards, { ignore: [] });
	expect([diff.onlyA, diff.onlyB, diff.ambiguous]).toEqual([[], [], []]);
	expect(diff.pairs.map(({ a, b }) => [a, b])).toEqual(cards.map((_, index) => [index, index]));
	const unsaid = diff.pairs.flatMap(({ a, changes }) => {
		const ignore = pointers(issues, a);
		const isSaid = (path: string) =>
			ignore.some((pointer) => path === pointer || path.startsWith(`${pointer}/`));
		return changes
			.filter(({ path }) => !isSaid(path))
			.map(({ op, path }): Unsaid => ({ card: a, op, path }));
	});
	expect(unsaid).toEqual(added);
	// Written again, the Cards read back give the same file: nothing drifts from run to run.
	expect(exportVCards(again.cards, { profile }).text).toBe(text);
	return { text, issues };
}

describe.each(PHONES)("an export of the phone comes back through %s as the same Cards", (phone) => {
	const files = vcardFixtures.filter((file) => file.startsWith(`${phone}/`));

	test("the reviewed fixtures are there", () => {
		expect(REVIEWED[phone].filter((file) => !files.includes(file))).toEqual([]);
	});

	test.each(files)("%s", async (file) => {
		const { cards } = importVCards(readFileSync(`${root}${file}`));
		const { text, issues } = writtenBack(cards, phone);
		// Neither loss code, but for what the phone does not read of its own export.
		expect(said(issues.filter((issue) => !isAllowed(issue, NOT_READ[phone])))).toEqual([]);
		if (REVIEWED[phone].includes(file)) {
			await expect(text).toMatchFileSnapshot(`${snapshots}${file}`);
		}
	});
});

describe("an export of one phone through the profile of the other says what that one loses", () => {
	/** What an export says, one line an issue. */
	const lossesOf = (file: string, profile: Phone) => {
		const { cards } = importVCards(readFileSync(`${root}${file}`));
		const { text, issues } = exportVCards(cards, { profile });
		// The file is one the reader takes without a word of its own.
		expect(importVCards(text).issues.filter((issue) => issue.severity !== "info")).toEqual([]);
		return issues.map(
			({ severity, code, card, path }) => `${severity} ${code} ${card} ${path}`,
		);
	};

	test("the export of an Android phone through apple", () => {
		expect(lossesOf("android/cozy-android-full.vcf", "apple")).toEqual([]);
		expect(lossesOf("android/pixel7a-lineageos24-device-run.vcf", "apple")).toEqual([
			// A post office box, which Apple has no field for.
			"warning export-altered 5 /addresses/adr2/components",
			// The kinds of nickname Android has, and that Apple holds one nickname.
			"info not-exported 7 /nicknames/nick2/remileduc.github.io:kind",
			"info not-exported 7 /nicknames/nick3/remileduc.github.io:kind",
			"info not-exported 7 /nicknames/nick4/remileduc.github.io:kind",
			"info not-exported 7 /nicknames/nick5/remileduc.github.io:kind",
			"info not-exported 7 /nicknames/nick6/remileduc.github.io:kind",
			"info not-exported 7 /nicknames/nick6/remileduc.github.io:label",
			"warning export-altered 7 /nicknames/nick2",
			"warning export-altered 7 /nicknames/nick3",
			"warning export-altered 7 /nicknames/nick4",
			"warning export-altered 7 /nicknames/nick5",
			"warning export-altered 7 /nicknames/nick6",
			// A second note.
			"warning export-altered 13 /notes/note2",
		]);
	});

	test("the export of an iPhone through android", () => {
		const accounts = [4, 10, 11, 12, 13, 14, 15, 16, 17, 18];
		expect(lossesOf("apple/cozy-ios-full.vcf", "android")).toEqual([
			// A main number, which AOSP shows as a label, and a number that holds letters.
			"warning export-altered 0 /phones/tel5/features/main-number",
			"warning export-altered 0 /phones/tel5/number",
			// An email of type Other, which Android shows for no type.
			"info not-exported 0 /emails/email4/vCardParams/type",
			// The country of an address, and a label beside its type.
			"info not-exported 0 /addresses/adr1/countryCode",
			"info not-exported 0 /addresses/adr2/countryCode",
			"info not-exported 0 /addresses/adr3/countryCode",
			"warning export-altered 0 /addresses/adr4/remileduc.github.io:label",
			"info not-exported 0 /addresses/adr4/countryCode",
			// All a website says but its address.
			"info not-exported 0 /links/link1/pref",
			"info not-exported 0 /links/link2/contexts",
			"info not-exported 0 /links/link3/contexts",
			"info not-exported 0 /links/link5/label",
			// The accounts AOSP has no property for, every social profile among them, and
			// those whose address Apple writes its own way.
			`info not-exported 0 /onlineServices/os${accounts[0]}`,
			"warning export-altered 0 /onlineServices/os7",
			"warning export-altered 0 /onlineServices/os9",
			"warning export-altered 0 /onlineServices/os9",
			...accounts.slice(1).map((id) => `info not-exported 0 /onlineServices/os${id}`),
			// The preference of a date and of a relation: a row has no parameter.
			"info not-exported 0 /anniversaries/date2/vCardParams",
			"info not-exported 0 /relatedTo/Mother/vCardParams",
		]);
	});
});

describe("the file of the device run", () => {
	const file = readFileSync(`${root}jscontact/device-run.json`, "utf-8");
	const byCheck = JSON.parse(file) as Record<string, unknown>;
	const checks = Object.keys(byCheck);
	const made = parseCards(Object.values(byCheck));

	test("is made of valid Cards, one per check", () => {
		expect(made.issues).toEqual([]);
		expect(made.cards).toHaveLength(checks.length);
	});

	const issuesOf = (issues: readonly ConvertIssue[]) =>
		issues.map(
			({ severity, code, card = -1, path }) =>
				`${severity} ${code}, ${checks[card]}, ${path}`,
		);

	test("goes through apple with what an iPhone has no place for said", async () => {
		const birthday = checks.indexOf("Birthday (with and without year), anniversary");
		// The second birthday comes back as a date labelled Birthday: another entry.
		const added = [{ card: birthday, op: "add", path: "/anniversaries/date6" }];
		const { text, issues } = writtenBack(made.cards, "apple", added);
		const nicknames = "Nicknames (incl. maiden/short/initials)";
		expect(issuesOf(issues)).toEqual([
			"warning export-altered, Two values in one name component, /name/components",
			"warning export-altered, Emails, addresses with type and country, /addresses/adr2/components",
			...[2, 3, 4, 5, 6].map(
				(id) =>
					`info not-exported, ${nicknames}, /nicknames/nick${id}/remileduc.github.io:kind`,
			),
			`info not-exported, ${nicknames}, /nicknames/nick6/remileduc.github.io:label`,
			...[2, 3, 4, 5, 6].map(
				(id) => `warning export-altered, ${nicknames}, /nicknames/nick${id}`,
			),
			`warning export-altered, ${checks[birthday]}, /anniversaries/date5`,
			"warning export-altered, Notes, websites, /notes/note2",
			"warning export-altered, An extended address, /addresses/adr1/components",
		]);
		await expect(text).toMatchFileSnapshot(`${snapshots}apple/device-run.vcf`);
	});

	test("goes through android with nothing lost but what the phone has no place for", async () => {
		const { text, issues } = writtenBack(made.cards, "android");
		expect(
			issues.map(({ severity, code, card = -1, path }) => ({
				severity,
				code,
				check: checks[card],
				path,
			})),
		).toEqual([
			{
				severity: "warning",
				code: "export-altered",
				check: "Two values in one name component",
				path: "/name/components",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "Every phone with the right type and primary flag",
				path: "/phones/tel11/features/mobile",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "Every phone with the right type and primary flag",
				path: "/phones/tel12/contexts/work",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "Every phone with the right type and primary flag",
				path: "/phones/tel14/features/main-number",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "Every phone with the right type and primary flag",
				path: "/phones/tel16/contexts/private",
			},
			{
				severity: "info",
				code: "not-exported",
				check: "Emails, addresses with type and country",
				path: "/addresses/adr1/countryCode",
			},
			{
				severity: "info",
				code: "not-exported",
				check: "Emails, addresses with type and country",
				path: "/addresses/adr2/countryCode",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "IM accounts",
				path: "/onlineServices/os5",
			},
			{
				severity: "warning",
				code: "export-altered",
				check: "An extended address",
				path: "/addresses/adr1/components",
			},
		]);
		await expect(text).toMatchFileSnapshot(`${snapshots}android/device-run.vcf`);
	});
});

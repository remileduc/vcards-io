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

/**
 * The fixtures whose exported file is a snapshot, reviewed line by line against what AOSP
 * stores (docs/interop.md). An export found beside them and not committed has none.
 */
const REVIEWED = [
	"android/cozy-android-full.vcf",
	"android/cozy-android-quotedprintable.vcf",
	"android/cozy-android.vcf",
	"android/cozy-contactA-android.vcf",
	"android/pixel7a-lineageos24-device-run.vcf",
];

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

const isAllowed = (issue: ConvertIssue, allowed: readonly Said[]) =>
	allowed.some(
		({ severity, code, path }) =>
			issue.severity === severity && issue.code === code && path.test(issue.path ?? ""),
	);

/**
 * Cards written through a profile and read again: the same Cards, one for one, but under the
 * pointers the export said something of. Returns the file and what was said.
 */
function writtenBack(cards: readonly Card[], profile: "android") {
	const { text, issues } = exportVCards(cards, { profile });
	const again = importVCards(text);
	// The file is one the reader takes without a word of its own.
	expect(again.issues.filter((issue) => issue.severity !== "info")).toEqual([]);
	const diff = diffCardSets(cards, again.cards, { ignore: [] });
	expect([diff.onlyA, diff.onlyB, diff.ambiguous]).toEqual([[], [], []]);
	expect(diff.pairs.map(({ a, b }) => [a, b])).toEqual(cards.map((_, index) => [index, index]));
	for (const { a, changes } of diff.pairs) {
		const ignore = pointers(issues, a);
		const isSaid = (path: string) =>
			ignore.some((pointer) => path === pointer || path.startsWith(`${pointer}/`));
		expect(
			changes.filter(({ path }) => !isSaid(path)),
			`card ${a}`,
		).toEqual([]);
	}
	// Written again, the Cards read back give the same file: nothing drifts from run to run.
	expect(exportVCards(again.cards, { profile }).text).toBe(text);
	return { text, issues };
}

describe("an export of Android comes back through android as the same Cards", () => {
	const files = vcardFixtures.filter((file) => file.startsWith("android/"));

	test("the reviewed fixtures are there", () => {
		expect(REVIEWED.filter((file) => !files.includes(file))).toEqual([]);
	});

	test.each(files)("%s", async (file) => {
		const { cards } = importVCards(readFileSync(`${root}${file}`));
		const { text, issues } = writtenBack(cards, "android");
		// Neither loss code, but for what the phone does not read of its own export.
		expect(said(issues.filter((issue) => !isAllowed(issue, NOT_READ_BY_ANDROID)))).toEqual([]);
		if (REVIEWED.includes(file)) {
			await expect(text).toMatchFileSnapshot(`${snapshots}${file}`);
		}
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

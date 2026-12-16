import type { Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { type ExportProfile, exportVCards, importVCards } from "../../src/index.js";
import { cardOf, contentLines, said, written } from "../helpers/export.js";

const ALL: readonly ExportProfile[] = ["android", "apple", "rfc"];

/** The FN of a Card, the first line of every card, and what is said of its full name. */
function fullName(members: Partial<Card>, profile: ExportProfile) {
	const { lines, issues } = written(members, profile);
	return { line: lines[0], issues: said(issues).filter(({ path }) => path === "/name/full") };
}

const derived = { severity: "info", code: "export-altered", path: "/name/full" };

const JOHN: Card["name"] = {
	components: [
		{ kind: "surname", value: "Smith" },
		{ kind: "given", value: "John" },
		{ kind: "title", value: "Dr." },
	],
};

describe("FN", () => {
	test("is the full name of the Card, in every profile, without a word", () => {
		for (const profile of ALL) {
			expect(fullName({ name: { full: "Dr. John Q. Public, Esq." } }, profile)).toEqual({
				line: String.raw`FN:Dr. John Q. Public\, Esq.`,
				issues: [],
			});
		}
	});

	test("is the full name as held, even when the components would read otherwise", () => {
		for (const profile of ALL) {
			expect(fullName({ name: { ...JOHN, full: "Johnny" } }, profile).line).toBe("FN:Johnny");
		}
	});

	describe("without a full name, rfc derives one and says so in the file", () => {
		test("from the components, in reading order", () => {
			expect(fullName({ name: JOHN }, "rfc")).toEqual({
				line: "FN;DERIVED=TRUE:Dr. John Smith",
				issues: [],
			});
		});

		test("else from what a contact list would show", () => {
			const organizations = { org1: { name: "ABC, Inc." } };
			const phones = { tel1: { number: "+1 555 0100" } };
			expect(fullName({ organizations, phones }, "rfc").line).toBe(
				String.raw`FN;DERIVED=TRUE:ABC\, Inc.`,
			);
			expect(fullName({ phones }, "rfc").line).toBe("FN;DERIVED=TRUE:+1 555 0100");
			expect(fullName({}, "rfc").line).toBe("FN;DERIVED=TRUE:(no name)");
		});
	});

	describe("without a full name, android derives one from the components and nothing else", () => {
		test("which is said: 3.0 has no DERIVED, and the file reads back with a full name", () => {
			const { line, issues } = fullName({ name: JOHN }, "android");
			expect(line).toBe("FN:Dr. John Smith");
			expect(issues).toEqual([derived]);
		});

		test("a contact of no name gets an empty FN, not its organization or its number", () => {
			const members: Partial<Card> = {
				organizations: { org1: { name: "ABC, Inc." } },
				nicknames: { nick1: { name: "Abby" } },
				phones: { tel1: { number: "+1 555 0100" } },
			};
			expect(fullName(members, "android")).toEqual({ line: "FN:", issues: [] });
			const blank: Card["name"] = { components: [{ kind: "given", value: "  " }] };
			expect(fullName({ ...members, name: blank }, "android").line).toBe("FN:");
		});
	});

	describe("without a full name, apple derives one from what names the contact", () => {
		test("the components first, and it is said", () => {
			expect(fullName({ name: JOHN }, "apple")).toEqual({
				line: "FN:Dr. John Smith",
				issues: [derived],
			});
		});

		test("else a nickname, the organization, a job title: never a number", () => {
			const phones = { tel1: { number: "+1 555 0100" } };
			const titles = { title1: { name: "Director" } };
			const organizations = { org1: { name: "ABC, Inc." } };
			const nicknames = { nick1: { name: "Abby" } };
			expect(fullName({ phones, titles, organizations, nicknames }, "apple").line).toBe(
				"FN:Abby",
			);
			expect(fullName({ phones, titles, organizations }, "apple")).toEqual({
				line: String.raw`FN:ABC\, Inc.`,
				issues: [derived],
			});
			expect(fullName({ phones, titles }, "apple").line).toBe("FN:Director");
			expect(fullName({ phones }, "apple")).toEqual({ line: "FN:", issues: [] });
		});
	});

	test("an empty full name is none: said, and one is derived as without", () => {
		const empty = { severity: "info", code: "not-exported", path: "/name/full" };
		expect(fullName({ name: { ...JOHN, full: "" } }, "rfc")).toEqual({
			line: "FN;DERIVED=TRUE:Dr. John Smith",
			issues: [empty],
		});
		expect(fullName({ name: { ...JOHN, full: "" } }, "android")).toEqual({
			line: "FN:Dr. John Smith",
			issues: [empty, derived],
		});
	});

	test("the type a Name states of itself is no data: nothing is said of it", () => {
		for (const profile of ALL) {
			const { lines, issues } = written({ name: { "@type": "Name", full: "A" } }, profile);
			expect(lines).toEqual(["FN:A"]);
			expect(issues).toEqual([]);
		}
	});

	describe("the empty FN of a phone, which the import keeps in vCardProps", () => {
		const kept: Partial<Card> = {
			phones: { tel1: { number: "1" } },
			vCardProps: [["fn", {}, "text", ""]],
		};

		test("is written once: the profile writes it, and not the kept one a second time", () => {
			for (const profile of ["android", "apple"] as const) {
				expect(written(kept, profile).lines).toEqual(["FN:"]);
			}
		});

		test("so a file written and read again is written the same, however many times", () => {
			let text = exportVCards([cardOf({ uid: "urn:uuid:1" })], { profile: "android" }).text;
			for (let cycle = 0; cycle < 3; cycle++) {
				const again = exportVCards(importVCards(text).cards, { profile: "android" }).text;
				expect(again).toBe(text);
				text = again;
			}
			expect(contentLines(text)).toEqual(["FN:", "UID:urn:uuid:1"]);
		});

		test("stays beside the FN of a contact that has a name, or one derived by rfc", () => {
			const named = { ...kept, name: { full: "Jane" } };
			expect(written(named, "android").lines).toEqual(["FN:Jane", "FN:"]);
			expect(written(kept, "rfc").lines).toEqual(["FN;DERIVED=TRUE:1", "FN:"]);
		});

		test("one alone stands for the one the profile wrote: a second kept one is written", () => {
			const twice = { vCardProps: [...(kept.vCardProps ?? []), ...(kept.vCardProps ?? [])] };
			expect(written(twice, "apple").lines).toEqual(["FN:", "FN:"]);
		});
	});

	test("a full name of spaces is one, written as held", () => {
		expect(fullName({ name: { full: " " } }, "rfc").line).toBe("FN: ");
	});

	test("the message of a derived FN quotes it", () => {
		const [issue] = written({ name: JOHN }, "apple").issues.filter(
			({ code }) => code === "export-altered",
		);
		expect(issue?.message).toBe(
			'FN is made of the rest of the Card, "Dr. John Smith": the file reads back with it as the full name',
		);
	});
});

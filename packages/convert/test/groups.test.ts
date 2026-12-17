import { VENDOR_LABEL } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { CARD, cardOf } from "./helpers/fixtures.js";

const GROUP = { vCardParams: { group: "item1" } };

describe("the group of a converted property", () => {
	test("is not kept when no other property shares it", () => {
		expect(cardOf("item1.TEL:1", "item2.EMAIL:a@b.example", "TEL:2")).toEqual({
			...CARD,
			emails: { email1: { address: "a@b.example" } },
			phones: { tel1: { number: "1" }, tel2: { number: "2" } },
		});
	});

	test("is not kept for a property that says it is derived, which is not read at all", () => {
		// Neither as one more of the group, nor as the label that would make two of them.
		expect(cardOf("item1.TEL:1", "item1.NOTE;DERIVED=TRUE:a").phones).toEqual({
			tel1: { number: "1" },
		});
		const labelled = cardOf(
			"item1.TEL:1",
			"item1.X-ABLabel:Boat",
			"item1.X-FOO;DERIVED=TRUE:a",
		);
		expect(labelled.phones).toEqual({ tel1: { number: "1", label: "Boat" } });
	});

	test("is kept on each object when two converted properties share it", () => {
		expect(cardOf("item1.TEL:1", "item1.NOTE:Not after 9 pm", "item2.TEL:2")).toEqual({
			...CARD,
			notes: { note1: { note: "Not after 9 pm", ...GROUP } },
			phones: { tel1: { number: "1", ...GROUP }, tel2: { number: "2" } },
		});
	});

	test("is kept when the other property is in vCardProps, after the other parameters", () => {
		expect(cardOf("ITEM1.TEL;X-A=1:1", "item1.X-FOO:bar")).toEqual({
			...CARD,
			phones: { tel1: { number: "1", vCardParams: { "x-a": "1", group: "item1" } } },
			vCardProps: [["x-foo", { group: "item1" }, "unknown", "bar"]],
		});
		const [phone] = Object.values(cardOf("item1.TEL;X-A=1:1", "item1.X-FOO:bar").phones ?? {});
		expect(Object.keys(phone?.vCardParams ?? {})).toEqual(["x-a", "group"]);
	});

	test("counts a property once, however many objects it makes", () => {
		expect(cardOf("item1.NICKNAME:Bob,Bobby").nicknames).toEqual({
			nick1: { name: "Bob" },
			nick2: { name: "Bobby" },
		});
		expect(cardOf("item1.NICKNAME:Bob,Bobby", "item1.TEL:1").nicknames).toEqual({
			nick1: { name: "Bob", ...GROUP },
			nick2: { name: "Bobby", ...GROUP },
		});
	});

	test("does not count a property that left nothing to tie to", () => {
		// A value of the Card, a derived property and a stray END.
		for (const other of ["item1.UID:a", "item1.X-FOO;DERIVED=TRUE:1", "item1.END:"]) {
			expect(cardOf("item1.TEL:1", other).phones, other).toEqual({ tel1: { number: "1" } });
		}
	});

	test("is no bar to two RELATED making one Relation when the second is alone in its own", () => {
		const lines = [
			"item1.RELATED;TYPE=spouse;VALUE=text:Alex",
			"item1.X-ABLABEL:Wife",
			"item2.RELATED;TYPE=child;VALUE=text:Alex",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			relatedTo: {
				Alex: { relation: { spouse: true, child: true }, [VENDOR_LABEL]: "Wife" },
			},
		});
	});

	test("keeps a second RELATED to the same value as it is when it ties it to another", () => {
		const lines = [
			"item1.RELATED;TYPE=spouse;VALUE=text:Alex",
			"item1.X-ABLABEL:Wife",
			"item2.RELATED;TYPE=child;VALUE=text:Alex",
			"item2.X-ABLABEL:Kid",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			relatedTo: { Alex: { relation: { spouse: true }, [VENDOR_LABEL]: "Wife" } },
			vCardProps: [
				["related", { type: "child", group: "item2" }, "text", "Alex"],
				["x-ablabel", { group: "item2" }, "text", "Kid"],
			],
		});
	});

	test("is kept on SpeakToAs and on a Relation as on an entry", () => {
		const card = cardOf("item1.GRAMGENDER:neuter", "item1.RELATED:urn:uuid:1", "item1.X-FOO:1");
		expect(card.speakToAs).toEqual({ grammaticalGender: "neuter", ...GROUP });
		expect(card.relatedTo).toEqual({ "urn:uuid:1": GROUP });
	});
});

describe("a title and the organization of its group", () => {
	test("are linked, whichever comes first, and the link says all the group did", () => {
		const titles = {
			title1: { name: "Project Leader", kind: "role", organizationId: "org2" },
			title2: { name: "Research Scientist", kind: "title", organizationId: "org2" },
			title3: { name: "Volunteer", kind: "title" },
		};
		const lines = [
			"g.ROLE:Project Leader",
			"ORG:Other",
			"g.ORG:ABC",
			"G.TITLE:Research Scientist",
		];
		expect(cardOf(...lines, "TITLE:Volunteer")).toEqual({
			...CARD,
			organizations: { org1: { name: "Other" }, org2: { name: "ABC" } },
			titles,
		});
	});

	test("are not linked when the group has two organizations, and the group is kept", () => {
		const group = { vCardParams: { group: "g" } };
		expect(cardOf("g.TITLE:Boss", "g.ORG:A", "g.ORG:B")).toEqual({
			...CARD,
			organizations: { org1: { name: "A", ...group }, org2: { name: "B", ...group } },
			titles: { title1: { name: "Boss", kind: "title", ...group } },
		});
	});

	test("keep the group as well when it ties them to something else", () => {
		const group = { vCardParams: { group: "g" } };
		expect(cardOf("g.TITLE:Boss", "g.ORG:A", "g.TEL:1")).toEqual({
			...CARD,
			organizations: { org1: { name: "A", ...group } },
			phones: { tel1: { number: "1", ...group } },
			titles: { title1: { name: "Boss", kind: "title", organizationId: "org1", ...group } },
		});
	});

	test("a title is not linked to an organization its handler did not read", () => {
		expect(cardOf("g.TITLE:Boss", "g.ORG:")).toEqual({
			...CARD,
			titles: { title1: { name: "Boss", kind: "title", vCardParams: { group: "g" } } },
			vCardProps: [["org", { group: "g" }, "text", [""]]],
		});
	});

	test("an organization alone in its group keeps nothing of it", () => {
		expect(cardOf("g.ORG:A").organizations).toEqual({ org1: { name: "A" } });
	});
});

describe("a title and the only organization of a card that links none by a group", () => {
	test("are linked as a phone has them, a role too, wherever the organization stands", () => {
		expect(cardOf("ROLE:Skipper", "ORG:ACME;Boats", "TITLE:Captain")).toEqual({
			...CARD,
			organizations: { org1: { name: "ACME", units: [{ name: "Boats" }] } },
			titles: {
				title1: { name: "Skipper", kind: "role", organizationId: "org1" },
				title2: { name: "Captain", kind: "title", organizationId: "org1" },
			},
		});
	});

	test("are linked across groups that say nothing of the two", () => {
		const { titles } = cardOf("a.TITLE:Captain", "a.X-ABLabel:Boat", "b.ORG:ACME", "b.TEL:1");
		expect(titles).toMatchObject({ title1: { name: "Captain", organizationId: "org1" } });
	});

	test("are not linked when the card holds two organizations", () => {
		expect(cardOf("ORG:A", "ORG:B", "TITLE:Captain").titles).toEqual({
			title1: { name: "Captain", kind: "title" },
		});
	});

	test("are not linked when a group links another title: the card says which ones are", () => {
		expect(cardOf("TITLE:Volunteer", "g.TITLE:Captain", "g.ORG:ACME").titles).toEqual({
			title1: { name: "Volunteer", kind: "title" },
			title2: { name: "Captain", kind: "title", organizationId: "org1" },
		});
	});

	test("are not linked when the card holds two titles: a row of a phone holds one", () => {
		// Android writes a row that has a title only as an empty ORG and its TITLE.
		expect(cardOf("ORG:A", "TITLE:a", "ORG:", "TITLE:b").titles).toEqual({
			title1: { name: "a", kind: "title" },
			title2: { name: "b", kind: "title" },
		});
	});

	test("count the organizations that are read, not those kept as written", () => {
		const lines = [
			"ORG;ALTID=1:ACME",
			"ORG;ALTID=1;LANGUAGE=fr:ACME SA",
			"ORG:",
			"TITLE:Captain",
		];
		const card = cardOf(...lines);
		expect(card.vCardProps).toHaveLength(2);
		expect(card.titles).toEqual({
			title1: { name: "Captain", kind: "title", organizationId: "org1" },
		});
		expect(cardOf("ORG:", "TITLE:Captain").titles).toEqual({
			title1: { name: "Captain", kind: "title" },
		});
	});
});

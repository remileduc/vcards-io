import type { Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { exportVCards, importVCards } from "../../src/index.js";
import { cardOf, expectRoundTrip, said, written } from "../helpers/export.js";
import { vcard } from "../helpers/fixtures.js";

function rfc(members: Partial<Card>) {
	const { lines, issues } = written(members, "rfc");
	return { lines: lines.slice(1), issues: said(issues) };
}

const info = (code: string, path: string) => ({ severity: "info", code, path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });

describe("labels", () => {
	test("each labelled entry has a group of its own, which no group of the Card is", () => {
		const members: Partial<Card> = {
			phones: { p1: { number: "1", label: "Boat" }, p2: { number: "2", label: "Boat" } },
			emails: { e1: { address: "a@b.example", vCardParams: { group: "item2" } } },
			vCardProps: [["x-a", { group: "item1" }, "text", "b"]],
		};
		expect(rfc(members).lines).toEqual([
			"item3.TEL:1",
			"item3.X-ABLABEL:Boat",
			"item4.TEL:2",
			"item4.X-ABLABEL:Boat",
			"item2.EMAIL:a@b.example",
			"item1.X-A;VALUE=text:b",
		]);
	});

	test("a label the import would read otherwise, or not at all, is left out and said", () => {
		const phones = {
			p1: { number: "1", label: "" },
			p2: { number: "2", label: "  " },
			p3: { number: "3", label: "_$!<Home>!$_" },
			p4: { number: "4", label: "x".repeat(100_001) },
		};
		expect(rfc({ phones })).toEqual({
			lines: ["TEL:1", "TEL:2", "TEL:3", "TEL:4"],
			issues: [
				info("not-exported", "/phones/p1/label"),
				refused("/phones/p2/label"),
				refused("/phones/p3/label"),
				refused("/phones/p4/label"),
			],
		});
	});

	test("a label Apple's form holds no word of is a text like another", () => {
		const phones = { p1: { number: "1", label: "_$!<>!$_" } };
		expect(rfc({ phones })).toEqual({
			lines: ["item1.TEL:1", "item1.X-ABLABEL:_$!<>!$_"],
			issues: [],
		});
		expectRoundTrip([cardOf({ phones })]);
	});

	test("a line the writer leaves out takes its label with it", () => {
		const links = { l1: { uri: "https://a.example/\nX-FORGED:1", label: "Blog" } };
		const { lines, issues } = written({ links }, "rfc");
		expect(lines).toHaveLength(1);
		expect(said(issues)).toEqual([
			{ severity: "error", code: "property-not-written", path: "/links/l1" },
		]);
	});

	test("and leaves it to the next line of its group that is written", () => {
		const phones = {
			p1: { number: "1", label: "Boat", vCardParams: { group: "g", type: "a,b" } },
			p2: { number: "2", label: "Boat", vCardParams: { group: "g" } },
		};
		expect(rfc({ phones })).toEqual({
			lines: ["g.TEL:2", "g.X-ABLABEL:Boat"],
			issues: [{ severity: "error", code: "property-not-written", path: "/phones/p1" }],
		});
	});

	test("the entries of one group that hold one label share its X-ABLabel", () => {
		const group = { group: "g" };
		const members: Partial<Card> = {
			phones: { p1: { number: "1", label: "Boat", vCardParams: group } },
			emails: { e1: { address: "a@b.example", label: "Boat", vCardParams: group } },
		};
		expect(rfc(members)).toEqual({
			lines: ["g.TEL:1", "g.X-ABLABEL:Boat", "g.EMAIL:a@b.example"],
			issues: [],
		});
		expectRoundTrip([cardOf(members)]);
	});

	test("an entry leaves a group whose label would be that of more than it: the label is kept", () => {
		const group = { group: "g" };
		const members: Partial<Card> = {
			phones: { p1: { number: "1", label: "Boat", vCardParams: group } },
			emails: { e1: { address: "a@b.example", vCardParams: group } },
			organizations: { o1: { name: "ACME", vCardParams: group } },
		};
		expect(rfc(members)).toEqual({
			lines: ["g.ORG:ACME", "item1.TEL:1", "item1.X-ABLABEL:Boat", "g.EMAIL:a@b.example"],
			issues: [info("not-exported", "/phones/p1/vCardParams/group")],
		});
	});

	test("nor does it stay in a group that holds a property kept as it came", () => {
		const members: Partial<Card> = {
			phones: { p1: { number: "1", label: "Boat", vCardParams: { group: "g" } } },
			vCardProps: [["x-a", { group: "g" }, "text", "b"]],
		};
		expect(rfc(members)).toEqual({
			lines: ["item1.TEL:1", "item1.X-ABLABEL:Boat", "g.X-A;VALUE=text:b"],
			issues: [info("not-exported", "/phones/p1/vCardParams/group")],
		});
	});

	test("a word of TYPE Android would write for a label reads back as one, when the entry has none", () => {
		const vCardParams = { type: ["msg", "x-boat"] };
		const phones = {
			p1: { number: "1", vCardParams },
			p2: { number: "2", label: "L", vCardParams },
		};
		expect(rfc({ phones })).toEqual({
			lines: ["TEL;TYPE=msg,x-boat:1", "item1.TEL;TYPE=msg,x-boat:2", "item1.X-ABLABEL:L"],
			issues: [info("export-altered", "/phones/p1")],
		});
		// An organization holds no label: the word stays a word.
		const organizations = { o1: { name: "A", vCardParams } };
		expect(rfc({ organizations }).issues).toEqual([]);
		// Nor is it read in a group that has an X-ABLabel, though that one is read by nobody.
		const grouped = { type: "x-boat", group: "g" };
		const tied: Partial<Card> = {
			phones: { p1: { number: "1", vCardParams: grouped } },
			notes: { n1: { note: "n", vCardParams: { group: "g" } } },
			vCardProps: [["x-ablabel", { group: "g" }, "text", "Ship"]],
		};
		expect(rfc(tied).issues).toEqual([]);
		expectRoundTrip([cardOf(tied)]);
	});
});

describe("a label that is a word of Apple's own list", () => {
	const WORD = "remileduc.github.io:builtinLabel";
	const SCHOOL = { label: "School", [WORD]: "School" };

	test("is written in Apple's form, and comes back as the word and what it is", () => {
		const members: Partial<Card> = {
			phones: { p1: { number: "1", ...SCHOOL } },
			relatedTo: { Ann: { "remileduc.github.io:label": "Daughter", [WORD]: "Daughter" } },
		};
		expect(rfc(members)).toEqual({
			lines: [
				"item1.TEL:1",
				"item1.X-ABLABEL:_$!<School>!$_",
				"item2.RELATED;VALUE=text:Ann",
				"item2.X-ABLABEL:_$!<Daughter>!$_",
			],
			issues: [],
		});
		expectRoundTrip([cardOf(members)]);
	});

	test("says so of the label it equals: one typed over it since is a label like another", () => {
		const phones = {
			p1: { number: "1", label: "École", [WORD]: "School" },
			p2: { number: "2", [WORD]: "School" },
		};
		expect(rfc({ phones })).toEqual({
			lines: ["item1.TEL:1", "item1.X-ABLABEL:École", "TEL:2"],
			issues: [
				info("not-exported", `/phones/p1/${WORD}`),
				info("not-exported", `/phones/p2/${WORD}`),
			],
		});
	});

	test("the group two entries kept for one such label is written back with it", () => {
		const grouped = { ...SCHOOL, vCardParams: { group: "item7" } };
		const members: Partial<Card> = {
			phones: { p1: { number: "1", ...grouped } },
			emails: { e1: { address: "a@b.example", ...grouped } },
		};
		expect(rfc(members)).toEqual({
			lines: ["item7.TEL:1", "item7.X-ABLABEL:_$!<School>!$_", "item7.EMAIL:a@b.example"],
			issues: [],
		});
		expectRoundTrip([cardOf(members)]);
		// One of the two typed the same word: two labels, and a group of its own for each.
		const typed = { address: "a@b.example", label: "School", vCardParams: { group: "item7" } };
		expect(rfc({ ...members, emails: { e1: typed } })).toEqual({
			lines: [
				"item8.TEL:1",
				"item8.X-ABLABEL:_$!<School>!$_",
				"item9.EMAIL:a@b.example",
				"item9.X-ABLABEL:School",
			],
			issues: [
				info("not-exported", "/phones/p1/vCardParams/group"),
				info("not-exported", "/emails/e1/vCardParams/group"),
			],
		});
	});

	test("a group kept for one typed label stays one, whatever word an entry holds beside it", () => {
		const grouped = { label: "School", vCardParams: { group: "item7" } };
		const members: Partial<Card> = {
			phones: { p1: { number: "1", ...grouped, [WORD]: "Work" } },
			emails: { e1: { address: "a@b.example", ...grouped } },
		};
		expect(rfc(members).lines).toEqual([
			"item7.TEL:1",
			"item7.X-ABLABEL:School",
			"item7.EMAIL:a@b.example",
		]);
	});

	test("a word the form cannot give back is written as a text, the word having no place", () => {
		const phones = { p1: { number: "1", label: "a\nb", [WORD]: "a\nb" } };
		expect(rfc({ phones })).toEqual({
			lines: ["item1.TEL:1", "item1.X-ABLABEL:a\\nb"],
			issues: [info("not-exported", `/phones/p1/${WORD}`)],
		});
	});

	test("the form is what the import measures and reads: a long word, a word in Apple's form", () => {
		// With the eight characters of the form, over what the import reads as a label.
		const long = "x".repeat(99_995);
		const nested = "_$!<Son>!$_";
		const phones = {
			p1: { number: "1", label: long, [WORD]: long },
			p2: { number: "2", label: nested, [WORD]: nested },
		};
		const { lines, issues } = rfc({ phones });
		expect(lines).toEqual(["TEL:1", "item1.TEL:2", "item1.X-ABLABEL:_$!<_$!<Son>!$_>!$_"]);
		expect(issues).toEqual([
			refused("/phones/p1/label"),
			info("not-exported", `/phones/p1/${WORD}`),
		]);
		expectRoundTrip([cardOf({ phones: { p2: phones.p2 } })]);
	});

	test("the label of an IMPP in Apple's form is no text that says its service again", () => {
		const os1 = {
			vCardName: "impp",
			service: "Jabber",
			uri: "xmpp:u",
			label: "Jabber",
		} as const;
		const members: Partial<Card> = { onlineServices: { os1: { ...os1, [WORD]: "Jabber" } } };
		expect(rfc(members)).toEqual({
			lines: ["item1.IMPP;SERVICE-TYPE=Jabber:xmpp:u", "item1.X-ABLABEL:_$!<Jabber>!$_"],
			issues: [],
		});
		expectRoundTrip([cardOf(members)]);
	});
});

describe("groups", () => {
	test("a group that ties two properties is written back, and comes back", () => {
		const group = { group: "work" };
		const members: Partial<Card> = {
			phones: { p1: { number: "1", vCardParams: group } },
			emails: { e1: { address: "a@b.example", vCardParams: group } },
		};
		expect(rfc(members)).toEqual({
			lines: ["work.TEL:1", "work.EMAIL:a@b.example"],
			issues: [],
		});
	});

	test("nor does the label an entry is written with count as one more of its group", () => {
		const phones = { p1: { number: "1", label: "Boat", vCardParams: { group: "g" } } };
		expect(rfc({ phones })).toEqual({
			lines: ["g.TEL:1", "g.X-ABLABEL:Boat"],
			issues: [info("not-exported", "/phones/p1/vCardParams/group")],
		});
	});

	test("a group of one property ties nothing: the import keeps no name of it, which is said", () => {
		const phones = { p1: { number: "1", vCardParams: { group: "alone" } } };
		expect(rfc({ phones })).toEqual({
			lines: ["alone.TEL:1"],
			issues: [info("not-exported", "/phones/p1/vCardParams/group")],
		});
	});

	test("a property kept as it came keeps its group, alone or not", () => {
		const vCardProps: Card["vCardProps"] = [["x-a", { group: "alone" }, "text", "b"]];
		expect(rfc({ vCardProps })).toEqual({ lines: ["alone.X-A;VALUE=text:b"], issues: [] });
	});

	test("a group of an organization and its titles is said by their link, and by nothing else", () => {
		const group = { group: "g" };
		const members: Partial<Card> = {
			organizations: { o1: { name: "ACME", vCardParams: group } },
			titles: {
				t1: { name: "Captain", kind: "title", organizationId: "o1", vCardParams: group },
			},
		};
		expect(rfc(members)).toEqual({
			lines: ["g.ORG:ACME", "g.TITLE:Captain"],
			issues: [
				info("not-exported", "/organizations/o1/vCardParams/group"),
				info("not-exported", "/titles/t1/vCardParams/group"),
			],
		});
	});

	test("a title takes the group of its organization, with what else that group holds", () => {
		const members: Partial<Card> = {
			organizations: { o1: { name: "ACME", vCardParams: { group: "g" } } },
			titles: { t1: { name: "Captain", kind: "title", organizationId: "o1" } },
			vCardProps: [["x-a", { group: "g" }, "text", "b"]],
		};
		expect(rfc(members)).toEqual({
			lines: ["g.ORG:ACME", "g.TITLE:Captain", "g.X-A;VALUE=text:b"],
			issues: [info("export-altered", "/titles/t1")],
		});
	});

	test("a title that kept a group of its own stays in it, and the import links it as a phone's", () => {
		const members: Partial<Card> = {
			organizations: { o1: { name: "ACME" } },
			titles: {
				t1: {
					name: "Mate",
					kind: "role",
					organizationId: "o1",
					vCardParams: { group: "h" },
				},
			},
			phones: { p1: { number: "1", vCardParams: { group: "h" } } },
		};
		expect(rfc(members)).toEqual({ lines: ["ORG:ACME", "h.ROLE:Mate", "h.TEL:1"], issues: [] });
		expectRoundTrip([cardOf(members)]);
	});

	test("which the import does not do beside a title a group links: the link is then said lost", () => {
		const members: Partial<Card> = {
			organizations: { o1: { name: "ACME" } },
			titles: {
				t1: { name: "Captain", kind: "title", organizationId: "o1" },
				t2: {
					name: "Mate",
					kind: "role",
					organizationId: "o1",
					vCardParams: { group: "h" },
				},
			},
			phones: { p1: { number: "1", vCardParams: { group: "h" } } },
		};
		expect(rfc(members)).toEqual({
			lines: ["item1.ORG:ACME", "item1.TITLE:Captain", "h.ROLE:Mate", "h.TEL:1"],
			issues: [info("not-exported", "/titles/t2/organizationId")],
		});
		expectRoundTrip([cardOf(members)]);
	});

	test("a second RELATED kept for a group that ties nothing now is read with the first: said", () => {
		// `item1.FN` tied it in the file, and a value of the Card keeps no group.
		const { cards } = importVCards(
			vcard("item1.FN:A", "RELATED;VALUE=text:Alex", "item1.RELATED;VALUE=text:Alex"),
		);
		expect(cards[0]?.vCardProps).toEqual([["related", { group: "item1" }, "text", "Alex"]]);
		const { issues } = exportVCards(cards, { profile: "rfc" });
		// Said of the entry, which goes, and of the relation, which takes the kinds it has.
		expect(said(issues)).toEqual([
			info("export-altered", "/vCardProps/0"),
			info("export-altered", "/relatedTo/Alex"),
		]);
		expectRoundTrip(cards);
	});

	test("a second RELATED that says more than its kinds is kept again: nothing is said", () => {
		const { cards } = importVCards(
			vcard("item1.FN:A", "RELATED;VALUE=text:Alex", "item1.RELATED;VALUE=text;PREF=1:Alex"),
		);
		const kept = [["related", { group: "item1", pref: "1" }, "text", "Alex"]];
		expect(cards[0]?.vCardProps).toEqual(kept);
		const { text, issues } = exportVCards(cards, { profile: "rfc" });
		expect(said(issues)).toEqual([]);
		expect(importVCards(text).cards[0]?.vCardProps).toEqual(kept);
	});

	test("a kept line the writer leaves out ties nothing either", () => {
		const members: Partial<Card> = {
			phones: { p1: { number: "1", vCardParams: { group: "g" } } },
			vCardProps: [["begin", { group: "g" }, "unknown", "x"]],
		};
		const { issues } = written(members, "rfc");
		expect(said(issues)).toEqual([
			info("not-exported", "/phones/p1/vCardParams/group"),
			{ severity: "error", code: "property-not-written", path: "/vCardProps/0" },
		]);
	});
});

describe("ALTID", () => {
	test("is written back with the parameters an entry kept, as the base of its set", () => {
		const text = vcard(
			"FN:A",
			"TITLE;ALTID=1;LANGUAGE=en:Boss",
			"TITLE;ALTID=1;LANGUAGE=fr:Patron",
		);
		const { cards } = importVCards(text);
		const exported = exportVCards(cards, { profile: "rfc" });
		expect(exported.text).toContain("TITLE;ALTID=1;LANGUAGE=en:Boss\r\n");
		expect(exported.text).toContain("TITLE;ALTID=1;LANGUAGE=fr:Patron\r\n");
		expect(exported.issues).toEqual([]);
		expect(importVCards(exported.text).cards).toEqual(cards);
	});

	test("two entries that kept one ALTID are not written as one set: the second loses it", () => {
		// One NICKNAME line of two names makes two Nicknames, each with the parameters of the line.
		const { cards } = importVCards(vcard("FN:A", "NICKNAME;ALTID=1:Bob,Rob"));
		const exported = exportVCards(cards, { profile: "rfc" });
		expect(exported.text).toContain("NICKNAME;ALTID=1:Bob\r\nNICKNAME:Rob\r\n");
		expect(said(exported.issues)).toEqual([
			info("not-exported", "/nicknames/nick2/vCardParams/altid"),
		]);
	});
});

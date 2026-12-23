import {
	ANNIVERSARY_OTHER,
	NICKNAME_KIND,
	VENDOR_LABEL,
	VENDOR_PREFIX,
	VENDOR_RELATIONS,
} from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { importVCards } from "../src/index.js";
import { CARD, cardOf, vcard } from "./helpers/fixtures.js";

const GROUP = { vCardParams: { group: "item1" } };

/** One 2.1 card as Android writes it: an AOSP row is `X-ANDROID-CUSTOM:<mime>;data1;...;data15`. */
function android(...rows: [mime: string, ...data: string[]][]) {
	const lines = rows.map(([mime, ...data]) => {
		const slots = [...data, ...Array<string>(15 - data.length).fill("")];
		return `X-ANDROID-CUSTOM:vnd.android.cursor.item/${mime};${slots.join(";")}`;
	});
	const text = ["BEGIN:VCARD", "VERSION:2.1", "FN:A", ...lines, "END:VCARD", ""].join("\r\n");
	const { cards, issues } = importVCards(text);
	expect(issues.filter((issue) => issue.severity !== "info")).toEqual([]);
	const { name: _name, ...card } = cards[0] ?? {};
	return card;
}

describe("X-ABLabel", () => {
	test("is the label of the object its group made, and the group says nothing more", () => {
		const lines = [
			"item1.TEL:1",
			"item1.X-ABLabel:Boat",
			"item2.EMAIL:a@b.example",
			"item2.X-ABLabel:Club",
			"item3.IMPP:xmpp:a@b.example",
			"item3.X-ABLabel:Chat",
			"item4.URL:https://b.example",
			"item4.X-ABLabel:Blog",
			"item5.CALADRURI:mailto:a@b.example",
			"item5.X-ABLabel:Desk",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			phones: { tel1: { number: "1", label: "Boat" } },
			emails: { email1: { address: "a@b.example", label: "Club" } },
			onlineServices: { os1: { uri: "xmpp:a@b.example", vCardName: "impp", label: "Chat" } },
			links: { link1: { uri: "https://b.example", label: "Blog" } },
			schedulingAddresses: { sched1: { uri: "mailto:a@b.example", label: "Desk" } },
		});
	});

	test("is the vendor label where RFC 9553 has none", () => {
		const lines = [
			"item1.ADR:;;1 Main St;;;;",
			"item1.X-ABLabel:Chalet",
			"item2.BDAY:19900101",
			"item2.X-ABLabel:Official",
			"item3.NICKNAME:Bob,Bobby",
			"item3.X-ABLabel:School",
			"item4.RELATED;VALUE=text:Alex",
			"item4.X-ABLabel:Godfather",
		];
		const card = cardOf(...lines);
		expect(card.addresses).toMatchObject({ adr1: { [VENDOR_LABEL]: "Chalet" } });
		expect(card.anniversaries).toMatchObject({ date1: { [VENDOR_LABEL]: "Official" } });
		expect(card.nicknames).toEqual({
			nick1: { name: "Bob", [VENDOR_LABEL]: "School" },
			nick2: { name: "Bobby", [VENDOR_LABEL]: "School" },
		});
		expect(card.relatedTo).toEqual({ Alex: { [VENDOR_LABEL]: "Godfather" } });
		expect(card.vCardProps).toBeUndefined();
	});

	test.each([
		["CALURI:https://c.example", "calendars"],
		["KEY:https://k.example", "cryptoKeys"],
		["ORG-DIRECTORY:https://d.example", "directories"],
		["PHOTO:https://p.example/a.jpg", "media"],
		["HOBBY:Sailing", "personalInfo"],
	] as const)("is the label of what %s makes, as a word of TYPE is", (line, collection) => {
		const grouped = cardOf(`item1.${line}`, "item1.X-ABLabel:Boat");
		expect(Object.values(grouped[collection] ?? {})).toMatchObject([{ label: "Boat" }]);
		expect(grouped.vCardProps).toBeUndefined();
		const typed = cardOf(line.replace(":", ";TYPE=x-boat:"));
		expect(Object.values(typed[collection] ?? {})).toMatchObject([{ label: "boat" }]);
		expect(JSON.stringify(typed)).not.toContain("vCardParams");
	});

	test("may stand before its property, and leaves the other unmapped properties where they are", () => {
		expect(cardOf("X-A:1", "item1.X-ABLabel:Boat", "X-B:2", "item1.TEL:1")).toEqual({
			...CARD,
			phones: { tel1: { number: "1", label: "Boat" } },
			vCardProps: [
				["x-a", {}, "unknown", "1"],
				["x-b", {}, "unknown", "2"],
			],
		});
	});

	test("labels every object of its group, which stay tied by its name", () => {
		expect(cardOf("item1.TEL:1", "item1.EMAIL:a@b.example", "item1.X-ABLabel:Boat")).toEqual({
			...CARD,
			phones: { tel1: { number: "1", label: "Boat", ...GROUP } },
			emails: { email1: { address: "a@b.example", label: "Boat", ...GROUP } },
		});
	});

	test("reads one of Apple's own list the normaliser has no TYPE for as the word it shows, and keeps that it was one", () => {
		const school = { label: "School", "remileduc.github.io:builtinLabel": "School" };
		const card = cardOf("item1.EMAIL:a@b.example", "item1.X-ABLabel:_$!<School>!$_");
		expect(card.emails).toEqual({ email1: { address: "a@b.example", ...school } });
		// The same word as someone typed it is a label like another.
		const typed = cardOf("item1.EMAIL:a@b.example", "item1.X-ABLabel:School");
		expect(typed.emails).toEqual({ email1: { address: "a@b.example", label: "School" } });
	});

	test.each(["_$!<>!$_", "_$!< >!$_"])(
		"reads %j, a form of no word, as the text it is",
		(text) => {
			const card = cardOf("item1.EMAIL:a@b.example", `item1.X-ABLabel:${text}`);
			expect(card.emails).toEqual({ email1: { address: "a@b.example", label: text } });
		},
	);

	test("keeps the word on each object of the group, beside the label each kind of object has", () => {
		const word = (text: string) => ({ "remileduc.github.io:builtinLabel": text });
		const card = cardOf(
			"item1.X-ABRELATEDNAMES:Ann",
			"item1.X-ABLabel:_$!<Daughter>!$_",
			"item2.X-ABDATE:2020-01-02",
			"item2.X-ABLabel:_$!<Graduation>!$_",
			"item3.TEL:1",
			"item3.EMAIL:a@b.example",
			"item3.X-ABLabel:_$!<School>!$_",
		);
		expect(card.relatedTo).toEqual({
			Ann: { "remileduc.github.io:label": "Daughter", ...word("Daughter") },
		});
		expect(Object.values(card.anniversaries ?? {})).toEqual([
			{
				kind: "remileduc.github.io:other",
				date: { year: 2020, month: 1, day: 2 },
				"remileduc.github.io:label": "Graduation",
				...word("Graduation"),
			},
		]);
		const school = { label: "School", ...word("School"), vCardParams: { group: "item3" } };
		expect(card.phones).toEqual({ tel1: { number: "1", ...school } });
		expect(card.emails).toEqual({ email1: { address: "a@b.example", ...school } });
	});

	test.each([
		["an object that holds no label", "item1.ORG:ABC", "organizations"],
		["a Title", "item1.TITLE:Boss", "titles"],
		["a Note", "item1.NOTE:Not after 9 pm", "notes"],
	] as const)("stays as it is beside %s, tied by the group", (_what, line, collection) => {
		const card = cardOf(line, "item1.X-ABLabel:Boat");
		expect(Object.values(card[collection] ?? {})).toEqual([expect.objectContaining(GROUP)]);
		expect(card.vCardProps).toEqual([["x-ablabel", { group: "item1" }, "text", "Boat"]]);
	});

	test("is read by all the objects of its group or by none", () => {
		const kept = [["x-ablabel", { group: "item1" }, "text", "Boat"]];
		expect(cardOf("item1.TEL:1", "item1.NOTE:Late", "item1.X-ABLabel:Boat")).toEqual({
			...CARD,
			phones: { tel1: { number: "1", ...GROUP } },
			notes: { note1: { note: "Late", ...GROUP } },
			vCardProps: kept,
		});
		// A property kept as it is would lose its tie to the label.
		expect(cardOf("item1.TEL:1", "item1.X-ABLabel:Boat", "item1.X-FOO:1")).toEqual({
			...CARD,
			phones: { tel1: { number: "1", ...GROUP } },
			vCardProps: [...kept, ["x-foo", { group: "item1" }, "unknown", "1"]],
		});
		// The value of the Card has no label, and no group either.
		expect(cardOf("item1.UID:a", "item1.X-ABLabel:Boat")).toEqual({
			...CARD,
			uid: "a",
			vCardProps: kept,
		});
	});

	test("is not read with a parameter of its own, nor as one of two in a group", () => {
		const said = cardOf("item1.TEL:1", "item1.X-ABLabel;LANGUAGE=en:Boat");
		expect(said.phones).toEqual({ tel1: { number: "1", ...GROUP } });
		expect(said.vCardProps).toEqual([
			["x-ablabel", { language: "en", group: "item1" }, "text", "Boat"],
		]);
		const two = cardOf("item1.TEL:1", "item1.X-ABLabel:Boat", "item1.X-ABLabel:Ship");
		expect(two.phones).toEqual({ tel1: { number: "1", ...GROUP } });
		expect(two.vCardProps).toHaveLength(2);
	});

	test("is read when the Card keeps none of its parameters: what it said besides is lost, and said", () => {
		const { cards, issues } = importVCards(
			vcard("FN:A", "item1.TEL:1", "item1.X-ABLabel;GROUP=g;__PROTO__=1:Boat"),
		);
		expect(cards[0]?.phones).toEqual({ tel1: { number: "1", label: "Boat" } });
		expect(cards[0]?.vCardProps).toBeUndefined();
		expect(issues.map(({ severity, code }) => [severity, code])).toEqual([
			["warning", "parameter-dropped"],
			["warning", "parameter-dropped"],
		]);
	});

	test("is not read when its copies would weigh more than any label does", () => {
		const phones = Array.from({ length: 600 }, (_, i) => `g.TEL:${i}`);
		const long = "x".repeat(200);
		const within = cardOf(...phones.slice(0, 500), `g.X-ABLabel:${long}`);
		expect(Object.values(within.phones ?? {}).every((phone) => phone.label === long)).toBe(
			true,
		);
		const over = cardOf(...phones, `g.X-ABLabel:${long}`);
		expect(Object.values(over.phones ?? {}).some((phone) => "label" in phone)).toBe(false);
		expect(over.vCardProps).toEqual([["x-ablabel", { group: "g" }, "text", long]]);
	});

	test("without a group, or alone in its own, is kept", () => {
		expect(cardOf("TEL:1", "X-ABLabel:Boat", "item1.X-ABLabel:Ship")).toEqual({
			...CARD,
			phones: { tel1: { number: "1" } },
			vCardProps: [
				["x-ablabel", {}, "text", "Boat"],
				["x-ablabel", { group: "item1" }, "text", "Ship"],
			],
		});
	});
});

describe("a custom label in TYPE", () => {
	test("is the label of the object, prefix removed, where the object holds one", () => {
		const lines = [
			"TEL;TYPE=X-Boat,cell:1",
			"EMAIL;TYPE=work,x-club:a@b.example",
			"ADR;TYPE=X-Chalet:;;1 Main St;;;;",
			"URL;TYPE=x-blog:https://b.example",
		];
		expect(cardOf(...lines)).toMatchObject({
			phones: { tel1: { number: "1", features: { mobile: true }, label: "Boat" } },
			emails: { email1: { address: "a@b.example", contexts: { work: true }, label: "club" } },
			addresses: { adr1: { [VENDOR_LABEL]: "Chalet" } },
			links: { link1: { uri: "https://b.example", label: "blog" } },
		});
		expect(JSON.stringify(cardOf(...lines))).not.toContain("vCardParams");
	});

	test("is the first such word: a second one stays in the parameter", () => {
		expect(cardOf("TEL;TYPE=msg,x-a,x-b:1").phones).toEqual({
			tel1: { number: "1", label: "a", vCardParams: { type: ["msg", "x-b"] } },
		});
	});

	test("is the same for each Nickname of a list", () => {
		expect(cardOf("NICKNAME;TYPE=x-school:Bob,Bobby").nicknames).toEqual({
			nick1: { name: "Bob", [VENDOR_LABEL]: "school" },
			nick2: { name: "Bobby", [VENDOR_LABEL]: "school" },
		});
	});

	test("stays in the parameter of an object that holds no label, and as a prefix alone", () => {
		expect(cardOf("TITLE;TYPE=x-a:Boss").titles).toEqual({
			title1: { name: "Boss", kind: "title", vCardParams: { type: "x-a" } },
		});
		expect(cardOf("TEL;TYPE=x-:1").phones).toEqual({
			tel1: { number: "1", vCardParams: { type: "x-" } },
		});
	});

	test("is not Android's Other type of an address, which reads as Apple's Other label does", () => {
		const android = cardOf("ADR;TYPE=X-OTHER:;;1 Main St;;;;");
		const apple = cardOf("item1.ADR:;;1 Main St;;;;", "item1.X-ABLabel:_$!<Other>!$_");
		expect(android).toEqual(apple);
		expect(android.addresses).toMatchObject({ adr1: { vCardParams: { type: "other" } } });
	});

	test("is the label other anywhere else, in its case: Android writes X-OTHER for an ADR alone", () => {
		const card = cardOf("EMAIL;TYPE=x-other:a@b.example", "TEL;TYPE=X-Other:1");
		expect(card.emails).toEqual({ email1: { address: "a@b.example", label: "other" } });
		expect(card.phones).toEqual({ tel1: { number: "1", label: "Other" } });
	});

	test("is not the word the normaliser writes for a Skype number", () => {
		expect(cardOf("X-SKYPE-PSTNNUMBER:+15551234").phones).toEqual({
			tel1: { number: "+15551234", vCardParams: { type: "x-skype" } },
		});
	});

	test("is read in a group that has no X-ABLabel", () => {
		expect(cardOf("item1.TEL;TYPE=x-a:1").phones).toEqual({
			tel1: { number: "1", label: "a" },
		});
	});

	test("gives way to an X-ABLabel of the group, read or not", () => {
		expect(cardOf("item1.TEL;TYPE=x-a:1", "item1.X-ABLabel:Boat").phones).toEqual({
			tel1: { number: "1", label: "Boat", vCardParams: { type: "x-a" } },
		});
		const unread = cardOf("item1.TEL;TYPE=x-a:1", "item1.X-ABLabel:Boat", "item1.NOTE:Late");
		expect(unread.phones).toEqual({
			tel1: { number: "1", vCardParams: { type: "x-a", group: "item1" } },
		});
	});
});

describe("the kind of a nickname", () => {
	test("is read from the X-KIND the normaliser writes", () => {
		const lines = ["maiden", "short", "initials", "other", "custom"].map(
			(kind, index) => `NICKNAME;X-KIND=${kind}:N${index}`,
		);
		expect(cardOf(...lines).nicknames).toEqual({
			nick1: { name: "N0", [NICKNAME_KIND]: "maiden" },
			nick2: { name: "N1", [NICKNAME_KIND]: "short" },
			nick3: { name: "N2", [NICKNAME_KIND]: "initials" },
			nick4: { name: "N3", [NICKNAME_KIND]: "other" },
			nick5: { name: "N4", [NICKNAME_KIND]: "custom" },
		});
	});

	test("is that of every row Android writes", () => {
		const card = android(
			["nickname", "Plain", "1"],
			["nickname", "Née", "3"],
			["nickname", "Pet", "0", "At home"],
		);
		expect(card).toEqual({
			...CARD,
			nicknames: {
				nick1: { name: "Plain" },
				nick2: { name: "Née", [NICKNAME_KIND]: "maiden" },
				nick3: { name: "Pet", [NICKNAME_KIND]: "custom", [VENDOR_LABEL]: "At home" },
			},
		});
	});

	test("is no parameter left to copy: a list is read however long, each name with the kind", () => {
		const names = Array.from({ length: 10_001 }, () => "a").join(",");
		const { nicknames = {}, vCardProps } = cardOf(`NICKNAME;X-KIND=maiden:${names}`);
		expect(Object.keys(nicknames)).toHaveLength(10_001);
		expect(Object.values(nicknames).at(-1)).toEqual({ name: "a", [NICKNAME_KIND]: "maiden" });
		expect(vCardProps).toBeUndefined();
	});

	test("stays a parameter when it is no kind, the label the normaliser once wrote in it too", () => {
		const lines = ["NICKNAME;X-KIND=pet:Bob", 'NICKNAME;X-KIND="custom:Pet":Rob'];
		expect(cardOf(...lines).nicknames).toEqual({
			nick1: { name: "Bob", vCardParams: { "x-kind": "pet" } },
			nick2: { name: "Rob", vCardParams: { "x-kind": "custom:Pet" } },
		});
	});

	test("has its label as any object has one: an X-ABLabel of the group, else a word of TYPE", () => {
		expect(cardOf("NICKNAME;X-KIND=custom;TYPE=x-a:Bob").nicknames).toEqual({
			nick1: { name: "Bob", [NICKNAME_KIND]: "custom", [VENDOR_LABEL]: "a" },
		});
		const tied = cardOf("item1.NICKNAME;X-KIND=custom;TYPE=x-a:Bob", "item1.X-ABLabel:Boat");
		expect(tied.nicknames).toEqual({
			nick1: {
				name: "Bob",
				[NICKNAME_KIND]: "custom",
				[VENDOR_LABEL]: "Boat",
				vCardParams: { type: "x-a" },
			},
		});
		expect(tied.vCardProps).toBeUndefined();
	});
});

describe("the relations of the phones", () => {
	test.each(VENDOR_RELATIONS)("x-%s is a kind under the vendor key", (name) => {
		expect(cardOf(`RELATED;TYPE=X-${name.toUpperCase()};VALUE=text:Alex`).relatedTo).toEqual({
			Alex: { relation: { [`${VENDOR_PREFIX}${name}`]: true } },
		});
	});

	test("a custom relation is of no kind, and its label says what it is", () => {
		expect(cardOf("RELATED;TYPE=X-Custom;VALUE=text:Alex").relatedTo).toEqual({ Alex: {} });
		const card = android(["relation", "Alex", "0", "Godfather"], ["relation", "Sam", "8"]);
		expect(card).toEqual({
			...CARD,
			relatedTo: {
				Alex: { [VENDOR_LABEL]: "Godfather" },
				Sam: { relation: { [`${VENDOR_PREFIX}mother`]: true } },
			},
		});
	});

	test("another x- word is the label, as on any object", () => {
		expect(cardOf("RELATED;TYPE=friend,x-climbing;VALUE=text:Alex").relatedTo).toEqual({
			Alex: { relation: { friend: true }, [VENDOR_LABEL]: "climbing" },
		});
	});
});

describe("X-ABDATE", () => {
	test("is an Anniversary of the vendor kind, with the label of its group", () => {
		const lines = [
			"item1.X-ABDATE:2012-03-12",
			"item1.X-ABLabel:_$!<Other>!$_",
			"item2.X-ABDATE;X-APPLE-OMIT-YEAR=1604:1604-03-12",
			"item2.X-ABLabel:First met",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			anniversaries: {
				date1: { kind: ANNIVERSARY_OTHER, date: { year: 2012, month: 3, day: 12 } },
				date2: {
					kind: ANNIVERSARY_OTHER,
					date: { month: 3, day: 12 },
					[VENDOR_LABEL]: "First met",
				},
			},
		});
	});

	test("that is no date is kept with its label", () => {
		expect(cardOf("item1.X-ABDATE:soon", "item1.X-ABLabel:First met")).toEqual({
			...CARD,
			vCardProps: [
				["x-abdate", { group: "item1" }, "unknown", "soon"],
				["x-ablabel", { group: "item1" }, "text", "First met"],
			],
		});
	});

	test("every event of an Android card is an entry, in the order of the file", () => {
		const card = android(
			["contact_event", "1990-01-01", "3"],
			["contact_event", "2015-03-04", "1"],
			["contact_event", "--03-05", "3"],
			["contact_event", "2016-03-04", "1"],
			["contact_event", "2015-03-06", "2"],
			["contact_event", "2015-03-07", "0", "First met"],
		);
		expect(card).toEqual({
			...CARD,
			anniversaries: {
				date1: { kind: "birth", date: { year: 1990, month: 1, day: 1 } },
				date2: { kind: "wedding", date: { year: 2015, month: 3, day: 4 } },
				date3: { kind: "birth", date: { month: 3, day: 5 } },
				date4: { kind: "wedding", date: { year: 2016, month: 3, day: 4 } },
				date5: { kind: ANNIVERSARY_OTHER, date: { year: 2015, month: 3, day: 6 } },
				date6: {
					kind: ANNIVERSARY_OTHER,
					date: { year: 2015, month: 3, day: 7 },
					[VENDOR_LABEL]: "First met",
				},
			},
		});
	});
});

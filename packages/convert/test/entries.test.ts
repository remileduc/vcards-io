import { PROPERTY_REGISTRY } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { HANDLERS } from "../src/handlers.js";
import { importVCards } from "../src/index.js";
import { CARD, cardOf, convert, declined } from "./helpers/fixtures.js";

describe("the handlers table", () => {
	test("names properties of vCard 4.0 the reader knows, each once", () => {
		for (const name of HANDLERS.keys()) {
			expect(PROPERTY_REGISTRY.get(name)?.versions, name).toContain("4.0");
		}
		expect(HANDLERS.size).toBe(49);
	});

	/** The two a phone writes empty for a contact it has no name for: they name nobody. */
	const NAMES = ["FN", "N"];

	test.each([...HANDLERS.keys()].filter((name) => !NAMES.includes(name)))(
		"%s without a value makes nothing and is kept",
		(name) => {
			const card = cardOf(`${name}:`);
			expect(Object.keys(card)).toEqual(["@type", "version", "vCardProps"]);
			expect(card.vCardProps).toHaveLength(1);
		},
	);

	test.each(NAMES)("%s without a value is no name, and is not kept", (name) => {
		const { card, issues } = convert(`${name}:`);
		expect(card).toEqual(CARD);
		expect(issues).toEqual([
			{
				severity: "info",
				code: "empty-name-dropped",
				message: `${name} is empty and names nobody: dropped`,
				line: 3,
				property: name,
			},
		]);
	});

	test.each(NAMES)("an empty %s that says more, by a parameter or a group, is kept", (name) => {
		for (const line of [`${name};LANGUAGE=en:`, `item1.${name}:`]) {
			expect(cardOf(line).vCardProps, line).toHaveLength(1);
		}
	});
});

describe("what every entry does with its parameters", () => {
	test("keeps what it has no word for in vCardParams, as jCard writes it, VALUE left out", () => {
		const line =
			"EMAIL;VALUE=text;TYPE=WORK,msg,other;PREF=1;PID=1.1,2.1;X-Foo=Bar;LANGUAGE=en;ALTID=1:a@b.example";
		expect(cardOf(line).emails).toEqual({
			email1: {
				address: "a@b.example",
				contexts: { work: true },
				pref: 1,
				vCardParams: {
					type: ["msg", "other"],
					pid: ["1.1", "2.1"],
					"x-foo": "Bar",
					language: "en",
					altid: "1",
				},
			},
		});
	});

	test("keeps a PREF that is no preference, and one the object has no place for", () => {
		expect(cardOf("EMAIL;PREF=0:a@b.example").emails).toEqual({
			email1: { address: "a@b.example", vCardParams: { pref: "0" } },
		});
		expect(cardOf("TITLE;PREF=1;TYPE=work:Boss").titles).toEqual({
			title1: { name: "Boss", kind: "title", vCardParams: { pref: "1", type: "work" } },
		});
	});

	test("numbers the entries of a map in file order, the unread ones left out", () => {
		expect(cardOf("TEL:1", "TEL:", "EMAIL:a@b.example", "TEL:2").phones).toEqual({
			tel1: { number: "1" },
			tel2: { number: "2" },
		});
	});
});

describe("NICKNAME", () => {
	test("makes one Nickname per value, each with its own copy of the parameters", () => {
		const { nicknames } = cardOf("NICKNAME;TYPE=work;PREF=2;X-A=1:Bob,,Bobby");
		expect(nicknames).toEqual({
			nick1: { name: "Bob", contexts: { work: true }, pref: 2, vCardParams: { "x-a": "1" } },
			nick2: {
				name: "Bobby",
				contexts: { work: true },
				pref: 2,
				vCardParams: { "x-a": "1" },
			},
		});
		const [first, second] = Object.values(nicknames ?? {});
		expect(first?.contexts).not.toBe(second?.contexts);
		expect(first?.vCardParams).not.toBe(second?.vCardParams);
	});

	test("says once what all the Nicknames of a line lose", () => {
		const { card, issues } = convert("NICKNAME;GROUP=x:a,b,c");
		expect(Object.keys(card.nicknames ?? {})).toHaveLength(3);
		expect(issues.map((issue) => issue.code)).toEqual(["parameter-dropped"]);
	});

	test("a line whose values times parameters are too many copies is kept as one line", () => {
		const params = Array.from({ length: 101 }, (_, i) => `X-P${i}=1`).join(";");
		const names = (count: number) => Array.from({ length: count }, () => "a").join(",");
		const within = cardOf(`NICKNAME;${params}:${names(99)}`);
		expect(Object.keys(within.nicknames ?? {})).toHaveLength(99);
		const over = cardOf(`NICKNAME;${params}:${names(100)}`);
		expect(over.nicknames).toBeUndefined();
		expect(over.vCardProps).toHaveLength(1);
		expect(over.vCardProps?.[0]).toHaveLength(103);
		// Any number of values when no parameter is copied.
		const plain = cardOf(`NICKNAME;TYPE=work;PREF=1:${names(10_000)}`);
		expect(Object.keys(plain.nicknames ?? {})).toHaveLength(10_000);
	});

	test("the values of one parameter count as so many copies", () => {
		const types = Array.from({ length: 101 }, (_, i) => `t${i}`).join(",");
		const names = (count: number) => Array.from({ length: count }, () => "a").join(",");
		const within = cardOf(`NICKNAME;TYPE=${types}:${names(99)}`);
		expect(Object.keys(within.nicknames ?? {})).toHaveLength(99);
		const over = cardOf(`NICKNAME;TYPE=${types}:${names(100)}`);
		expect(over.nicknames).toBeUndefined();
		expect(over.vCardProps).toHaveLength(1);
	});

	test("a line of 12 000 values and as many parameters costs what it weighs", () => {
		const params = Array.from({ length: 12_000 }, (_, i) => `X-P${i}=1`).join(";");
		const start = performance.now();
		const { card, issues } = convert(`NICKNAME;${params}:${"a,".repeat(11_999)}a`);
		expect(card.vCardProps).toHaveLength(1);
		expect(issues).toEqual([declined("NICKNAME", 3)]);
		expect(performance.now() - start).toBeLessThan(2000);
	});

	test("a long parameter value is not copied for each Nickname", () => {
		const start = performance.now();
		const { nicknames } = cardOf(`NICKNAME;X-A=${"x".repeat(400_000)}:${"a,".repeat(9998)}a`);
		expect(Object.keys(nicknames ?? {})).toHaveLength(9999);
		expect(performance.now() - start).toBeLessThan(2000);
	});

	test("keeps a list of nothing as it is", () => {
		expect(cardOf("NICKNAME:,")).toEqual({
			...CARD,
			vCardProps: [["nickname", {}, "text", "", ""]],
		});
	});
});

describe("ORG", () => {
	test("is a name and its units, an empty one left out", () => {
		expect(cardOf("ORG;TYPE=work:ABC\\, Inc.;;Marketing").organizations).toEqual({
			org1: { name: "ABC, Inc.", units: [{ name: "Marketing" }], contexts: { work: true } },
		});
	});

	test("may have units and no name", () => {
		expect(cardOf("ORG:;DepartmentA").organizations).toEqual({
			org1: { units: [{ name: "DepartmentA" }] },
		});
	});

	test("with nothing in it is kept as it is", () => {
		expect(cardOf("ORG;SORT-AS=A:;;")).toEqual({
			...CARD,
			vCardProps: [["org", { "sort-as": "A" }, "text", ["", "", ""]]],
		});
	});

	test("SORT-AS gives each component its key, quoted as one or listed", () => {
		const expected = {
			org1: {
				name: "ABC, Inc.",
				sortAs: "ABC",
				units: [{ name: "North American Division", sortAs: "NAD" }, { name: "Marketing" }],
			},
		};
		const value = "ABC\\, Inc.;North American Division;Marketing";
		expect(cardOf(`ORG;SORT-AS="ABC,NAD":${value}`).organizations).toEqual(expected);
		expect(cardOf(`ORG;SORT-AS=ABC,NAD:${value}`).organizations).toEqual(expected);
		expect(cardOf('ORG;SORT-AS=",,M":A;;Marketing;').organizations).toEqual({
			org1: { name: "A", units: [{ name: "Marketing", sortAs: "M" }] },
		});
	});

	test("a SORT-AS with a key for no component stays a parameter, whole", () => {
		expect(cardOf('ORG;SORT-AS="A,B,C":ABC;Marketing').organizations).toEqual({
			org1: {
				name: "ABC",
				units: [{ name: "Marketing" }],
				vCardParams: { "sort-as": "A,B,C" },
			},
		});
		expect(cardOf("ORG;SORT-AS=A:;Marketing").organizations).toEqual({
			org1: { units: [{ name: "Marketing" }], vCardParams: { "sort-as": "A" } },
		});
		// One that gives no key at all is nothing to read.
		expect(cardOf('ORG;SORT-AS=",":ABC;Marketing').organizations).toEqual({
			org1: { name: "ABC", units: [{ name: "Marketing" }], vCardParams: { "sort-as": "," } },
		});
	});
});

describe("TEL", () => {
	test("keeps the number as written, text or URI", () => {
		expect(
			cardOf("TEL:+1 (555) 010-0100 ext. 5", "TEL;VALUE=uri:tel:+33-01-23-45-67").phones,
		).toEqual({
			tel1: { number: "+1 (555) 010-0100 ext. 5" },
			tel2: { number: "tel:+33-01-23-45-67" },
		});
	});

	test("reads features and contexts from TYPE, and leaves its other words there", () => {
		const types =
			"CELL,voice,fax,main-number,MAIN,pager,text,textphone,video,home,work,iphone,msg,x-skype,other";
		expect(cardOf(`TEL;TYPE=${types}:1`).phones).toEqual({
			tel1: {
				number: "1",
				features: {
					mobile: true,
					voice: true,
					fax: true,
					"main-number": true,
					pager: true,
					text: true,
					textphone: true,
					video: true,
				},
				contexts: { private: true, work: true },
				vCardParams: { type: ["iphone", "msg", "x-skype", "other"] },
			},
		});
	});

	test("has no features when TYPE names none: voice is no default here", () => {
		expect(cardOf("TEL;TYPE=home:1").phones).toEqual({
			tel1: { number: "1", contexts: { private: true } },
		});
	});
});

describe("IMPP and SOCIALPROFILE", () => {
	test("IMPP is a URI and says its name; its service and user come from the parameters", () => {
		expect(
			cardOf("IMPP;SERVICE-TYPE=Skype;USERNAME=alice;TYPE=home;PREF=1:skype:alice")
				.onlineServices,
		).toEqual({
			os1: {
				service: "Skype",
				uri: "skype:alice",
				user: "alice",
				contexts: { private: true },
				pref: 1,
				vCardName: "impp",
			},
		});
	});

	test("an IMPP that is no URI is kept as it is", () => {
		expect(cardOf("IMPP;VALUE=text;SERVICE-TYPE=Skype:alice")).toEqual({
			...CARD,
			vCardProps: [["impp", { "service-type": "Skype" }, "text", "alice"]],
		});
	});

	test("SOCIALPROFILE is a URI, or a text that is the user", () => {
		const lines = [
			"SOCIALPROFILE;SERVICE-TYPE=Mastodon;USERNAME=@foo@example.com:https://example.com/@foo",
			"SOCIALPROFILE;SERVICE-TYPE=Twitter;VALUE=text;USERNAME=other:foo",
		];
		expect(cardOf(...lines).onlineServices).toEqual({
			os1: { service: "Mastodon", uri: "https://example.com/@foo", user: "@foo@example.com" },
			os2: { service: "Twitter", user: "foo", vCardParams: { username: "other" } },
		});
	});
});

describe("the resources", () => {
	test.each([
		["SOURCE", "directories", "dir1", { kind: "entry" }],
		["ORG-DIRECTORY", "directories", "dir1", { kind: "directory" }],
		["PHOTO", "media", "media1", { kind: "photo" }],
		["LOGO", "media", "media1", { kind: "logo" }],
		["SOUND", "media", "media1", { kind: "sound" }],
		["URL", "links", "link1", {}],
		["CONTACT-URI", "links", "link1", { kind: "contact" }],
		["KEY", "cryptoKeys", "key1", {}],
		["CALURI", "calendars", "cal1", { kind: "calendar" }],
		["FBURL", "calendars", "cal1", { kind: "freeBusy" }],
	])("%s is a URI with its media type, contexts and preference", (name, map, id, kind) => {
		const line = `${name};MEDIATYPE=text/plain;TYPE=work;PREF=3;X-A=1:https://example.com/a`;
		expect(cardOf(line)).toEqual({
			...CARD,
			[map]: {
				[id]: {
					...kind,
					uri: "https://example.com/a",
					mediaType: "text/plain",
					contexts: { work: true },
					pref: 3,
					vCardParams: { "x-a": "1" },
				},
			},
		});
	});

	test("the URI is kept as written, a scheme or not, a picture or not", () => {
		const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
		const card = cardOf("URL:www.example.com", `PHOTO:${photo}`);
		expect(card.links).toEqual({ link1: { uri: "www.example.com" } });
		expect(card.media).toEqual({ media1: { kind: "photo", uri: photo } });
	});

	test("a value that is no URI is kept as it is", () => {
		expect(cardOf("KEY;VALUE=text:secret", "SOUND;VALUE=text:JON Q PUBLIK", "URL:")).toEqual({
			...CARD,
			vCardProps: [
				["key", {}, "text", "secret"],
				["sound", {}, "text", "JON Q PUBLIK"],
				["url", {}, "uri", ""],
			],
		});
	});

	test("INDEX orders the directories, and is a parameter of anything else", () => {
		const card = cardOf(
			"ORG-DIRECTORY;INDEX=2:ldap://a",
			"SOURCE;INDEX=0:ldap://b",
			"SOURCE;INDEX=1:ldap://c",
			"URL;INDEX=1:https://c",
		);
		expect(card.directories).toEqual({
			dir1: { kind: "directory", uri: "ldap://a", listAs: 2 },
			dir2: { kind: "entry", uri: "ldap://b", vCardParams: { index: "0" } },
			dir3: { kind: "entry", uri: "ldap://c", listAs: 1 },
		});
		expect(card.links).toEqual({ link1: { uri: "https://c", vCardParams: { index: "1" } } });
	});

	test("CALADRURI is a scheduling address", () => {
		expect(cardOf("CALADRURI;PREF=1;TYPE=work:mailto:a@b.example").schedulingAddresses).toEqual(
			{
				sched1: { uri: "mailto:a@b.example", contexts: { work: true }, pref: 1 },
			},
		);
	});
});

describe("LANG and PRONOUNS", () => {
	test("LANG is a preferred language", () => {
		expect(
			cardOf("LANG;TYPE=home;PREF=2:fr-CA", "LANG;VALUE=text:french").preferredLanguages,
		).toEqual({
			lang1: { language: "fr-CA", contexts: { private: true }, pref: 2 },
		});
	});

	test("PRONOUNS are entries of speakToAs, beside the grammatical gender", () => {
		expect(
			cardOf("PRONOUNS;LANGUAGE=en;PREF=2;TYPE=work:they/them", "GRAMGENDER:neuter")
				.speakToAs,
		).toEqual({
			grammaticalGender: "neuter",
			pronouns: {
				pron1: {
					pronouns: "they/them",
					contexts: { work: true },
					pref: 2,
					vCardParams: { language: "en" },
				},
			},
		});
	});
});

describe("NOTE", () => {
	test("reads its author and its date from the parameters", () => {
		const line =
			'NOTE;CREATED=20221123T150132+0100;AUTHOR-NAME="John";AUTHOR="mailto:john@example.com":Call\\nbefore noon';
		expect(convert(line)).toEqual({
			card: {
				...CARD,
				notes: {
					note1: {
						note: "Call\nbefore noon",
						created: "2022-11-23T14:01:32Z",
						author: { name: "John", uri: "mailto:john@example.com" },
					},
				},
			},
			issues: [],
		});
	});

	test("has no author without one, and keeps a date it cannot read as a parameter", () => {
		expect(cardOf("NOTE;CREATED=yesterday:Hello").notes).toEqual({
			note1: { note: "Hello", vCardParams: { created: "yesterday" } },
		});
	});

	test("a CREATED without a zone is read as UTC, with a warning that names it", () => {
		const { card, issues } = convert("NOTE;CREATED=20221123T150132:Hello");
		expect(card.notes).toEqual({ note1: { note: "Hello", created: "2022-11-23T15:01:32Z" } });
		expect(issues).toEqual([
			{
				severity: "warning",
				code: "utc-assumed",
				message: "The CREATED parameter of NOTE has no time zone: read as UTC",
				line: 3,
				property: "NOTE",
			},
		]);
	});
});

describe("RELATED", () => {
	test("is keyed by its value, a URI or a text, with the relations TYPE names", () => {
		const lines = [
			"RELATED;TYPE=Friend,co-worker,boss,supervisor;PREF=1:urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6",
			"RELATED;VALUE=text:Jane Doe",
		];
		expect(cardOf(...lines).relatedTo).toEqual({
			"urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6": {
				relation: { friend: true, "co-worker": true },
				vCardParams: { type: ["boss", "supervisor"], pref: "1" },
			},
			"Jane Doe": {},
		});
	});

	test("a second line to the same value adds its kinds to the one Relation", () => {
		const lines = ["friend", "spouse,FRIEND", "boss"].map(
			(type) => `RELATED;TYPE=${type};VALUE=text:Alex`,
		);
		expect(cardOf(...lines, "RELATED;VALUE=text:Alex")).toEqual({
			...CARD,
			relatedTo: { Alex: { relation: { friend: true, spouse: true } } },
			// It says more than a kind: a Relation holds the parameters of one line only.
			vCardProps: [["related", { type: "boss" }, "text", "Alex"]],
		});
	});

	test("what a second line says more is told by the parameters the Card keeps", () => {
		// `GROUP` cannot be kept, and is dropped with a warning: the line then says a kind only.
		const { card, issues } = convert(
			"RELATED;VALUE=text:Alex",
			"RELATED;TYPE=friend;GROUP=g;VALUE=text:Alex",
		);
		expect(card).toEqual({ ...CARD, relatedTo: { Alex: { relation: { friend: true } } } });
		expect(issues.map(({ severity, code }) => [severity, code])).toEqual([
			["warning", "parameter-dropped"],
		]);
	});

	test("the two relations Android holds to one name are one Relation", () => {
		const row = (type: number) =>
			`X-ANDROID-CUSTOM:vnd.android.cursor.item/relation;Alex;${type};;;;;;;;;;;;;`;
		const lines = ["BEGIN:VCARD", "VERSION:2.1", "FN:A", row(14), row(3), "END:VCARD", ""];
		const { cards } = importVCards(lines.join("\r\n"));
		expect(cards[0]?.relatedTo).toEqual({ Alex: { relation: { spouse: true, child: true } } });
		expect(cards[0]?.vCardProps).toBeUndefined();
	});

	test("a value that cannot be a key is kept as it is, and one named as a method is a key", () => {
		const long = "x".repeat(256);
		const lines = ["__proto__", long, "constructor", ""].map(
			(value) => `RELATED;VALUE=text:${value}`,
		);
		const card = cardOf(...lines);
		expect(Object.keys(card.relatedTo ?? {})).toEqual(["constructor"]);
		expect(Object.getPrototypeOf(card.relatedTo)).toBe(Object.prototype);
		expect(card.vCardProps?.map((entry) => entry[3])).toEqual(["__proto__", long, ""]);
	});
});

describe("EXPERTISE, HOBBY and INTEREST", () => {
	test("read their level and their place in the list", () => {
		const lines = [
			"EXPERTISE;LEVEL=Expert;INDEX=1:chemistry",
			"HOBBY;LEVEL=HIGH;INDEX=2:reading",
			"INTEREST;LEVEL=low:rock",
		];
		expect(cardOf(...lines).personalInfo).toEqual({
			info1: { kind: "expertise", value: "chemistry", level: "high", listAs: 1 },
			info2: { kind: "hobby", value: "reading", level: "high", listAs: 2 },
			info3: { kind: "interest", value: "rock", level: "low" },
		});
	});

	test("the words of EXPERTISE are its own; a word that is no level stays a parameter", () => {
		const lines = [
			"EXPERTISE;LEVEL=average:a",
			"EXPERTISE;LEVEL=medium:b",
			"HOBBY;LEVEL=expert;INDEX=0:c",
		];
		expect(cardOf(...lines).personalInfo).toEqual({
			info1: { kind: "expertise", value: "a", level: "medium" },
			info2: { kind: "expertise", value: "b", level: "medium" },
			info3: { kind: "hobby", value: "c", vCardParams: { level: "expert", index: "0" } },
		});
	});
});

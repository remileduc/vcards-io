import { type Card, diffCards } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { exportVCards, importVCards } from "../../src/index.js";
import { besideName, cardOf, said, written } from "../helpers/export.js";

/** The lines of a Card through android but those of its name, and what is said of the Card. */
function android(members: object) {
	const { lines, issues } = written(members as Partial<Card>, "android");
	return { lines: besideName(lines), issues: said(issues) };
}

/** The lines of the name of a Card through android: FN, N and how they are pronounced. */
function nameLines(name: object) {
	const { lines, issues } = written({ name } as Partial<Card>, "android");
	return { lines, issues: said(issues) };
}

/** What a Card written through android and read again differs by, to the diff. */
function changes(members: object) {
	const card = cardOf(members as Partial<Card>);
	const [again] = importVCards(exportVCards([card], { profile: "android" }).text).cards;
	return diffCards(card, again ?? cardOf(), { ignore: [] });
}

const noPlace = (path: string) => ({ severity: "info", code: "not-exported", path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });
const altered = (path: string) => ({ severity: "warning", code: "export-altered", path });
const noted = (path: string) => ({ severity: "info", code: "export-altered", path });

const ROW = "X-ANDROID-CUSTOM:vnd.android.cursor.item/";
/** The columns of a row AOSP writes after the three that say something. */
const TAIL = ";".repeat(12);

describe("the name", () => {
	const DOE: NonNullable<Card["name"]> = {
		full: "Dr. Jane Doe",
		components: [
			{ kind: "title", value: "Dr." },
			{ kind: "given", value: "Jane" },
			{ kind: "given2", value: "Ann" },
			{ kind: "surname", value: "Doe" },
			{ kind: "credential", value: "PhD" },
		],
	};

	test("is FN and an N of the five components of 3.0, whatever the order of the Card", () => {
		expect(nameLines(DOE)).toEqual({
			lines: ["FN:Dr. Jane Doe", "N:Doe;Jane;Ann;Dr.;PhD"],
			issues: [],
		});
		expect(changes({ name: DOE })).toEqual([]);
	});

	test("is both lines for a contact of no name too, which read back as none", () => {
		expect(written({}, "android")).toEqual({ lines: ["FN:", "N:;;;;"], issues: [] });
		expect(changes({ phones: { tel1: { number: "1" } } })).toEqual([]);
	});

	test("the values of one component are written as one, a space between them: said", () => {
		const components = [
			{ kind: "given", value: "Jane" },
			{ kind: "given", value: "Mary" },
			{ kind: "surname", value: "Doe" },
		];
		const name = { full: "Jane Mary Doe", components };
		// AOSP shows a list with its comma, and gives it back as one text.
		expect(nameLines(name)).toEqual({
			lines: ["FN:Jane Mary Doe", "N:Doe;Jane Mary;;;"],
			issues: [altered("/name/components")],
		});
		expect(changes({ name })).toEqual([
			{
				op: "replace",
				path: "/name/components",
				before: components,
				after: [
					{ kind: "surname", value: "Doe" },
					{ kind: "given", value: "Jane Mary" },
				],
			},
		]);
	});

	test("a secondary surname is written after the surname, a generation after the credentials", () => {
		const components = [
			{ kind: "surname", value: "Gómez" },
			{ kind: "surname2", value: "Ruiz" },
			{ kind: "credential", value: "MD" },
			{ kind: "generation", value: "Jr." },
		] as const;
		expect(nameLines({ full: "x", components: [...components] })).toEqual({
			lines: ["FN:x", "N:Gómez Ruiz;;;;MD Jr."],
			issues: [altered("/name/components"), altered("/name/components")],
		});
	});

	test("has no place for a sort key, which AOSP would read as a pronunciation", () => {
		const name = { ...DOE, sortAs: { surname: "Doe" } };
		expect(nameLines(name)).toEqual({
			lines: ["FN:Dr. Jane Doe", "N:Doe;Jane;Ann;Dr.;PhD"],
			issues: [noPlace("/name/sortAs")],
		});
	});

	test("keeps the parameters and the group of the Name on N", () => {
		const name = { ...DOE, vCardParams: { language: "en", "x-a": "1", group: "item1" } };
		expect(nameLines(name).lines[1]).toBe("item1.N;LANGUAGE=en;X-A=1:Doe;Jane;Ann;Dr.;PhD");
	});

	test("a kept FN, N or SORT-STRING is not written: AOSP would read it as the name", () => {
		const vCardProps = [
			["n", {}, "text", ["Roe", "Richard", "", "", ""]],
			["fn", { language: "fr" }, "text", "Richard Roe"],
			["sort-string", {}, "text", "Roe"],
		];
		const { lines, issues } = written({ name: DOE, vCardProps } as Partial<Card>, "android");
		expect(lines).toEqual(["FN:Dr. Jane Doe", "N:Doe;Jane;Ann;Dr.;PhD"]);
		expect(said(issues)).toEqual([0, 1, 2].map((index) => noPlace(`/vCardProps/${index}`)));
	});

	describe("its pronunciation", () => {
		const spoken: NonNullable<Card["name"]> = {
			full: "山田 太郎",
			components: [
				{ kind: "surname", value: "山田", phonetic: "ヤマダ" },
				{ kind: "given", value: "太郎", phonetic: "タロー" },
				{ kind: "given2", value: "次", phonetic: "ツグ" },
			],
			phoneticScript: "Kana",
		};

		test("is the three lines both phones write, after N, and reads back the same", () => {
			expect(nameLines(spoken)).toEqual({
				lines: [
					"FN:山田 太郎",
					"N:山田;太郎;次;;",
					"X-PHONETIC-FIRST-NAME:タロー",
					"X-PHONETIC-MIDDLE-NAME:ツグ",
					"X-PHONETIC-LAST-NAME:ヤマダ",
				],
				issues: [],
			});
			expect(changes({ name: spoken })).toEqual([]);
		});

		test("of a surname written with a secondary one is the one of both, as a phone reads it", () => {
			const components = [
				{ kind: "surname", value: "García", phonetic: "gar-SEE-ah" },
				{ kind: "surname2", value: "López" },
			];
			const name = { full: "x", components, phoneticScript: "Latn" };
			expect(nameLines(name)).toEqual({
				lines: ["FN:x", "N:García López;;;;", "X-PHONETIC-LAST-NAME:gar-SEE-ah"],
				issues: [altered("/name/components"), altered("/name/components")],
			});
		});

		test("a kept line of the pronunciation the name says is not written a second time", () => {
			const vCardProps = [["x-phonetic-first-name", {}, "text", "たろう"]];
			const { lines, issues } = written(
				{ name: spoken, vCardProps } as Partial<Card>,
				"android",
			);
			expect(lines.filter((line) => line.startsWith("X-PHONETIC-FIRST-NAME"))).toEqual([
				"X-PHONETIC-FIRST-NAME:タロー",
			]);
			expect(said(issues)).toEqual([noPlace("/vCardProps/0")]);
		});

		test("of a component of no value is not written: the component is none", () => {
			const components = [
				{ kind: "surname", value: "Doe" },
				{ kind: "given", value: "", phonetic: "ジェーン" },
			];
			const { lines } = nameLines({ full: "x", components, phoneticScript: "Kana" });
			expect(lines).toEqual(["FN:x", "N:Doe;;;;"]);
		});

		test("of two components of one kind is one line, a space between them", () => {
			const components = [
				{ kind: "given", value: "Jane", phonetic: "ジェーン" },
				{ kind: "given", value: "Ann", phonetic: "アン" },
			];
			// The one line of the one value N has for them: the import reads it as theirs.
			expect(nameLines({ full: "x", components, phoneticScript: "Kana" })).toEqual({
				lines: ["FN:x", "N:;Jane Ann;;;", "X-PHONETIC-FIRST-NAME:ジェーン アン"],
				issues: [altered("/name/components")],
			});
		});

		test("of any other component has no place, nor has a phonetic system", () => {
			const components = [
				{ kind: "title", value: "Dr.", phonetic: "doktor" },
				{ kind: "given", value: "Jane", phonetic: "jeyn" },
			] as const;
			const name = { full: "x", components: [...components], phoneticSystem: "ipa" } as const;
			expect(nameLines(name)).toEqual({
				lines: ["FN:x", "N:;Jane;;Dr.;", "X-PHONETIC-FIRST-NAME:jeyn"],
				issues: [noPlace("/name/components/0/phonetic"), noPlace("/name/phoneticSystem")],
			});
		});

		test("a script that is not the one of the letters reads back as theirs: said", () => {
			expect(nameLines({ ...spoken, phoneticScript: "Latn" }).issues).toEqual([
				noted("/name/phoneticScript"),
			]);
			// A script of no pronunciation says nothing a line can hold.
			const silent = { full: "x", components: [{ kind: "given", value: "Jane" }] } as const;
			expect(
				nameLines({
					...silent,
					components: [...silent.components],
					phoneticScript: "Latn",
				}),
			).toEqual({
				lines: ["FN:x", "N:;Jane;;;"],
				issues: [noPlace("/name/phoneticScript")],
			});
		});

		test("of letters of two scripts is written for the phone, and said to read back in vCardProps", () => {
			const components = [{ kind: "given", value: "Jane", phonetic: "ジェーン jeyn" }];
			const { lines, issues } = nameLines({ full: "x", components, phoneticScript: "Latn" });
			expect(lines).toHaveLength(3);
			expect(lines[2]).toMatch(/^X-PHONETIC-FIRST-NAME:/);
			// The script goes with the lines that are kept: it has no place left.
			expect(issues).toEqual([altered("/name/components"), noPlace("/name/phoneticScript")]);
		});

		test("of two lines, each of a script of its own, is said the same way", () => {
			const components = [
				{ kind: "given", value: "Jane", phonetic: "jeyn" },
				{ kind: "surname", value: "山田", phonetic: "ヤマダ" },
			];
			expect(nameLines({ full: "x", components })).toEqual({
				lines: [
					"FN:x",
					"N:山田;Jane;;;",
					"X-PHONETIC-FIRST-NAME:jeyn",
					"X-PHONETIC-LAST-NAME:ヤマダ",
				],
				issues: [altered("/name/components")],
			});
		});
	});
});

describe("nicknames", () => {
	test("a nickname that says no more than its name is a NICKNAME, one per line", () => {
		const nicknames = { nick1: { name: "Jay, the first" }, nick2: { name: "JJ" } } as const;
		expect(android({ nicknames })).toEqual({
			lines: [String.raw`NICKNAME:Jay\, the first`, "NICKNAME:JJ"],
			issues: [],
		});
		expect(changes({ nicknames })).toEqual([]);
	});

	test("AOSP reads no type of a nickname: its contexts and its rank have no place", () => {
		const nick1 = { name: "JJ", contexts: { work: true }, pref: 1 } as const;
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: ["NICKNAME:JJ"],
			issues: [noPlace("/nicknames/nick1/contexts"), noPlace("/nicknames/nick1/pref")],
		});
	});

	test.each([
		["other", 2],
		["maiden", 3],
		["short", 4],
		["initials", 5],
		["custom", 0],
	])("one of kind %s is the row of type %i AOSP reads it from", (kind, type) => {
		const nicknames = { nick1: { name: "Jay", "remileduc.github.io:kind": kind } };
		expect(android({ nicknames })).toEqual({
			lines: [`${ROW}nickname;Jay;${type};${TAIL}`],
			issues: [],
		});
		expect(changes({ nicknames })).toEqual([]);
	});

	test("the label of a custom one is a column of its row", () => {
		const nick1 = {
			name: "Jay",
			"remileduc.github.io:kind": "custom",
			"remileduc.github.io:label": "Stage name",
		} as const;
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: [`${ROW}nickname;Jay;0;Stage name${TAIL}`],
			issues: [],
		});
		expect(changes({ nicknames: { nick1 } })).toEqual([]);
	});

	test("a label alone makes a custom one, which is said; beside another kind it has no place", () => {
		const label = { "remileduc.github.io:label": "Stage name" } as const;
		expect(android({ nicknames: { nick1: { name: "Jay", ...label } } })).toEqual({
			lines: [`${ROW}nickname;Jay;0;Stage name${TAIL}`],
			issues: [noted("/nicknames/nick1")],
		});
		const maiden = { name: "Jay", "remileduc.github.io:kind": "maiden", ...label } as const;
		expect(android({ nicknames: { nick1: maiden } })).toEqual({
			lines: [`${ROW}nickname;Jay;3;${TAIL}`],
			issues: [noPlace("/nicknames/nick1/remileduc.github.io:label")],
		});
	});

	test("an empty label makes no custom nickname: it is said, and the NICKNAME written", () => {
		const nick1 = { name: "JJ", "remileduc.github.io:label": "" };
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: ["NICKNAME:JJ"],
			issues: [noPlace("/nicknames/nick1/remileduc.github.io:label")],
		});
	});

	test("a row has no parameter: what the nickname says besides has no place", () => {
		const nick1 = {
			name: "Jay",
			"remileduc.github.io:kind": "short",
			contexts: { work: true },
			pref: 1,
			vCardParams: { language: "en" },
		} as const;
		expect(android({ nicknames: { nick1 } }).issues).toEqual([
			noPlace("/nicknames/nick1/vCardParams"),
			noPlace("/nicknames/nick1/contexts"),
			noPlace("/nicknames/nick1/pref"),
		]);
	});

	test("a semicolon would split the row: written as a space, which is said", () => {
		const nick1 = { name: "a;b", "remileduc.github.io:kind": "short" } as const;
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: [`${ROW}nickname;a b;4;${TAIL}`],
			issues: [altered("/nicknames/nick1/name")],
		});
	});

	test("a semicolon in the label of a custom nickname is a space too: said at the label", () => {
		const nick1 = {
			name: "Jay",
			"remileduc.github.io:kind": "custom",
			"remileduc.github.io:label": "a;b",
		} as const;
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: [`${ROW}nickname;Jay;0;a b${TAIL}`],
			issues: [altered("/nicknames/nick1/remileduc.github.io:label")],
		});
	});

	test("a row stands among the nicknames, in the order of the Card", () => {
		const nicknames = {
			nick1: { name: "Jay", "remileduc.github.io:kind": "short" },
			nick2: { name: "JJ" },
		} as const;
		const organizations = { org1: { name: "ABC" } };
		expect(android({ nicknames, organizations }).lines).toEqual([
			`${ROW}nickname;Jay;4;${TAIL}`,
			"NICKNAME:JJ",
			"ORG:ABC",
		]);
	});

	test("a kind that is none of Android's has no place, and the nickname is written", () => {
		const nick1 = { name: "Jay", "remileduc.github.io:kind": "pet" };
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: ["NICKNAME:Jay"],
			issues: [noPlace("/nicknames/nick1/remileduc.github.io:kind")],
		});
	});

	test("a row of a blank name is none to the import: left out", () => {
		const nick1 = { name: " ", "remileduc.github.io:kind": "short" } as const;
		expect(android({ nicknames: { nick1 } })).toEqual({
			lines: [],
			issues: [refused("/nicknames/nick1")],
		});
	});
});

describe("phones", () => {
	const tel = (members: object) => android({ phones: { tel1: { number: "1", ...members } } });

	test("the type is the words AOSP reads, the context first, and PREF for the first rank", () => {
		const phones = {
			tel1: { number: "1", features: { mobile: true } },
			tel2: { number: "2", contexts: { private: true } },
			tel3: { number: "3", contexts: { work: true }, features: { fax: true } },
			tel4: { number: "4", features: { pager: true }, pref: 1 },
			tel5: { number: "5", features: { voice: true } },
			tel6: { number: "6", pref: 1 },
			tel7: { number: "7" },
		} as const;
		expect(android({ phones })).toEqual({
			lines: [
				"TEL;TYPE=CELL:1",
				"TEL;TYPE=HOME:2",
				"TEL;TYPE=WORK;TYPE=FAX:3",
				"TEL;TYPE=PAGER;TYPE=PREF:4",
				"TEL;TYPE=VOICE:5",
				"TEL;TYPE=PREF:6",
				"TEL:7",
			],
			issues: [],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("the words the import kept are written back: the types AOSP has and the Card has not", () => {
		const phones = {
			tel1: { number: "1", vCardParams: { type: "car" } },
			tel2: { number: "2", contexts: { work: true }, vCardParams: { type: "msg" } },
			tel3: { number: "3", vCardParams: { type: "other" } },
		} as const;
		expect(android({ phones })).toEqual({
			lines: ["TEL;TYPE=CAR:1", "TEL;TYPE=WORK;TYPE=MSG:2", "TEL;TYPE=OTHER:3"],
			issues: [],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("of two types AOSP knows the phone shows one, by an order of its own: said of the other", () => {
		const phones = {
			tel1: { number: "1", contexts: { work: true }, features: { mobile: true } },
			tel2: { number: "2", contexts: { work: true }, features: { pager: true } },
			tel3: { number: "3", contexts: { private: true }, features: { mobile: true } },
			tel4: { number: "4", vCardParams: { type: ["isdn", "car"] } },
		} as const;
		// As Android writes a Work Mobile and a Work Pager itself: the words are kept.
		expect(android({ phones })).toEqual({
			lines: [
				"TEL;TYPE=WORK;TYPE=CELL:1",
				"TEL;TYPE=WORK;TYPE=PAGER:2",
				"TEL;TYPE=HOME;TYPE=CELL:3",
				"TEL;TYPE=ISDN;TYPE=CAR:4",
			],
			issues: [
				altered("/phones/tel1/features/mobile"),
				altered("/phones/tel2/contexts/work"),
				altered("/phones/tel3/contexts/private"),
				altered("/phones/tel4/vCardParams/type"),
			],
		});
		expect(changes({ phones })).toEqual([]);
	});

	test("the type that is not shown is named, with the one that is", () => {
		const { issues } = written(
			{
				phones: {
					tel1: { number: "1", contexts: { work: true }, features: { pager: true } },
				},
			},
			"android",
		);
		expect(issues.map(({ message }) => message)).toEqual([
			"Android shows the type PAGER and not WORK: it holds one type for a number, and reads the words in an order of its own",
		]);
	});

	test("a number is a voice one unless a word says more: VOICE and OTHER hide nothing", () => {
		expect(tel({ contexts: { work: true }, features: { voice: true } })).toEqual({
			lines: ["TEL;TYPE=WORK;TYPE=VOICE:1"],
			issues: [],
		});
		expect(tel({ features: { mobile: true }, vCardParams: { type: "other" } }).issues).toEqual(
			[],
		);
		// A type said twice is one type.
		expect(tel({ contexts: { work: true }, vCardParams: { type: "WORK" } }).issues).toEqual([]);
	});

	test("a rank that is not the first has no place in 3.0", () => {
		expect(tel({ pref: 2 })).toEqual({
			lines: ["TEL:1"],
			issues: [noPlace("/phones/tel1/pref")],
		});
	});

	test("a label is a custom type, X- and the label as typed", () => {
		const phones = { tel1: { number: "1", label: "Boat phone" } };
		expect(android({ phones })).toEqual({ lines: ["TEL;TYPE=X-Boat phone:1"], issues: [] });
		expect(changes({ phones })).toEqual([]);
	});

	test("beside a type AOSP knows, the phone shows that type and no label: said", () => {
		expect(tel({ label: "Boat", contexts: { work: true } })).toEqual({
			lines: ["TEL;TYPE=WORK;TYPE=X-Boat:1"],
			issues: [altered("/phones/tel1/label")],
		});
		expect(tel({ label: "Boat", vCardParams: { type: "car" } }).issues).toEqual([
			altered("/phones/tel1/label"),
		]);
		// A fax is one of the type beside it, and PREF a mark; X-Club is read after both.
		expect(tel({ label: "Club", features: { fax: true } }).issues).toEqual([]);
		expect(tel({ label: "Club", vCardParams: { type: "pref" } }).issues).toEqual([]);
		// Of a label and a second type that are both hidden, the label is said first.
		const both = { label: "Boat", contexts: { work: true }, features: { mobile: true } };
		expect(tel(both).issues).toEqual([
			altered("/phones/tel1/label"),
			altered("/phones/tel1/features/mobile"),
		]);
		// A word the entry kept that says the label again is written once, as the label.
		expect(tel({ label: "Foo", vCardParams: { type: "x-foo" } })).toEqual({
			lines: ["TEL;TYPE=X-Foo:1"],
			issues: [noted("/phones/tel1/vCardParams/type")],
		});
	});

	test("of two words AOSP does not know, the label is the first it reads, not the first written", () => {
		// AOSP reads MSG before X-Boat, and X-Boat before x-old.
		expect(tel({ label: "Boat", vCardParams: { type: "msg" } })).toEqual({
			lines: ["TEL;TYPE=X-Boat;TYPE=MSG:1"],
			issues: [altered("/phones/tel1/label")],
		});
		expect(tel({ label: "Boat", vCardParams: { type: "x-old" } }).issues).toEqual([]);
	});

	test("a kept OTHER is a type AOSP knows: it is shown, though the label is read first", () => {
		expect(tel({ label: "F", vCardParams: { type: "other" } })).toEqual({
			lines: ["TEL;TYPE=X-F;TYPE=OTHER:1"],
			issues: [altered("/phones/tel1/label")],
		});
	});

	test("beside a word AOSP does not know, the phone shows that word and no label: said", () => {
		expect(tel({ label: "Mom", features: { text: true } })).toEqual({
			lines: ["TEL;TYPE=TEXT;TYPE=X-Mom:1"],
			issues: [altered("/phones/tel1/features/text"), altered("/phones/tel1/label")],
		});
	});

	test.each([
		...["home", "work", "cell", "car", "pager", "isdn", "other", "voice"],
		...["callback", "company-main", "radio", "tty-tdd", "assistant", "CAR"],
	])("the word %s is a type AOSP knows: beside it a label is not shown", (word) => {
		expect(tel({ label: "Boat", vCardParams: { type: word } }).issues).toEqual([
			altered("/phones/tel1/label"),
		]);
	});

	test("a label that is written is the label: a word x-... kept beside it says nothing more", () => {
		expect(tel({ label: "Boat", vCardParams: { type: "x-old" } })).toEqual({
			lines: ["TEL;TYPE=X-Boat;TYPE=x-old:1"],
			issues: [],
		});
	});

	test("a label that is left out hides behind no type: nothing more is said of it", () => {
		expect(tel({ label: "a,b", contexts: { work: true } })).toEqual({
			lines: ["TEL;TYPE=WORK:1"],
			issues: [refused("/phones/tel1/label")],
		});
	});

	test("a label a word of TYPE cannot hold is left out, and the number written", () => {
		for (const label of ["a,b", 'say "hi"', "a\nb", " "]) {
			expect(tel({ label }), label).toEqual({
				lines: ["TEL:1"],
				issues: [refused("/phones/tel1/label")],
			});
		}
	});

	test("the label Skype reads back as the word of a Skype number, and no label: said", () => {
		expect(tel({ label: "Skype" })).toEqual({
			lines: ["TEL;TYPE=X-Skype:1"],
			issues: [noted("/phones/tel1/label")],
		});
	});

	test("the label Other is a label like another, on a phone and on an email", () => {
		const members = {
			phones: { tel1: { number: "1", label: "Other" } },
			emails: { email1: { address: "a@b.example", label: "other" } },
		};
		expect(android(members)).toEqual({
			lines: ["TEL;TYPE=X-Other:1", "EMAIL;TYPE=X-other:a@b.example"],
			issues: [],
		});
		expect(changes(members)).toEqual([]);
	});

	test("a word x-... the entry kept, with no label, reads back as its label: said", () => {
		expect(tel({ vCardParams: { type: "x-boat" } })).toEqual({
			lines: ["TEL;TYPE=x-boat:1"],
			issues: [noted("/phones/tel1")],
		});
	});

	test("a feature AOSP has no type for is shown as a custom label: said", () => {
		const features = { text: true, video: true, "main-number": true, textphone: true } as const;
		expect(tel({ features })).toEqual({
			lines: ["TEL;TYPE=TEXT;TYPE=VIDEO;TYPE=MAIN;TYPE=TEXTPHONE:1"],
			issues: ["text", "video", "main-number", "textphone"].map((feature) =>
				altered(`/phones/tel1/features/${feature}`),
			),
		});
		expect(changes({ phones: { tel1: { number: "1", features } } })).toEqual([]);
	});

	test("a feature no vCard has a word for has no place", () => {
		expect(tel({ features: { "example.com:satellite": true } })).toEqual({
			lines: ["TEL:1"],
			issues: [noPlace("/phones/tel1/features/example.com:satellite")],
		});
	});

	test("what says nothing of a number is written as held: AOSP formats the digits again", () => {
		for (const number of [
			"+33 6 12 34 56 78",
			"(555) 010-0199",
			"06.12.34.56.78",
			"06/12 34 56 78",
			"*123#",
			"5551234p99w1",
		]) {
			expect(android({ phones: { tel1: { number } } }), number).toEqual({
				lines: [`TEL:${number}`],
				issues: [],
			});
		}
	});

	test("a space around a number and a pause in capitals say nothing either", () => {
		for (const number of [" +33 6 12", "5551234P99W1"]) {
			expect(android({ phones: { tel1: { number } } }).issues, number).toEqual([]);
		}
	});

	test("what AOSP strips of a number is said: letters, an extension, a + that is not first", () => {
		for (const number of [
			"1-800-FLOWERS",
			"555 0100 ext. 12",
			"(+33) 6 12",
			"user@example.com",
		]) {
			expect(android({ phones: { tel1: { number } } }).issues, number).toEqual([
				altered("/phones/tel1/number"),
			]);
		}
	});

	test("a tel: URI is written as its number, which is said: AOSP reads a text", () => {
		expect(android({ phones: { tel1: { number: "tel:+1-555-555-5555;ext=5555" } } })).toEqual({
			lines: ["TEL:+1-555-555-5555"],
			// Another number is another phone to the diff: said of the entry.
			issues: [altered("/phones/tel1")],
		});
	});
});

describe("emails", () => {
	test("the type is HOME, WORK and PREF, a kept CELL, and the label as a custom type", () => {
		const emails = {
			email1: { address: "a@b.example", contexts: { private: true }, pref: 1 },
			email2: { address: "c@d.example", contexts: { work: true } },
			email3: { address: "e@f.example", vCardParams: { type: "cell" } },
			email4: { address: "g@h.example", label: "Club" },
			email5: { address: "i@j.example" },
		} as const;
		expect(android({ emails })).toEqual({
			lines: [
				"EMAIL;TYPE=HOME;TYPE=PREF:a@b.example",
				"EMAIL;TYPE=WORK:c@d.example",
				"EMAIL;TYPE=CELL:e@f.example",
				"EMAIL;TYPE=X-Club:g@h.example",
				"EMAIL:i@j.example",
			],
			issues: [],
		});
		expect(changes({ emails })).toEqual([]);
	});

	test.each([
		["home", { contexts: { private: true } }],
		["work", { contexts: { work: true } }],
		["cell", { vCardParams: { type: "cell" } }],
	])("beside %s too the phone shows the type and no label", (_word, members) => {
		// X-Boat is read first: the type is shown for being one AOSP knows.
		const email1 = { address: "a@b.example", label: "Boat", ...members };
		expect(android({ emails: { email1 } }).issues).toEqual([altered("/emails/email1/label")]);
	});

	test("never INTERNET nor OTHER, which Android would show as a custom label: said", () => {
		const email1 = {
			address: "a@b.example",
			vCardParams: { type: ["internet", "Other", "cell"] },
		};
		expect(android({ emails: { email1 } })).toEqual({
			lines: ["EMAIL;TYPE=CELL:a@b.example"],
			issues: [noPlace("/emails/email1/vCardParams/type")],
		});
	});

	test("a word that is not written hides no label", () => {
		// AOSP would read OTHER before X-Club.
		const email1 = { address: "a@b.example", label: "Club", vCardParams: { type: "other" } };
		expect(android({ emails: { email1 } })).toEqual({
			lines: ["EMAIL;TYPE=X-Club:a@b.example"],
			issues: [noPlace("/emails/email1/vCardParams/type")],
		});
	});

	test("a type of a phone is no type of an email: a label read before it is shown", () => {
		const email1 = { address: "a@b.example", label: "Boat", vCardParams: { type: "pager" } };
		expect(android({ emails: { email1 } })).toEqual({
			lines: ["EMAIL;TYPE=X-Boat;TYPE=PAGER:a@b.example"],
			issues: [],
		});
	});

	test("beside HOME, WORK or CELL the phone shows that type and no label: said", () => {
		const email1 = { address: "a@b.example", contexts: { work: true }, label: "Club" } as const;
		expect(android({ emails: { email1 } })).toEqual({
			lines: ["EMAIL;TYPE=WORK;TYPE=X-Club:a@b.example"],
			issues: [altered("/emails/email1/label")],
		});
	});

	test("a fax is one of the type beside it on a phone only: on an email it is a word like another", () => {
		// AOSP reads FAX before X-Office, and shows it as the label.
		const email1 = { address: "a@b.example", label: "Office", vCardParams: { type: "fax" } };
		expect(android({ emails: { email1 } }).issues).toEqual([altered("/emails/email1/label")]);
	});
});

describe("a label that is a word of Apple's own list", () => {
	test("is written as its text: that it is one has no place", () => {
		const word = "remileduc.github.io:builtinLabel";
		const card = {
			phones: { tel1: { number: "1", label: "School", [word]: "School" } },
			relatedTo: { Ann: { "remileduc.github.io:label": "Daughter", [word]: "Daughter" } },
		};
		expect(android(card)).toEqual({
			lines: ["TEL;TYPE=X-School:1", `${ROW}relation;Ann;0;Daughter${TAIL}`],
			issues: [noPlace(`/phones/tel1/${word}`), noPlace(`/relatedTo/Ann/${word}`)],
		});
	});
});

describe("addresses", () => {
	const HOME = {
		components: [
			{ kind: "name", value: "1 Main St" },
			{ kind: "locality", value: "Springfield" },
			{ kind: "region", value: "IL" },
			{ kind: "postcode", value: "62701" },
			{ kind: "country", value: "USA" },
		],
	} as const;
	const home = (members: object = {}) =>
		android({ addresses: { adr1: { ...HOME, components: [...HOME.components], ...members } } });
	const LINE = ";;1 Main St;Springfield;IL;62701;USA";

	test("an address is an ADR of seven components, typed as the emails are", () => {
		const addresses = {
			adr1: {
				...HOME,
				components: [...HOME.components],
				contexts: { private: true },
				pref: 1,
			},
			adr2: {
				components: [
					{ kind: "postOfficeBox", value: "PO Box 1" },
					{ kind: "apartment", value: "Apt 2" },
					{ kind: "name", value: "3 Oak St\nBuilding B" },
				],
				contexts: { work: true },
				"remileduc.github.io:label": "Warehouse",
			},
		} as const;
		const { lines, issues } = android({ addresses });
		expect(lines).toEqual([
			`ADR;TYPE=HOME;TYPE=PREF:${LINE}`,
			String.raw`ADR;TYPE=WORK;TYPE=X-Warehouse:PO Box 1;Apt 2;3 Oak St\nBuilding B;;;;`,
		]);
		// AOSP shows an extended address at the end of the street, and beside WORK no label.
		expect(issues).toEqual([
			altered("/addresses/adr2/components"),
			altered("/addresses/adr2/remileduc.github.io:label"),
		]);
		expect(changes({ addresses })).toEqual([]);
	});

	test("a kept other is X-OTHER, without which AOSP reads the address as one of home", () => {
		expect(home({ vCardParams: { type: "other" } })).toEqual({
			lines: [`ADR;TYPE=X-OTHER:${LINE}`],
			issues: [],
		});
		const addresses = {
			adr1: { ...HOME, components: [...HOME.components], vCardParams: { type: "other" } },
		};
		expect(changes({ addresses })).toEqual([]);
	});

	test.each([
		["home", { contexts: { private: true } }],
		["work", { contexts: { work: true } }],
		["company", { vCardParams: { type: "company" } }],
	])("beside %s the phone shows the type and not the label of an address", (_word, members) => {
		expect(home({ "remileduc.github.io:label": "Cabin", ...members }).issues).toEqual([
			altered("/addresses/adr1/remileduc.github.io:label"),
		]);
	});

	test("beside a context AOSP has no type for, the phone shows that word and no label: said", () => {
		expect(home({ "remileduc.github.io:label": "Barn", contexts: { billing: true } })).toEqual({
			lines: [`ADR;TYPE=BILLING;TYPE=X-Barn:${LINE}`],
			issues: [altered("/addresses/adr1/remileduc.github.io:label")],
		});
	});

	test("beside DOM, INTL or PARCEL, which AOSP reads past, the label is shown", () => {
		for (const type of ["dom", "intl", "parcel"]) {
			const { issues } = home({
				"remileduc.github.io:label": "Chalet",
				vCardParams: { type },
			});
			expect(issues).toEqual([]);
		}
	});

	test("the label Other of an address reads back as its type Other, and no label: said", () => {
		expect(home({ "remileduc.github.io:label": "Other" })).toEqual({
			lines: [`ADR;TYPE=X-Other:${LINE}`],
			issues: [noted("/addresses/adr1/remileduc.github.io:label")],
		});
	});

	test("a kept OTHER is X-OTHER in any case", () => {
		expect(home({ vCardParams: { type: "OTHER" } }).lines).toEqual([
			`ADR;TYPE=X-OTHER:${LINE}`,
		]);
	});

	test("a kept X-OTHER, which no import leaves on an address, reads back as other: said", () => {
		expect(home({ vCardParams: { type: "X-OTHER" } })).toEqual({
			lines: [`ADR;TYPE=X-OTHER:${LINE}`],
			issues: [noted("/addresses/adr1/vCardParams/type")],
		});
	});

	test("an address of empty texts alone is said once, at the entry", () => {
		const adr1 = { components: [{ kind: "locality", value: "" }], full: "" };
		expect(android({ addresses: { adr1 } })).toEqual({
			lines: [],
			issues: [noPlace("/addresses/adr1")],
		});
	});

	test("the address in full, the country code, the coordinates and the zone have no place", () => {
		const members = {
			full: "1 Main St, Springfield",
			countryCode: "US",
			coordinates: "geo:39.78,-89.65",
			timeZone: "America/Chicago",
		};
		expect(home(members)).toEqual({
			lines: [`ADR:${LINE}`],
			issues: ["full", "countryCode", "coordinates", "timeZone"].map((member) =>
				noPlace(`/addresses/adr1/${member}`),
			),
		});
	});

	test("an address in full that has no component is written as its street: said", () => {
		const addresses = {
			adr1: { full: "1 Main St\nSpringfield", contexts: { work: true } },
		} as const;
		expect(android({ addresses })).toEqual({
			lines: [String.raw`ADR;TYPE=WORK:;;1 Main St\nSpringfield;;;;`],
			issues: [altered("/addresses/adr1")],
		});
	});

	test("an address that says where by no text at all has no place", () => {
		const addresses = { adr1: { coordinates: "geo:39.78,-89.65", countryCode: "US" } };
		expect(android({ addresses })).toEqual({ lines: [], issues: [noPlace("/addresses/adr1")] });
	});

	test("an address whose components are of no kind an ADR has is not written", () => {
		const adr1 = { components: [{ kind: "example.com:planet", value: "Mars" }] };
		expect(android({ addresses: { adr1 } })).toEqual({
			lines: [],
			issues: [noPlace("/addresses/adr1/components"), noPlace("/addresses/adr1")],
		});
	});

	test("the components RFC 9554 added are joined into the street and the extended address", () => {
		const adr1 = {
			components: [
				{ kind: "number", value: "54321" },
				{ kind: "name", value: "Oak St" },
				{ kind: "floor", value: "5" },
				{ kind: "room", value: "12" },
				{ kind: "locality", value: "Reston" },
			],
		} as const;
		expect(android({ addresses: { adr1: { components: [...adr1.components] } } })).toEqual({
			lines: ["ADR:;12 5;54321 Oak St;Reston;;;"],
			issues: [altered("/addresses/adr1"), altered("/addresses/adr1/components")],
		});
	});

	test("the details of a street are read before the town: that order is none to lose", () => {
		const adr1 = {
			isOrdered: true,
			components: [
				{ kind: "number", value: "54321" },
				{ kind: "name", value: "Oak St" },
				{ kind: "locality", value: "Reston" },
			],
		};
		expect(android({ addresses: { adr1 } })).toEqual({
			lines: ["ADR:;;54321 Oak St;Reston;;;"],
			issues: [altered("/addresses/adr1"), noPlace("/addresses/adr1/isOrdered")],
		});
	});

	test("a pronunciation has no place, nor the script it is said in", () => {
		const adr1 = {
			components: [{ kind: "locality", value: "東京", phonetic: "トーキョー" }],
			phoneticScript: "Kana",
		} as const;
		expect(
			android({ addresses: { adr1: { ...adr1, components: [...adr1.components] } } }),
		).toEqual({
			lines: ["ADR:;;;東京;;;"],
			issues: [
				noPlace("/addresses/adr1/components/0/phonetic"),
				noPlace("/addresses/adr1/phoneticScript"),
			],
		});
	});
});

describe("organizations and titles", () => {
	test("ORG is the company and its department, followed by the TITLE that names it", () => {
		const members = {
			organizations: {
				org1: { name: "ABC, Inc.", units: [{ name: "Sales" }] },
				org2: { name: "XYZ" },
			},
			titles: {
				title1: { name: "Chief", kind: "title", organizationId: "org2" },
				title2: { name: "Director", kind: "title", organizationId: "org1" },
			},
		};
		expect(android(members)).toEqual({
			lines: [String.raw`ORG:ABC\, Inc.;Sales`, "TITLE:Director", "ORG:XYZ", "TITLE:Chief"],
			// The order says the link to the phone alone: the import links one title of one ORG.
			issues: [
				noPlace("/titles/title2/organizationId"),
				noPlace("/titles/title1/organizationId"),
			],
		});
	});

	test("an organization a title names goes before one that has none: AOSP pairs them by order", () => {
		const members = {
			organizations: { org1: { name: "First" }, org2: { name: "Second" } },
			titles: { title1: { name: "Boss", organizationId: "org2" } },
		};
		expect(android(members).lines).toEqual(["ORG:Second", "TITLE:Boss", "ORG:First"]);
	});

	test("the title of the one organization of a Card reads back linked: nothing is said", () => {
		const members = {
			organizations: { org1: { name: "ABC" } },
			titles: { title1: { name: "Director", kind: "title", organizationId: "org1" } },
		};
		expect(android(members)).toEqual({ lines: ["ORG:ABC", "TITLE:Director"], issues: [] });
		expect(changes(members)).toEqual([]);
	});

	test("a title of no organization, in a Card of one, reads back as held in it: said", () => {
		const members = {
			organizations: { org1: { name: "ABC" } },
			titles: { title1: { name: "Director" } },
		};
		expect(android(members)).toEqual({
			lines: ["ORG:ABC", "TITLE:Director"],
			issues: [noted("/titles/title1")],
		});
	});

	test("every title of an organization is written, the first after it and the others after all", () => {
		const organizations = { org1: { name: "ABC" } };
		const titles = {
			title1: { name: "Director", organizationId: "org1" },
			title2: { name: "Founder", organizationId: "org1" },
		};
		expect(android({ organizations, titles })).toEqual({
			lines: ["ORG:ABC", "TITLE:Director", "TITLE:Founder"],
			// Two titles of one organization are linked by no import.
			issues: [
				noPlace("/titles/title1/organizationId"),
				noPlace("/titles/title2/organizationId"),
			],
		});
		const loose = { ...titles, title2: { name: "Founder" } };
		expect(android({ organizations, titles: loose })).toEqual({
			lines: ["ORG:ABC", "TITLE:Director", "TITLE:Founder"],
			issues: [noPlace("/titles/title1/organizationId")],
		});
	});

	test("a role, a sort key and a second unit shown apart have no place on a phone", () => {
		const members = {
			organizations: {
				org1: { name: "ABC", sortAs: "abc", units: [{ name: "Sales" }, { name: "East" }] },
			},
			titles: { title1: { name: "Buyer", kind: "role" } },
		};
		expect(android(members)).toEqual({
			lines: ["ORG:ABC;Sales;East"],
			issues: [
				noPlace("/titles/title1"),
				altered("/organizations/org1/units"),
				noPlace("/organizations/org1/sortAs"),
			],
		});
	});

	test("an organization of no name and no unit is not written", () => {
		const organizations = { org1: { units: [{ name: "" }] } };
		expect(android({ organizations })).toEqual({
			lines: [],
			issues: [noPlace("/organizations/org1/units"), refused("/organizations/org1")],
		});
	});

	test("a title that names an organization the Card has not is one of none: said", () => {
		const titles = { title1: { name: "Director", organizationId: "org9" } };
		expect(android({ titles })).toEqual({
			lines: ["TITLE:Director"],
			issues: [refused("/titles/title1/organizationId")],
		});
	});
});

describe("anniversaries", () => {
	const day = (year: number | undefined, month: number, date: number) => ({
		...(year === undefined ? {} : { year }),
		month,
		day: date,
	});

	test("the last birth is BDAY, and every other date the row AOSP writes for it", () => {
		const anniversaries = {
			date1: { kind: "birth", date: day(1990, 4, 15) },
			date2: { kind: "wedding", date: day(2015, 6, 20) },
			date3: { kind: "birth", date: day(1991, 5, 16) },
			date4: { kind: "remileduc.github.io:other", date: day(2001, 1, 2) },
			date5: {
				kind: "remileduc.github.io:other",
				date: day(2002, 2, 3),
				"remileduc.github.io:label": "Graduation",
			},
		} as const;
		expect(android({ anniversaries })).toEqual({
			lines: [
				// A row before the BDAY: of two birthdays AOSP writes back the first it holds.
				`${ROW}contact_event;1990-04-15;3;${TAIL}`,
				`${ROW}contact_event;2015-06-20;1;${TAIL}`,
				"BDAY:1991-05-16",
				`${ROW}contact_event;2001-01-02;2;${TAIL}`,
				`${ROW}contact_event;2002-02-03;0;Graduation${TAIL}`,
			],
			issues: [],
		});
		expect(changes({ anniversaries })).toEqual([]);
	});

	test("a date without a year is written as AOSP writes one, in a line and in a row", () => {
		const anniversaries = {
			date1: { kind: "birth", date: day(undefined, 4, 15) },
			date2: { kind: "wedding", date: day(undefined, 6, 20) },
		} as const;
		expect(android({ anniversaries }).lines).toEqual([
			"BDAY:--04-15",
			`${ROW}contact_event;--06-20;1;${TAIL}`,
		]);
		expect(changes({ anniversaries })).toEqual([]);
	});

	test("a death, the place of a date and the label of a date that has a type have no place", () => {
		const anniversaries = {
			date1: { kind: "death", date: day(2020, 1, 1) },
			date2: { kind: "birth", date: day(1990, 4, 15), place: { full: "Paris" } },
			date3: {
				kind: "wedding",
				date: day(2015, 6, 20),
				"remileduc.github.io:label": "Civil",
			},
		} as const;
		expect(android({ anniversaries })).toEqual({
			lines: ["BDAY:1990-04-15", `${ROW}contact_event;2015-06-20;1;${TAIL}`],
			issues: [
				noPlace("/anniversaries/date1"),
				noPlace("/anniversaries/date2/place"),
				noPlace("/anniversaries/date3/remileduc.github.io:label"),
			],
		});
	});

	test("a point in time is written as its day, which is said", () => {
		const date = { "@type": "Timestamp", utc: "1990-04-15T08:30:00Z" } as const;
		expect(android({ anniversaries: { date1: { kind: "birth", date } } })).toEqual({
			lines: ["BDAY:1990-04-15"],
			issues: [altered("/anniversaries/date1")],
		});
	});

	test("what a point in time has more than vCard writes is said where it is, at its utc", () => {
		const date = { "@type": "Timestamp", utc: "2026-12-17T10:00:00.5Z" };
		expect(android({ anniversaries: { date1: { kind: "wedding", date } } })).toEqual({
			lines: [`${ROW}contact_event;2026-12-17;1;${TAIL}`],
			issues: [altered("/anniversaries/date1/date/utc"), altered("/anniversaries/date1")],
		});
	});

	test("a row says no calendar and has no parameter: both are said", () => {
		const date2 = {
			kind: "wedding",
			date: { ...day(2015, 6, 20), calendarScale: "gregorian" },
			vCardParams: { "x-a": "1" },
		} as const;
		const date1 = {
			kind: "birth",
			date: { ...day(1990, 4, 15), calendarScale: "gregorian" },
		} as const;
		expect(android({ anniversaries: { date1, date2 } })).toEqual({
			lines: [
				"BDAY;CALSCALE=gregorian:1990-04-15",
				`${ROW}contact_event;2015-06-20;1;${TAIL}`,
			],
			issues: [
				noPlace("/anniversaries/date2/date/calendarScale"),
				noPlace("/anniversaries/date2/vCardParams"),
			],
		});
	});

	test("a semicolon in the label of a date is a space too: said at the label", () => {
		const date1 = {
			kind: "remileduc.github.io:other",
			date: day(2001, 1, 2),
			"remileduc.github.io:label": "a;b",
		} as const;
		expect(android({ anniversaries: { date1 } })).toEqual({
			lines: [`${ROW}contact_event;2001-01-02;0;a b${TAIL}`],
			issues: [altered("/anniversaries/date1/remileduc.github.io:label")],
		});
	});

	test("the year 1604 reads back as no year, being the one Apple writes for none: said", () => {
		const date1 = { kind: "wedding", date: { year: 1604, month: 6, day: 20 } };
		expect(android({ anniversaries: { date1 } })).toEqual({
			lines: [`${ROW}contact_event;1604-06-20;1;${TAIL}`],
			issues: [altered("/anniversaries/date1")],
		});
	});

	test("a date no calendar has is left out: a last birth that is one leaves the others rows", () => {
		const anniversaries = {
			date1: { kind: "birth", date: day(1990, 2, 30) },
			date2: { kind: "birth", date: day(1991, 5, 16) },
		} as const;
		expect(android({ anniversaries })).toEqual({
			lines: ["BDAY:1991-05-16"],
			issues: [refused("/anniversaries/date1")],
		});
		const { date1, date2 } = anniversaries;
		// AOSP reads a birthday from a row as from the line.
		expect(android({ anniversaries: { date1: date2, date2: date1 } })).toEqual({
			lines: [`${ROW}contact_event;1991-05-16;3;${TAIL}`],
			issues: [refused("/anniversaries/date2")],
		});
	});
});

describe("relations", () => {
	test("a relation is a row of the type Android has for its kind, one row a kind", () => {
		const relatedTo = {
			Ann: { relation: { "remileduc.github.io:mother": true } },
			Bob: { relation: { friend: true, spouse: true } },
			Cy: {},
		} as const;
		expect(android({ relatedTo })).toEqual({
			lines: [
				`${ROW}relation;Ann;8;${TAIL}`,
				`${ROW}relation;Bob;6;${TAIL}`,
				`${ROW}relation;Bob;14;${TAIL}`,
				`${ROW}relation;Cy;0;${TAIL}`,
			],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("a relation of no kind takes its label in a custom row", () => {
		const relatedTo = { Dee: { "remileduc.github.io:label": "Godmother" } };
		expect(android({ relatedTo })).toEqual({
			lines: [`${ROW}relation;Dee;0;Godmother${TAIL}`],
			issues: [],
		});
		expect(changes({ relatedTo })).toEqual([]);
	});

	test("a kind Android has no type for is the label of a custom row: said", () => {
		expect(
			android({ relatedTo: { Ed: { relation: { sibling: true, colleague: true } } } }),
		).toEqual({
			lines: [`${ROW}relation;Ed;0;sibling\\, colleague${TAIL}`],
			// The entry gains a label: said of the entry, once a kind.
			issues: [altered("/relatedTo/Ed"), altered("/relatedTo/Ed")],
		});
		const labelled = {
			relation: { sibling: true },
			"remileduc.github.io:label": "Twin",
		} as const;
		expect(android({ relatedTo: { Ed: labelled } })).toEqual({
			lines: [`${ROW}relation;Ed;0;Twin${TAIL}`],
			issues: [altered("/relatedTo/Ed/relation/sibling")],
		});
	});

	test("beside a kind that has a type, one that has none and the label have no place", () => {
		const Ed = {
			relation: { sibling: true, friend: true },
			"remileduc.github.io:label": "Twin",
			vCardParams: { pref: "1" },
		} as const;
		expect(android({ relatedTo: { Ed } })).toEqual({
			lines: [`${ROW}relation;Ed;6;${TAIL}`],
			issues: [
				noPlace("/relatedTo/Ed/relation/sibling"),
				noPlace("/relatedTo/Ed/vCardParams"),
				noPlace("/relatedTo/Ed/remileduc.github.io:label"),
			],
		});
	});

	test("a relation to a card, by its URI, names no person: no place", () => {
		const relatedTo = {
			"urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af": { relation: { friend: true } },
		};
		expect(android({ relatedTo })).toEqual({
			lines: [],
			issues: [noPlace("/relatedTo/urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af")],
		});
	});

	test("a name longer than a key the import reads is left out, as in every profile", () => {
		const name = "n".repeat(256);
		expect(android({ relatedTo: { [name]: { relation: { friend: true } } } })).toEqual({
			lines: [],
			issues: [refused(`/relatedTo/${name}`)],
		});
	});

	test("a relation to a blank name is no row to the import: left out", () => {
		expect(android({ relatedTo: { " ": { relation: { friend: true } } } })).toEqual({
			lines: [],
			issues: [refused("/relatedTo/ ")],
		});
	});

	test("a second relation to one name, kept as its line, reaches no phone: said", () => {
		const { cards } = importVCards(
			[
				"BEGIN:VCARD",
				"VERSION:2.1",
				`${ROW}relation;Jane;14;${TAIL}`,
				`${ROW}relation;Jane;0;Emergency${TAIL}`,
				"END:VCARD",
				"",
			].join("\r\n"),
		);
		const { text, issues } = exportVCards(cards, { profile: "android" });
		expect(text).toContain(`${ROW}relation;Jane;14;${TAIL}`);
		expect(text).toContain("item1.RELATED;VALUE=text;TYPE=x-custom:Jane");
		expect(said(issues)).toEqual([altered("/vCardProps/0")]);
	});

	test("a semicolon in the kind a custom row is labelled with is said of the entry", () => {
		expect(android({ relatedTo: { Oz: { relation: { "x;y": true } } } })).toEqual({
			lines: [`${ROW}relation;Oz;0;x y${TAIL}`],
			issues: [altered("/relatedTo/Oz"), altered("/relatedTo/Oz")],
		});
	});

	test("a semicolon in the label of a custom row is said at the label", () => {
		expect(android({ relatedTo: { Oz: { "remileduc.github.io:label": "x;y" } } })).toEqual({
			lines: [`${ROW}relation;Oz;0;x y${TAIL}`],
			issues: [altered("/relatedTo/Oz/remileduc.github.io:label")],
		});
	});

	test("the rows stay in the order of the Card, a custom one before a typed one", () => {
		const relatedTo = {
			Cy: {},
			Ann: { relation: { "remileduc.github.io:mother": true } },
		} as const;
		expect(android({ relatedTo }).lines).toEqual([
			`${ROW}relation;Cy;0;${TAIL}`,
			`${ROW}relation;Ann;8;${TAIL}`,
		]);
	});

	test("the pointer of a relation escapes its name", () => {
		expect(android({ relatedTo: { "A/B": { relation: { sibling: true } } } })).toEqual({
			lines: [`${ROW}relation;A/B;0;sibling${TAIL}`],
			issues: [altered("/relatedTo/A~1B")],
		});
	});

	test("a semicolon in a name would split the row: written as a space, which is said", () => {
		expect(android({ relatedTo: { "Doe; Jane": { relation: { friend: true } } } })).toEqual({
			lines: [`${ROW}relation;Doe  Jane;6;${TAIL}`],
			issues: [altered("/relatedTo/Doe; Jane")],
		});
	});
});

describe("online services", () => {
	const impp = (service: string | undefined, uri: string, members: object = {}) => ({
		os1: { ...(service === undefined ? {} : { service }), uri, vCardName: "impp", ...members },
	});

	test.each([
		["AIM", "aim:jane", "X-AIM:jane"],
		["MSN", "msnim:jane@example.com", "X-MSN:jane@example.com"],
		["Yahoo", "ymsgr:jane", "X-YAHOO:jane"],
		["ICQ", "icq:12345", "X-ICQ:12345"],
		["Jabber", "xmpp:jane@example.com", "X-JABBER:jane@example.com"],
		["Skype", "skype:jane.doe", "X-SKYPE-USERNAME:jane.doe"],
		["GoogleTalk", "xmpp:jane%20doe@example.com", "X-GOOGLE-TALK:jane doe@example.com"],
	])(
		"an account of %s is the legacy property AOSP reads, its handle decoded",
		(service, uri, line) => {
			const onlineServices = impp(service, uri);
			expect(android({ onlineServices })).toEqual({ lines: [line], issues: [] });
			expect(changes({ onlineServices })).toEqual([]);
		},
	);

	test.each([
		["QQ", "qq:12345", "X-QQ:12345"],
		["NetMeeting", "callto:jane", "X-NETMEETING:jane"],
	])("an account of %s is written though AOSP reads none: said", (service, uri, line) => {
		const onlineServices = impp(service, uri);
		expect(android({ onlineServices })).toEqual({
			lines: [line],
			issues: [altered("/onlineServices/os1")],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test.each([
		["xmpp:jane@example.com", "X-JABBER:jane@example.com"],
		["skype:jane.doe", "X-SKYPE-USERNAME:jane.doe"],
	])("an account of no service is the property AOSP reads for its scheme: %s", (uri, line) => {
		// It reads back with the service of that property: said of the entry.
		expect(android({ onlineServices: impp(undefined, uri) })).toEqual({
			lines: [line],
			issues: [noted("/onlineServices/os1")],
		});
	});

	test("the scheme of an account of no service is one in any case", () => {
		// It reads back in small letters, as another address: said too.
		expect(android({ onlineServices: impp(undefined, "XMPP:jane@example.com") })).toEqual({
			lines: ["X-JABBER:jane@example.com"],
			issues: [altered("/onlineServices/os1"), noted("/onlineServices/os1")],
		});
	});

	test("the accounts stay in the order of the Card, a sip: address among them", () => {
		const onlineServices = {
			os1: { uri: "sip:jane@example.com", vCardName: "impp" },
			os2: { service: "AIM", uri: "aim:jane", vCardName: "impp" },
		};
		expect(android({ onlineServices }).lines).toEqual([
			"IMPP:sip:jane@example.com",
			"X-AIM:jane",
		]);
	});

	test("a sip: address is the one IMPP AOSP reads", () => {
		const onlineServices = impp(undefined, "sip:jane@example.com", {
			contexts: { work: true },
		});
		expect(android({ onlineServices })).toEqual({
			lines: ["IMPP;TYPE=WORK:sip:jane@example.com"],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("the scheme of a sip: address is one in any case", () => {
		expect(android({ onlineServices: impp(undefined, "SIP:jane@example.com") })).toEqual({
			lines: ["IMPP:SIP:jane@example.com"],
			issues: [],
		});
	});

	test("the context, the first rank and the label are written as AOSP writes them", () => {
		const members = { contexts: { private: true }, pref: 1, label: "Gaming" };
		const onlineServices = impp("Skype", "skype:jane", members);
		expect(android({ onlineServices })).toEqual({
			lines: ["X-SKYPE-USERNAME;TYPE=HOME;TYPE=X-Gaming;TYPE=PREF:jane"],
			issues: [],
		});
		expect(changes({ onlineServices })).toEqual([]);
	});

	test("an address the property would not give back is said, and so is another name of the service", () => {
		// Apple writes an ICQ account with the scheme of AIM.
		expect(android({ onlineServices: impp("ICQ", "aim:12345") })).toEqual({
			lines: ["X-ICQ:12345"],
			issues: [altered("/onlineServices/os1")],
		});
		expect(android({ onlineServices: impp("skype", "skype:jane") })).toEqual({
			lines: ["X-SKYPE-USERNAME:jane"],
			issues: [noted("/onlineServices/os1/service")],
		});
	});

	test("an address that is no percent-encoding is its own handle", () => {
		expect(android({ onlineServices: impp("AIM", "aim:100%jane") })).toEqual({
			lines: ["X-AIM:100%jane"],
			// It reads back encoded, as another address.
			issues: [altered("/onlineServices/os1")],
		});
	});

	test("an account of any other service, a profile and a user name alone have no place", () => {
		const onlineServices = {
			os1: { service: "Signal", uri: "sgnl:jane", vCardName: "impp" },
			os2: { service: "Skype", uri: "skype:jane" },
			os3: { service: "Mastodon", user: "@jane@example.com" },
			// No service, and a scheme of no property AOSP reads.
			os4: { uri: "callto:jane", vCardName: "impp" },
			// A scheme that only ends in sip is not sip:.
			os5: { uri: "msip:jane", vCardName: "impp" },
		};
		expect(android({ onlineServices })).toEqual({
			lines: [],
			issues: ["os1", "os2", "os3", "os4", "os5"].map((id) =>
				noPlace(`/onlineServices/${id}`),
			),
		});
	});

	test("the user name beside an address has no place, and an address of no handle is no account", () => {
		expect(android({ onlineServices: impp("AIM", "aim:jane", { user: "Jane" }) })).toEqual({
			lines: ["X-AIM:jane"],
			issues: [noPlace("/onlineServices/os1/user")],
		});
		for (const uri of ["aim:", "aim:%20"]) {
			expect(android({ onlineServices: impp("AIM", uri) }), uri).toEqual({
				lines: [],
				issues: [refused("/onlineServices/os1")],
			});
		}
	});
});

describe("media, links and notes", () => {
	// A JPEG of nothing but its first bytes.
	const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

	test("a photo held in the Card is a PHOTO of inline base64, its type first", () => {
		const media = { res1: { kind: "photo", uri: JPEG, pref: 1 } } as const;
		expect(android({ media })).toEqual({
			lines: ["PHOTO;ENCODING=b;TYPE=JPEG;TYPE=PREF:/9j/4AAQSkZJRg=="],
			issues: [],
		});
		expect(changes({ media })).toEqual([]);
	});

	test("the media type of a photo is the one of its data: said, and another one has no place", () => {
		const photo = (members: object) =>
			android({ media: { res1: { kind: "photo", ...members } } });
		const line = "PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRg==";
		// The line says the type once, as the URI read back does: the member does not come back.
		expect(photo({ uri: JPEG, mediaType: "image/jpeg" })).toEqual({
			lines: [line],
			issues: [noted("/media/res1/mediaType")],
		});
		expect(
			changes({ media: { res1: { kind: "photo", uri: JPEG, mediaType: "image/jpeg" } } }),
		).toEqual([{ op: "remove", path: "/media/res1/mediaType", before: "image/jpeg" }]);
		expect(photo({ uri: JPEG, mediaType: "image/png" })).toEqual({
			lines: [line],
			issues: [noPlace("/media/res1/mediaType")],
		});
		// Data that says no type of its own takes the one the Card says.
		const untyped = "data:;base64,/9j/4AAQSkZJRg==";
		expect(photo({ uri: untyped, mediaType: "image/jpeg" })).toEqual({
			lines: [line],
			issues: [],
		});
	});

	test("a photo to fetch, a logo and a sound have no place", () => {
		const media = {
			res1: { kind: "photo", uri: "https://example.com/jane.jpg" },
			res2: { kind: "logo", uri: JPEG },
			res3: { kind: "sound", uri: "data:audio/wav;base64,UklGRg==" },
		} as const;
		expect(android({ media })).toEqual({
			lines: [],
			issues: ["res1", "res2", "res3"].map((id) => noPlace(`/media/${id}`)),
		});
	});

	test("the label and the context of a photo have no place: AOSP reads its first type as the format", () => {
		const res1 = {
			kind: "photo",
			uri: JPEG,
			label: "Badge",
			contexts: { work: true },
		} as const;
		expect(android({ media: { res1 } }).issues).toEqual([
			noPlace("/media/res1/label"),
			noPlace("/media/res1/contexts"),
		]);
	});

	test("a word x-... a link kept reads back as its label, AOSP writing none for it: said", () => {
		const links = {
			l1: { uri: "https://example.com", label: "Boat", vCardParams: { type: "x-ship" } },
		};
		expect(android({ links })).toEqual({
			lines: ["URL;TYPE=x-ship:https://example.com"],
			issues: [noted("/links/l1"), noPlace("/links/l1/label")],
		});
		expect(changes({ links })).toEqual([
			{ op: "replace", path: "/links/l1/label", before: "Boat", after: "ship" },
			{ op: "remove", path: "/links/l1/vCardParams/type", before: "x-ship" },
		]);
		// Said of a link that holds no label too: the import reads one on a URL all the same.
		const bare = { l1: { uri: "https://example.com", vCardParams: { type: "x-ship" } } };
		expect(android({ links: bare }).issues).toEqual([noted("/links/l1")]);
	});

	test("a link is a URL: AOSP has one kind of website, and reads nothing else of it", () => {
		const links = {
			link1: { uri: "https://example.com", contexts: { work: true }, pref: 1 },
			link2: { uri: "https://example.org/contact", kind: "contact", label: "Form" },
		} as const;
		expect(android({ links })).toEqual({
			lines: ["URL:https://example.com", "URL:https://example.org/contact"],
			issues: [
				noPlace("/links/link1/contexts"),
				noPlace("/links/link1/pref"),
				noPlace("/links/link2/kind"),
				noPlace("/links/link2/label"),
			],
		});
	});

	test("a note of no text is not written", () => {
		expect(android({ notes: { note1: { note: "" } } })).toEqual({
			lines: [],
			issues: [noPlace("/notes/note1")],
		});
	});

	test("a note is a NOTE; who wrote it and when have no place", () => {
		const note1 = {
			note: "Likes tea,\nno sugar",
			created: "2026-12-17T00:00:00Z",
			author: { name: "A" },
		};
		expect(android({ notes: { note1 } })).toEqual({
			lines: [String.raw`NOTE:Likes tea\,\nno sugar`],
			issues: [noPlace("/notes/note1/created"), noPlace("/notes/note1/author")],
		});
	});
});

describe("an entry of an empty text", () => {
	test("is not written, in any map: said of the entry", () => {
		const members = {
			nicknames: { nick1: { name: "" } },
			titles: { title1: { name: "" } },
			phones: { tel1: { number: "" } },
			emails: { email1: { address: "" } },
			links: { link1: { uri: "" } },
		};
		expect(android(members)).toEqual({
			lines: [],
			issues: [
				noPlace("/nicknames/nick1"),
				noPlace("/titles/title1"),
				noPlace("/phones/tel1"),
				noPlace("/emails/email1"),
				noPlace("/links/link1"),
			],
		});
	});
});

describe("the kind of a Card", () => {
	test("a group is left out whole, with a warning: Android would import it as a contact", () => {
		const group = cardOf({
			kind: "group",
			name: { full: "The Does" },
			members: { "urn:uuid:1": true },
		});
		const { text, issues } = exportVCards([group], { profile: "android" });
		expect(text).toBe("");
		expect(said(issues)).toEqual([{ severity: "warning", code: "not-exported", path: "" }]);
	});

	test("any other kind has no place, nor have the members of a Card that is no group", () => {
		for (const kind of ["individual", "org", "location", "device", "application"] as const) {
			expect(android({ kind, members: { "urn:uuid:1": true } }).issues, kind).toEqual([
				noPlace("/kind"),
				noPlace("/members"),
			]);
		}
	});
});

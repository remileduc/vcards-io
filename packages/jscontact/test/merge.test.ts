import { describe, expect, test } from "vitest";
import {
	type Card,
	type JCardProp,
	jsonPointer,
	localize,
	type MergeOptions,
	mergeCards,
	validateCard,
} from "../src/index.js";
import { MAX_CARD_NODES } from "../src/validate.js";
import { card, containers, frozen, told } from "./helpers/card-cases.js";

const B: MergeOptions = { prefer: "b" };

/** The merged Card, which the test expects to be one. */
function merged(a: Card, b: Card, opts?: MergeOptions): Card {
	const result = mergeCards(a, b, opts);
	expect(result.issues).toEqual([]);
	if (result.card === null) throw new Error("mergeCards returned no Card");
	return result.card;
}

/** What a merge that made a Card returns. */
const outcome = (merged: Card, conflicts: unknown[] = [], preferred = "a") => ({
	card: merged,
	conflicts,
	preferred,
	issues: [],
});

const given = (value: string) => ({ kind: "given", value }) as const;

describe("the union of two Cards", () => {
	test("an entry only B has goes after those of A, under its Id when A leaves it free", () => {
		const a = card({ phones: { tel1: { number: "1" }, tel2: { number: "2" } } });
		const b = card({
			phones: { x: { number: "4" }, tel1: { number: "3" }, tel2: { number: "2" } },
		});
		const result = mergeCards(a, b);
		expect(result.card).toEqual(
			card({
				phones: {
					tel1: { number: "1" },
					tel2: { number: "2" },
					x: { number: "4" },
					tel3: { number: "3" },
				},
			}),
		);
		expect(Object.keys(result.card?.phones ?? {})).toEqual(["tel1", "tel2", "x", "tel3"]);
		expect(result).toMatchObject({ conflicts: [], preferred: "a", issues: [] });
	});

	test("two entries of one identity are one, with the members of both", () => {
		const a = card({
			phones: { tel1: { number: "+33 1", contexts: { work: true }, label: "desk" } },
		});
		const b = card({
			phones: {
				p: {
					number: "+331",
					contexts: { private: true },
					features: { voice: true },
					label: "desk",
				},
			},
		});
		const result = mergeCards(a, b);
		expect(result.card).toEqual(
			card({
				phones: {
					tel1: {
						number: "+33 1",
						contexts: { work: true, private: true },
						label: "desk",
						features: { voice: true },
					},
				},
			}),
		);
		expect(result.conflicts).toEqual([
			{ path: "/phones/tel1/number", op: "replace", before: "+33 1", after: "+331" },
		]);
	});

	test("a value only one side has is taken: a string, an object, a list, an unknown property", () => {
		const a = card({
			kind: "individual",
			name: { full: "John" },
			"example.com:a": { deep: [1] },
		});
		const b = card({
			language: "en",
			name: { components: [given("John")], isOrdered: true },
			speakToAs: { grammaticalGender: "neuter" },
			"example.com:b": { deep: [2] },
		});
		const both = card({
			kind: "individual",
			language: "en",
			name: { full: "John", components: [given("John")], isOrdered: true },
			speakToAs: { grammaticalGender: "neuter" },
			"example.com:a": { deep: [1] },
			"example.com:b": { deep: [2] },
		});
		expect(mergeCards(a, b)).toEqual({ card: both, conflicts: [], preferred: "a", issues: [] });
		expect(mergeCards(b, a)).toEqual({ card: both, conflicts: [], preferred: "a", issues: [] });
	});

	test("the properties of A keep their order, those only B has follow", () => {
		const a = card({ phones: { tel1: { number: "1" } }, kind: "individual" });
		const b = card({ language: "en", kind: "individual", emails: { e: { address: "a@b" } } });
		expect(Object.keys(merged(a, b))).toEqual([
			"@type",
			"version",
			"phones",
			"kind",
			"language",
			"emails",
		]);
	});

	test("a set and a map of values are united key by key", () => {
		const a = card({
			keywords: { a: true, b: true },
			members: { "urn:1": true },
			name: { full: "J", sortAs: { surname: "Doe" }, vCardParams: { x: "1", y: ["a"] } },
		});
		const b = card({
			keywords: { b: true, c: true },
			members: { "urn:2": true },
			name: {
				full: "J",
				sortAs: { surname: "Do", given: "J" },
				vCardParams: { y: ["a"], z: "3" },
			},
		});
		const result = mergeCards(a, b);
		expect(result.card).toEqual(
			card({
				keywords: { a: true, b: true, c: true },
				members: { "urn:1": true, "urn:2": true },
				name: {
					full: "J",
					sortAs: { surname: "Doe", given: "J" },
					vCardParams: { x: "1", y: ["a"], z: "3" },
				},
			}),
		);
		expect(result.conflicts).toEqual([
			{ path: "/name/sortAs/surname", op: "replace", before: "Doe", after: "Do" },
		]);
	});

	test("relatedTo is united uid by uid, then as an object", () => {
		const a = card({
			relatedTo: { "urn:1": { relation: { friend: true } }, "urn:2": {} },
		});
		const b = card({
			relatedTo: {
				"urn:3": { relation: { child: true } },
				"urn:1": { relation: { colleague: true } },
			},
		});
		expect(mergeCards(a, b)).toEqual(
			outcome(
				card({
					relatedTo: {
						"urn:1": { relation: { friend: true, colleague: true } },
						"urn:2": {},
						"urn:3": { relation: { child: true } },
					},
				}),
			),
		);
	});

	test("a vCardProps entry of B is added unless A has an equal one, each counted once", () => {
		const x: JCardProp = ["x-a", { group: "item1", type: "work" }, "text", "1"];
		const sameAsX: JCardProp = ["x-a", { type: "work", group: "item1" }, "text", "1"];
		const y: JCardProp = ["x-b", {}, "text", "2"];
		const z: JCardProp = ["x-c", {}, "text", ["3", "4"]];
		const a = card({ vCardProps: [x, y] });
		const b = card({ vCardProps: [z, sameAsX, z] });
		expect(mergeCards(a, b)).toEqual(outcome(card({ vCardProps: [x, y, z, z] })));
		expect(mergeCards(b, a)).toEqual(outcome(card({ vCardProps: [z, x, z, y] })));
		const twice = card({ vCardProps: [x, x, y, x] });
		expect(mergeCards(a, twice)).toEqual(outcome(card({ vCardProps: [x, y, x, x] })));
		expect(merged(card(), b)).toEqual(b);
		expect(merged(b, card())).toEqual(b);
	});

	// A `Map` keyed by such texts is one chain: V8 hashes them by their length alone.
	test("3 000 vCardProps of one length past 16 383 characters are united in time", () => {
		const props = Array.from(
			{ length: 3000 },
			(_, at): JCardProp => [
				"x-long",
				{},
				"text",
				`${"x".repeat(17_000)}${String(at).padStart(6, "0")}`,
			],
		);
		const [a, b] = [card({ vCardProps: props }), card({ vCardProps: props.toReversed() })];
		const start = performance.now();
		const { card: united } = mergeCards(a, b);
		expect(performance.now() - start).toBeLessThan(10_000);
		expect(united?.vCardProps).toHaveLength(3000);
	});

	test("languages are united, the PatchObject of one is a single value", () => {
		const a = card({
			localizations: {
				fr: { "name/full": "Jean", kind: "org" },
				de: { kind: "org" },
				en: { "name/full": "John", kind: "org" },
			},
		});
		const b = card({
			localizations: {
				ja: { kind: "group" },
				fr: { "name/full": "Jeanne", language: "fr" },
				en: { kind: "org", "name/full": "John" },
			},
		});
		const conflict = {
			path: "/localizations/fr",
			op: "replace",
			before: { "name/full": "Jean", kind: "org" },
			after: { "name/full": "Jeanne", language: "fr" },
		};
		expect(mergeCards(a, b)).toEqual(
			outcome(card({ localizations: { ...a.localizations, ja: { kind: "group" } } }), [
				conflict,
			]),
		);
		expect(mergeCards(a, b, B)).toEqual(
			outcome(
				card({ localizations: { ...b.localizations, de: { kind: "org" } } }),
				[conflict],
				"b",
			),
		);
	});

	test("an @type of B that only repeats the schema is not taken, one of A stays", () => {
		const a = card({
			phones: { tel1: { number: "1" } },
			emails: { e: { "@type": "EmailAddress", address: "a@b" } },
		});
		const b = card({
			phones: { tel1: { "@type": "Phone", number: "1", label: "x" } },
			emails: { e: { address: "a@b" } },
			name: { "@type": "Name", full: "J" },
		});
		expect(mergeCards(a, b)).toEqual(
			outcome(
				card({
					phones: { tel1: { number: "1", label: "x" } },
					emails: { e: { "@type": "EmailAddress", address: "a@b" } },
					name: { "@type": "Name", full: "J" },
				}),
			),
		);
	});

	test("an Id or a key a prototype answers to is read as any other", () => {
		const a = card({
			phones: { constructor: { number: "1" } },
			keywords: { constructor: true as const },
		});
		// A property this version does not know may have such a name too.
		const unknown = { toString: [1], valueOf: { deep: true } };
		const b = card({
			phones: { toString: { number: "2" }, valueOf: { number: "1", label: "x", ...unknown } },
			keywords: { toString: true as const },
			...unknown,
		} as Partial<Card>);
		expect(mergeCards(a, b)).toEqual(
			outcome(
				card({
					phones: {
						constructor: { number: "1", label: "x", ...unknown },
						toString: { number: "2" },
					},
					keywords: { constructor: true as const, toString: true as const },
					...unknown,
				} as Partial<Card>),
			),
		);
		const keywords = { toString: true as const, constructor: true as const };
		expect(mergeCards(b, a)).toEqual(outcome(card({ ...b, keywords })));
	});
});

describe("a value the two Cards do not agree on", () => {
	// Listed backwards: the conflicts come in the order of RFC 9553, not in that of A.
	const a = card({
		"example.com:x": { deep: [1, 2] },
		notes: { note1: { note: "x", author: { name: "A" } } },
		phones: { tel1: { number: "1", label: "a" }, tel2: { number: "2", pref: 1 } },
		nicknames: { n1: { name: "Johnny", pref: 1 } },
		name: { full: "John" },
		kind: "individual",
	});
	const b = card({
		kind: "org",
		name: { full: "Jon" },
		nicknames: { n1: { name: "johnny", pref: 2 } },
		phones: { tel1: { number: "2", pref: 2 }, tel2: { number: "1", label: "b" } },
		notes: { note1: { note: "X", author: { name: "B" } } },
		"example.com:x": { deep: [1, 3] },
	});
	const conflicts = [
		{ path: "/kind", op: "replace", before: "individual", after: "org" },
		{ path: "/name/full", op: "replace", before: "John", after: "Jon" },
		{ path: "/nicknames/n1/name", op: "replace", before: "Johnny", after: "johnny" },
		{ path: "/nicknames/n1/pref", op: "replace", before: 1, after: 2 },
		{ path: "/phones/tel1/label", op: "replace", before: "a", after: "b" },
		{ path: "/phones/tel2/pref", op: "replace", before: 1, after: 2 },
		{ path: "/notes/note1/note", op: "replace", before: "x", after: "X" },
		{ path: "/notes/note1/author/name", op: "replace", before: "A", after: "B" },
		{
			path: "/example.com:x",
			op: "replace",
			before: { deep: [1, 2] },
			after: { deep: [1, 3] },
		},
	];

	test("is kept from A and told with both values, in the order of RFC 9553", () => {
		expect(mergeCards(a, b)).toEqual({ card: a, conflicts, preferred: "a", issues: [] });
	});

	test("is kept from B when B is preferred, the same conflicts told under the Ids of A", () => {
		const result = mergeCards(a, b, B);
		expect(result.conflicts).toEqual(conflicts);
		expect(result.preferred).toBe("b");
		expect(result.card).toEqual(
			card({
				kind: "org",
				name: { full: "Jon" },
				nicknames: { n1: { name: "johnny", pref: 2 } },
				phones: { tel1: { number: "1", label: "b" }, tel2: { number: "2", pref: 2 } },
				notes: { note1: { note: "X", author: { name: "B" } } },
				"example.com:x": { deep: [1, 3] },
			}),
		);
	});

	test("is at its path in the merged Card: the value of the side preferred", () => {
		for (const [opts, side] of [[{}, "before"] as const, [B, "after"] as const]) {
			const result = mergeCards(a, b, opts);
			for (const conflict of result.conflicts) {
				expect(jsonPointer.get(result.card, conflict.path)).toEqual(conflict[side]);
			}
		}
	});

	test("a list is one value, never half of each", () => {
		const first = card({
			name: { components: [given("John"), { kind: "surname", value: "Doe" }] },
			organizations: { o: { name: "ACME", units: [{ name: "R&D" }] } },
		});
		const second = card({
			name: { components: [given("Jon"), { kind: "surname", value: "Doe" }] },
			organizations: { o: { name: "ACME", units: [{ name: "R&D" }, { name: "Lab" }] } },
		});
		const told = [
			{
				path: "/name/components",
				op: "replace",
				before: first.name?.components,
				after: second.name?.components,
			},
			{
				path: "/organizations/o/units",
				op: "replace",
				before: [{ name: "R&D" }],
				after: [{ name: "R&D" }, { name: "Lab" }],
			},
		];
		expect(mergeCards(first, second)).toEqual(outcome(first, told));
		expect(mergeCards(first, second, B)).toEqual(outcome(second, told, "b"));
	});

	test("two lists the diff does not tell apart are no conflict", () => {
		const first = card({ name: { components: [given("John")] } });
		const second = card({
			name: {
				components: [{ value: "John", "@type": "NameComponent", kind: "given" }],
			},
		});
		expect(mergeCards(first, second, B)).toEqual(outcome(first, [], "b"));
	});
});

describe("components and what describes them", () => {
	const a = card({
		name: {
			components: [given("John")],
			isOrdered: true,
			defaultSeparator: " ",
			phoneticSystem: "ipa",
			full: "John",
		},
	});
	const b = card({
		name: {
			components: [given("Jon")],
			defaultSeparator: "-",
			phoneticScript: "Latn",
			sortAs: { given: "J" },
		},
	});
	const conflicts = [
		{ path: "/name/components", op: "replace", before: [given("John")], after: [given("Jon")] },
		{ path: "/name/isOrdered", op: "remove", before: true },
		{ path: "/name/defaultSeparator", op: "replace", before: " ", after: "-" },
		{ path: "/name/full", op: "remove", before: "John" },
		{ path: "/name/sortAs", op: "add", after: { given: "J" } },
		{ path: "/name/phoneticScript", op: "add", after: "Latn" },
		{ path: "/name/phoneticSystem", op: "remove", before: "ipa" },
	];

	test("components that differ come with the describers of their side, and no other", () => {
		expect(mergeCards(a, b)).toEqual(outcome(a, conflicts));
		expect(mergeCards(a, b, B)).toEqual(outcome(b, conflicts, "b"));
	});

	test("the `full` and the `sortAs` of a Name go with its components, each as one value", () => {
		const john = card({
			name: {
				components: [given("John"), { kind: "surname", value: "Doe" }],
				full: "John Doe",
				sortAs: { surname: "Doe", given: "John" },
				vCardParams: { x: "1" },
			},
		});
		const jon = card({
			name: {
				components: [given("Jon"), { kind: "surname", value: "Doe" }],
				full: "Jon Doe",
				sortAs: { given: "Jon", surname: "Doe" },
				vCardParams: { y: "2" },
			},
		});
		const told = [
			{
				path: "/name/components",
				op: "replace",
				before: john.name?.components,
				after: jon.name?.components,
			},
			{ path: "/name/full", op: "replace", before: "John Doe", after: "Jon Doe" },
			{
				path: "/name/sortAs",
				op: "replace",
				before: { surname: "Doe", given: "John" },
				after: { given: "Jon", surname: "Doe" },
			},
		];
		// What does not say the components is still united.
		const params = { x: "1", y: "2" };
		expect(mergeCards(john, jon)).toEqual(
			outcome(card({ name: { ...john.name, vCardParams: params } }), told),
		);
		expect(mergeCards(john, jon, B)).toEqual(
			outcome(card({ name: { ...jon.name, vCardParams: params } }), told, "b"),
		);
	});

	test("a `sortAs` that says the same, or nothing on both sides, is no conflict", () => {
		const first = card({
			name: { components: [given("John")], sortAs: { given: "J", surname: "D" } },
		});
		const second = card({
			name: { components: [given("Jon")], sortAs: { surname: "D", given: "J" } },
		});
		expect(told(mergeCards(first, second).conflicts)).toEqual(["replace /name/components"]);
		const empty = card({ name: { components: [given("John")], sortAs: {} } });
		const none = card({ name: { components: [given("Jon")] } });
		for (const [x, y] of [
			[empty, none],
			[none, empty],
		] as const) {
			expect(told(mergeCards(x, y).conflicts)).toEqual(["replace /name/components"]);
			expect(told(mergeCards(x, y, B).conflicts)).toEqual(["replace /name/components"]);
		}
	});

	test("an Address is settled the same way, its other members still united", () => {
		const paris = { kind: "locality", value: "Paris" } as const;
		const first = card({
			addresses: { adr1: { components: [paris], isOrdered: true, timeZone: "Europe/Paris" } },
		});
		const second = card({
			addresses: {
				x: {
					components: [paris, { kind: "separator", value: ", " }],
					defaultSeparator: ", ",
					countryCode: "FR",
					full: "Paris",
				},
			},
		});
		const separated = [paris, { kind: "separator", value: ", " }];
		const conflicts = [
			{
				path: "/addresses/adr1/components",
				op: "replace",
				before: [paris],
				after: separated,
			},
			{ path: "/addresses/adr1/isOrdered", op: "remove", before: true },
			{ path: "/addresses/adr1/defaultSeparator", op: "add", after: ", " },
		];
		expect(mergeCards(first, second)).toEqual(
			outcome(
				card({
					addresses: {
						adr1: {
							components: [paris],
							isOrdered: true,
							timeZone: "Europe/Paris",
							countryCode: "FR",
							// Not a describer here: two addresses that pair say one place.
							full: "Paris",
						},
					},
				}),
				conflicts,
			),
		);
		expect(mergeCards(first, second, B).card).toEqual(
			card({
				addresses: {
					adr1: {
						components: [paris, { kind: "separator", value: ", " }],
						defaultSeparator: ", ",
						timeZone: "Europe/Paris",
						countryCode: "FR",
						full: "Paris",
					},
				},
			}),
		);
	});

	test("components that agree, or that one side alone has, take a describer as any value", () => {
		const first = card({ name: { components: [given("John")], defaultSeparator: " " } });
		const second = card({
			name: { components: [{ "@type": "NameComponent", ...given("John") }], isOrdered: true },
		});
		expect(mergeCards(first, second)).toEqual(
			outcome(
				card({
					name: { components: [given("John")], defaultSeparator: " ", isOrdered: true },
				}),
			),
		);
		const full = card({ name: { full: "John", defaultSeparator: " ", phoneticSystem: "ipa" } });
		const result = mergeCards(full, second, B);
		expect(result.card).toEqual(card({ name: { ...second.name, ...full.name } }));
		expect(result.conflicts).toEqual([]);
	});

	test("a describer of another object is no describer", () => {
		const first = card({
			phones: { t: { number: "1", components: [1], isOrdered: true } as never },
		});
		const second = card({ phones: { t: { number: "1", components: [2] } as never } });
		const result = mergeCards(first, second, B);
		expect(told(result.conflicts)).toEqual(["replace /phones/t/components"]);
		expect(result.card).toEqual(
			card({ phones: { t: { number: "1", components: [2], isOrdered: true } as never } }),
		);
	});
});

describe("the record of the Card", () => {
	const a = card({ version: "1.0", uid: "urn:a", created: "2001-01-01T00:00:00Z", prodId: "a" });
	const b = card({
		uid: "urn:b",
		created: "2002-02-02T00:00:00Z",
		updated: "2003-03-03T00:00:00Z",
		prodId: "b",
	});

	test("is the one of A, of B where A has none, and never a conflict", () => {
		for (const opts of [{}, B]) {
			const result = mergeCards(a, b, opts);
			expect(result.card).toEqual({ ...a, updated: "2003-03-03T00:00:00Z" });
			expect(result.conflicts).toEqual([]);
		}
		expect(mergeCards(b, a, B)).toEqual(outcome(b, [], "b"));
		expect(mergeCards(card(), b)).toEqual(outcome(b));
	});
});

describe("the side preferred", () => {
	const EARLY = "2020-01-01T00:00:00Z";
	const LATE = "2021-01-01T00:00:00Z";

	test.each([
		[EARLY, LATE, "b"],
		[LATE, EARLY, "a"],
		[LATE, LATE, "a"],
		[undefined, LATE, "a"],
		[EARLY, undefined, "a"],
		[undefined, undefined, "a"],
		["yesterday", LATE, "a"],
		[EARLY, "tomorrow", "a"],
		// No dates, though `Date.parse` of V8 reads a later one in each.
		[EARLY, "backup 2030", "a"],
		[EARLY, "9999", "a"],
		// No time zone: read in the one of the machine, so not read.
		[EARLY, "2021-01-01T00:00:00", "a"],
		[EARLY, "2021-01-01T00:00:00.5Z", "b"],
		// Read as dates: the first is the later text and the earlier time.
		["2021-01-01T00:00:00+02:00", "2020-12-31T23:00:00Z", "b"],
	] as const)("newer, A updated %j and B %j: %s", (first, second, preferred) => {
		const stamped = (updated: string | undefined, kind: "individual" | "org"): Card =>
			card(updated === undefined ? { kind } : { kind, updated });
		const [a, b] = [stamped(first, "individual"), stamped(second, "org")];
		const result = mergeCards(a, b, { prefer: "newer" });
		expect(result.preferred).toBe(preferred);
		expect(result.card?.kind).toBe(preferred === "a" ? "individual" : "org");
		expect(result.card?.updated).toBe(first ?? second);
	});

	test("A by default; anything but a, b or newer throws", () => {
		expect(mergeCards(card(), card()).preferred).toBe("a");
		expect(mergeCards(card(), card(), {}).preferred).toBe("a");
		expect(mergeCards(card(), card(), { prefer: "a" }).preferred).toBe("a");
		expect(mergeCards(card(), card(), B).preferred).toBe("b");
		expect(() => mergeCards(card(), card(), { prefer: "B" as "b" })).toThrow(RangeError);
	});
});

describe("the Ids of B in the merged Card", () => {
	test("a Title of B names its organization under the Id it has there", () => {
		const a = card({
			organizations: { org1: { name: "ACME" } },
			titles: { title1: { name: "Boss", organizationId: "org1" } },
		});
		const b = card({
			organizations: {
				org1: { name: "Other" },
				org2: { name: "acme", units: [{ name: "R&D" }] },
			},
			titles: {
				title1: { name: "Writer", organizationId: "org1" },
				title2: { name: "boss", organizationId: "org2" },
			},
		});
		const result = mergeCards(a, b);
		expect(result.card).toEqual(
			card({
				organizations: {
					org1: { name: "ACME", units: [{ name: "R&D" }] },
					org3: { name: "Other" },
				},
				titles: {
					title1: { name: "Boss", organizationId: "org1" },
					title3: { name: "Writer", organizationId: "org3" },
				},
			}),
		);
		expect(told(result.conflicts)).toEqual([
			"replace /organizations/org1/name",
			"replace /titles/title1/name",
		]);
	});

	test("one title of two organizations is a conflict, both organizations kept", () => {
		const a = card({
			organizations: { org1: { name: "ACME" } },
			titles: { title1: { name: "Boss", organizationId: "org1" } },
		});
		const b = card({
			organizations: { org1: { name: "Other" } },
			titles: { t: { name: "Boss", organizationId: "org1" } },
		});
		const result = mergeCards(a, b, B);
		expect(result.card).toEqual(
			card({
				organizations: { org1: { name: "ACME" }, org2: { name: "Other" } },
				titles: { title1: { name: "Boss", organizationId: "org2" } },
			}),
		);
		expect(result.conflicts).toEqual([
			{ path: "/titles/title1/organizationId", op: "replace", before: "org1", after: "org2" },
		]);
	});

	test("a Title of B that names no organization does not name one of A", () => {
		const a = card({
			organizations: { org1: { name: "ACME" } },
			titles: { title1: { name: "Boss", organizationId: "org1" } },
		});
		const b = card({ titles: { t: { name: "Boss", organizationId: "org1" } } });
		const conflict = {
			path: "/titles/title1/organizationId",
			op: "replace",
			before: "org1",
			after: "org2",
		};
		expect(mergeCards(a, b)).toEqual(outcome(a, [conflict]));
		expect(mergeCards(a, b, B).card).toEqual(
			card({ ...a, titles: { title1: { name: "Boss", organizationId: "org2" } } }),
		);
	});

	test("the localizations of B follow its entries", () => {
		const a = card({ phones: { tel1: { number: "1" }, tel2: { number: "2" } } });
		const b = card({
			phones: { tel1: { number: "2" }, tel2: { number: "3" } },
			localizations: { fr: { "phones/tel1/label": "maison", "phones/tel2/label": "bureau" } },
		});
		const both = merged(a, b);
		expect(both).toEqual(
			card({
				phones: { tel1: { number: "1" }, tel2: { number: "2" }, tel3: { number: "3" } },
				localizations: {
					fr: { "phones/tel2/label": "maison", "phones/tel3/label": "bureau" },
				},
			}),
		);
		expect(localize(both, "fr")).toEqual({
			card: card({
				language: "fr",
				phones: {
					tel1: { number: "1" },
					tel2: { number: "2", label: "maison" },
					tel3: { number: "3", label: "bureau" },
				},
			}),
			issues: [],
		});
	});

	test("an empty map or object of B is taken with the patch of B that lands in it", () => {
		const a = card({ phones: { tel1: { number: "1" } } });
		const b = card({
			phones: { p: { number: "1", contexts: {} } },
			emails: {},
			name: {},
			localizations: {
				fr: {
					"phones/p/contexts/work": true,
					"emails/e": { address: "a@b" },
					"name/full": "Jean",
				},
			},
		});
		const both = merged(a, b);
		expect(both).toEqual(
			card({
				phones: { tel1: { number: "1", contexts: {} } },
				emails: {},
				name: {},
				localizations: {
					fr: {
						"phones/tel1/contexts/work": true,
						"emails/e": { address: "a@b" },
						"name/full": "Jean",
					},
				},
			}),
		);
		expect(localize(both, "fr").issues).toEqual([]);
	});

	test("two anniversaries of another date are two entries: a date is never merged", () => {
		const a = card({
			anniversaries: {
				d1: { kind: "birth", date: { year: 1990, month: 5 }, place: { full: "Paris" } },
			},
		});
		const b = card({
			anniversaries: {
				d1: { kind: "birth", date: { year: 1990, day: 3 } },
				d2: {
					kind: "birth",
					date: { month: 5, year: 1990 },
					place: { full: "Paris", countryCode: "FR" },
				},
			},
		});
		expect(mergeCards(a, b)).toEqual(
			outcome(
				card({
					anniversaries: {
						d1: {
							kind: "birth",
							date: { year: 1990, month: 5 },
							place: { full: "Paris", countryCode: "FR" },
						},
						date1: { kind: "birth", date: { year: 1990, day: 3 } },
					},
				}),
			),
		);
	});
});

describe("what a merge returns, and what it leaves alone", () => {
	const x: JCardProp = ["x-a", {}, "text", "1"];
	const a = card({
		updated: "2020-01-01T00:00:00Z",
		name: { full: "A", components: [given("A")] },
		phones: { tel1: { number: "1", contexts: { work: true } } },
		localizations: { fr: { kind: "org" } },
		vCardProps: [x],
		"example.com:x": { deep: [1] },
	});
	const b = card({
		updated: "2021-01-01T00:00:00Z",
		name: { full: "B", components: [given("B")], sortAs: { given: "B" } },
		phones: { tel1: { number: "1", features: { voice: true } }, tel2: { number: "2" } },
		emails: { e: { address: "a@b", contexts: { work: true } } },
		localizations: { fr: { kind: "group" }, ja: { kind: "org" } },
		vCardProps: [["x-b", { type: ["a", "b"] }, "text", ["2", "3"]]],
		"example.com:x": { deep: [2] },
		"example.com:y": { deep: [3] },
	});

	test("a Card equal to A, keys in the same order, when both are one Card", () => {
		for (const one of [a, b]) {
			const result = mergeCards(one, structuredClone(one));
			expect(result).toEqual({ card: one, conflicts: [], preferred: "a", issues: [] });
			expect(JSON.stringify(result.card)).toBe(JSON.stringify(one));
		}
	});

	test.each(["a", "b", "newer"] as const)(
		"neither Card is changed, and the merged one shares nothing with them: %s",
		(prefer) => {
			const [first, second] = [frozen(structuredClone(a)), frozen(structuredClone(b))];
			const result = mergeCards(first, second, { prefer });
			expect(result.conflicts.length).toBeGreaterThan(3);
			const held = new Set(containers(result.card));
			expect(held.size).toBeGreaterThan(20);
			for (const part of [first, second, result.conflicts].flatMap(containers)) {
				expect(held.has(part)).toBe(false);
			}
			for (const part of held) expect(Object.isFrozen(part)).toBe(false);
		},
	);

	test("a Card over the cap of the validator is none, with the errors of the validator", () => {
		const half = MAX_CARD_NODES / 2 + 1;
		const keywords = (prefix: string): Record<string, true> =>
			Object.fromEntries(Array.from({ length: half }, (_, n) => [`${prefix}${n}`, true]));
		const [first, second] = [
			card({ keywords: keywords("a") }),
			card({ keywords: keywords("b") }),
		];
		expect(validateCard(first).issues).toEqual([]);
		expect(validateCard(second).issues).toEqual([]);
		const result = mergeCards(first, second);
		expect(result.card).toBeNull();
		expect(result.issues.map(({ severity, code }) => [severity, code])).toEqual([
			["error", "card-too-large"],
		]);
		expect(result).toMatchObject({ conflicts: [], preferred: "a" });
	});
});

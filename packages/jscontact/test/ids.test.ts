import { describe, expect, test } from "vitest";
import { renameIds } from "../src/ids.js";
import {
	CARD_KINDS,
	type Card,
	type CardKind,
	ID_PREFIXES,
	type IdCollection,
	isId,
	isListed,
	localize,
	newUid,
	nextId,
	removeEntry,
	renameId,
} from "../src/index.js";
import { type Registry, readFixture } from "./helpers/fixtures.js";

const CARD = { "@type": "Card", version: "2.0" } as const;

/** The JSON text of a value: equal only when the keys are in the same order too. */
const ordered = (value: unknown): string => JSON.stringify(value, null, "\t");

/** A Card with three phones, an organization two of its three titles name, and pronouns. */
function sample(localizations?: Card["localizations"]): Card {
	return {
		...CARD,
		organizations: { org1: { name: "ACME" }, org2: { name: "Other" } },
		speakToAs: { pronouns: { pron1: { pronouns: "they/them" } } },
		titles: {
			title1: { name: "Writer", organizationId: "org1" },
			title2: { name: "Reader", organizationId: "org2" },
			title3: { name: "Editor", organizationId: "org1" },
			title4: { name: "Walker" },
		},
		emails: { tel1: { address: "a@example.com" } },
		phones: { tel1: { number: "1" }, tel2: { number: "2" }, tel3: { number: "3" } },
		...(localizations === undefined ? {} : { localizations }),
	};
}

describe("nextId", () => {
	const phones = (...ids: string[]): Card => ({
		...CARD,
		phones: Object.fromEntries(ids.map((id) => [id, { number: id }])),
	});

	test("counts from 1 with the prefix of the collection", () => {
		expect(nextId(CARD, "phones")).toBe("tel1");
		expect(nextId(phones(), "phones")).toBe("tel1");
		expect(nextId(phones("tel1"), "phones")).toBe("tel2");
		expect(nextId(phones("tel1", "tel2", "tel3"), "phones")).toBe("tel4");
		expect(nextId(sample(), "pronouns")).toBe("pron2");
	});

	test("gives the smallest number that is free", () => {
		expect(nextId(phones("tel1", "tel3"), "phones")).toBe("tel2");
		expect(nextId(phones("tel2", "tel10"), "phones")).toBe("tel1");
	});

	test("only an Id of the same map and the same writing takes a number", () => {
		expect(nextId(phones("email1", "TEL1", "tel01", "tel", "1"), "phones")).toBe("tel1");
		// `sample` has an email under `tel1`: an Id says nothing of its map.
		expect(nextId(sample(), "emails")).toBe("email1");
	});

	test("an inherited property is no entry", () => {
		const card: Card = { ...CARD, phones: Object.create({ tel1: { number: "1" } }) };
		expect(nextId(card, "phones")).toBe("tel1");
	});

	test("an Id only a patch or a Title names is in use: `renameId` would refuse it", () => {
		const card = sample({ fr: { "phones/tel4/label": "maison" } });
		Object.assign(card.titles ?? {}, { title4: { name: "Walker", organizationId: "org3" } });
		expect(nextId(card, "phones")).toBe("tel5");
		expect(nextId(card, "organizations")).toBe("org4");
		expect(renameId(card, "phones", "tel1", "tel4")).toBe(false);
		expect(renameId(card, "phones", "tel1", nextId(card, "phones"))).toBe(true);
	});

	test("is the same for the same Card: nothing random", () => {
		const card = phones("tel1");
		expect(nextId(card, "phones")).toBe(nextId(card, "phones"));
	});
});

describe("ID_PREFIXES", () => {
	const collections = Object.keys(ID_PREFIXES) as IdCollection[];

	// No digit first: `{ 2: {}, 1: {} }` lists 1 before 2, whatever order it was filled in.
	test("a prefix is one of a single collection and starts an Id with a letter", () => {
		const prefixes = Object.values(ID_PREFIXES);
		expect(new Set(prefixes).size).toBe(collections.length);
		for (const prefix of prefixes) expect(prefix).toMatch(/^[a-z]+$/);
		for (const collection of collections) {
			expect(isId(nextId(CARD, collection)), collection).toBe(true);
		}
	});

	test("the collections are the Id maps of the registry", () => {
		const registry = readFixture<Registry>("rfc9553-registry.json");
		const idMaps = Object.values(registry.properties).flatMap((properties) =>
			Object.entries(properties)
				.filter(([, signature]) => signature.startsWith("Id["))
				.map(([name]) => name),
		);
		expect([...collections].sort()).toEqual(idMaps.sort());
	});
});

describe("renameId", () => {
	test("the entry takes the Id where it stands in its map, and is the same object", () => {
		const card = sample();
		const entries = Object.values(card.phones ?? {});
		expect(renameId(card, "phones", "tel2", "mobile")).toBe(true);
		expect(Object.keys(card.phones ?? {})).toEqual(["tel1", "mobile", "tel3"]);
		expect(Object.values(card.phones ?? {})[1]).toBe(entries[1]);
	});

	// What `nextId` avoids with its prefix: no code can put such a key anywhere but first.
	test("but for an Id of digits only, which an object lists before the others", () => {
		const card = sample();
		expect(renameId(card, "phones", "tel2", "7")).toBe(true);
		expect(Object.keys(card.phones ?? {})).toEqual(["7", "tel1", "tel3"]);
	});

	test("the same Id in another map is another entry", () => {
		const card = sample({ fr: { "emails/tel1/label": "perso" } });
		expect(renameId(card, "phones", "tel1", "tel9")).toBe(true);
		expect(card.emails).toEqual({ tel1: { address: "a@example.com" } });
		expect(card.localizations).toEqual({ fr: { "emails/tel1/label": "perso" } });
	});

	test("every Title that names the organization follows, and no other", () => {
		const card = sample();
		expect(renameId(card, "organizations", "org1", "acme")).toBe(true);
		expect(Object.keys(card.organizations ?? {})).toEqual(["acme", "org2"]);
		expect(card.titles).toEqual({
			title1: { name: "Writer", organizationId: "acme" },
			title2: { name: "Reader", organizationId: "org2" },
			title3: { name: "Editor", organizationId: "acme" },
			title4: { name: "Walker" },
		});
	});

	test("an organizationId is an Id of organizations only", () => {
		const card = sample();
		card.titles = { org1: { name: "Writer", organizationId: "org1" } };
		expect(renameId(card, "titles", "org1", "title1")).toBe(true);
		expect(card.titles).toEqual({ title1: { name: "Writer", organizationId: "org1" } });
	});

	test("the patches at or under the entry follow, in the order they had", () => {
		const card = sample({
			fr: {
				"phones/tel1/label": "un",
				"phones/tel2/label": "deux",
				"phones/tel2/example.com:a~1b~0c": true,
				"phones/tel3": null,
				"name/full": "Jean",
			},
			de: { "phones/tel2": { number: "2", label: "zwei" } },
		});
		expect(renameId(card, "phones", "tel2", "mobile")).toBe(true);
		expect(ordered(card.localizations)).toBe(
			ordered({
				fr: {
					"phones/tel1/label": "un",
					"phones/mobile/label": "deux",
					"phones/mobile/example.com:a~1b~0c": true,
					"phones/tel3": null,
					"name/full": "Jean",
				},
				de: { "phones/mobile": { number: "2", label: "zwei" } },
			}),
		);
	});

	test("pronouns are the map of speakToAs, in the Card and in a patch path", () => {
		const card = sample({ fr: { "speakToAs/pronouns/pron1/pronouns": "iel" } });
		expect(renameId(card, "pronouns", "pron1", "p")).toBe(true);
		expect(card.speakToAs).toEqual({ pronouns: { p: { pronouns: "they/them" } } });
		expect(card.localizations).toEqual({ fr: { "speakToAs/pronouns/p/pronouns": "iel" } });
	});

	test("a map a patch writes whole has the Ids of the Card: its entry follows", () => {
		const card = sample({
			fr: {
				phones: { tel2: { number: "2", label: "deux" }, tel7: { number: "7" } },
				speakToAs: { pronouns: { pron1: { pronouns: "iel" } } },
			},
		});
		expect(renameId(card, "phones", "tel2", "mobile")).toBe(true);
		expect(renameId(card, "pronouns", "pron1", "p")).toBe(true);
		expect(ordered(card.localizations)).toBe(
			ordered({
				fr: {
					phones: { mobile: { number: "2", label: "deux" }, tel7: { number: "7" } },
					speakToAs: { pronouns: { p: { pronouns: "iel" } } },
				},
			}),
		);
	});

	test("the organizationId a patch writes follows: alone, in a Title, in every Title", () => {
		const card = sample({
			fr: { "titles/title2/organizationId": "org1", "titles/title3/organizationId": null },
			de: { "titles/title4": { name: "Wanderer", organizationId: "org1" } },
			es: {
				titles: {
					title1: { name: "escritor", organizationId: "org1" },
					title2: { name: "lector", organizationId: "org2" },
				},
			},
		});
		expect(renameId(card, "organizations", "org1", "acme")).toBe(true);
		expect(card.localizations).toEqual({
			fr: { "titles/title2/organizationId": "acme", "titles/title3/organizationId": null },
			de: { "titles/title4": { name: "Wanderer", organizationId: "acme" } },
			es: {
				titles: {
					title1: { name: "escritor", organizationId: "acme" },
					title2: { name: "lector", organizationId: "org2" },
				},
			},
		});
	});

	test("what is no patch of the entry is left as written", () => {
		const localizations = {
			fr: {
				"phones/tel1~2": 1,
				"phonestel1/label": 2,
				"x/phones/tel1": 3,
				"": 4,
				"phones/tel2/example.com:x": { tel1: true, pron1: true },
				"speakToAs/example.com:x/pron1": 5,
				"speakToAs/grammaticalGender": "pron1",
				"titles/title1/name": "org1",
				"titles/title1/organizationId/org1": 6,
			},
		};
		const card = sample(structuredClone(localizations));
		expect(renameId(card, "phones", "tel1", "tel9")).toBe(true);
		expect(renameId(card, "pronouns", "pron1", "pron9")).toBe(true);
		expect(renameId(card, "organizations", "org1", "org9")).toBe(true);
		expect(card.localizations).toEqual(localizations);
	});

	test("a key that is no Id, which the validator refuses, is in no rename's way", () => {
		const card = sample();
		card.phones = { "no id": { number: "0" }, tel1: { number: "1" } };
		expect(renameId(card, "phones", "tel1", "tel9")).toBe(true);
		expect(renameId(card, "phones", "no id", "tel1")).toBe(true);
		expect(Object.keys(card.phones)).toEqual(["tel1", "tel9"]);
	});

	test.each(["*", "name", "relatedTo", "constructor", "speakToAs"])(
		"%j is no Id map: nothing is renamed or removed",
		(property) => {
			const card: Card = { ...sample(), name: { full: "A" }, relatedTo: { u1: {} } };
			const collection = property as IdCollection;
			for (const id of ["org1", "full", "u1", "pronouns"]) {
				expect(renameId(card, collection, id, "x9")).toBe(false);
				expect(renameIds(card, collection, new Map([[id, "x9"]]))).toBe(false);
				expect(removeEntry(card, collection, id)).toBe(false);
			}
			expect(card).toEqual({ ...sample(), name: { full: "A" }, relatedTo: { u1: {} } });
		},
	);

	test.each([
		["no entry of that Id", "phones", "tel4", "tel9"],
		["no such map", "nicknames", "nick1", "nick2"],
		["an Id that is none", "phones", "tel1", "tel 9"],
		["an empty Id", "phones", "tel1", ""],
		["an Id of 256 characters", "phones", "tel1", "x".repeat(256)],
		["__proto__", "phones", "tel1", "__proto__"],
		["its own Id", "phones", "tel1", "tel1"],
		["the Id of another entry", "phones", "tel1", "tel3"],
		["an Id a patch names", "phones", "tel1", "tel8"],
		["an Id of an entry a patch adds", "phones", "tel1", "tel9"],
		["an Id in a map a patch writes", "organizations", "org1", "org7"],
		["an Id a Title names, of no entry", "organizations", "org1", "org8"],
		["an Id a Title names in a patch", "organizations", "org1", "org9"],
		["an Id only a patch has", "phones", "tel9", "tel4"],
	] as const)("false and nothing changed: %s", (_name, collection, from, to) => {
		const localizations = {
			fr: { "phones/tel8/label": "huit", "phones/tel9": { number: "9" } },
			de: { organizations: { org7: { name: "Sieben" } } },
			es: { "titles/title4/organizationId": "org9" },
		};
		const dangling = (): Card => {
			const card = sample(structuredClone(localizations));
			card.titles = { ...card.titles, title5: { name: "Lost", organizationId: "org8" } };
			return card;
		};
		const card = dangling();
		expect(renameId(card, collection, from, to)).toBe(false);
		expect(card).toEqual(dangling());
	});

	test("an Id a prototype answers to is an Id like another", () => {
		const card = sample({ fr: { "phones/tel1/label": "un" } });
		expect(renameId(card, "phones", "constructor", "tel9")).toBe(false);
		expect(renameId(card, "phones", "tel1", "constructor")).toBe(true);
		expect(Object.keys(card.phones ?? {})).toEqual(["constructor", "tel2", "tel3"]);
		expect(card.localizations).toEqual({ fr: { "phones/constructor/label": "un" } });
		expect(renameId(card, "phones", "constructor", "toString")).toBe(true);
		expect(renameId(card, "phones", "toString", "tel1")).toBe(true);
		expect(card).toEqual(sample({ fr: { "phones/tel1/label": "un" } }));
	});

	test("an own __proto__ key, which the validator refuses, stays data", () => {
		const card = sample();
		card.phones = JSON.parse('{"tel1":{"number":"1"},"__proto__":{"number":"0"}}');
		expect(renameId(card, "phones", "tel1", "tel9")).toBe(true);
		expect(Object.keys(card.phones ?? {})).toEqual(["tel9", "__proto__"]);
		expect(Object.getPrototypeOf(card.phones)).toBe(Object.prototype);
	});
});

describe("renameIds", () => {
	test("two entries swap their Ids, which one at a time cannot do", () => {
		const card = sample({
			fr: { "phones/tel1/label": "un", "phones/tel2/label": "deux" },
			de: { phones: { tel2: { number: "2" }, tel1: { number: "1" } } },
		});
		const swap = new Map([
			["tel1", "tel2"],
			["tel2", "tel1"],
		]);
		expect(renameIds(card, "phones", swap)).toBe(true);
		expect(Object.entries(card.phones ?? {})).toEqual([
			["tel2", { number: "1" }],
			["tel1", { number: "2" }],
			["tel3", { number: "3" }],
		]);
		expect(ordered(card.localizations)).toBe(
			ordered({
				fr: { "phones/tel2/label": "un", "phones/tel1/label": "deux" },
				de: { phones: { tel1: { number: "2" }, tel2: { number: "1" } } },
			}),
		);
	});

	test("the titles follow a swap of two organizations", () => {
		const card = sample();
		const swap = new Map([
			["org1", "org2"],
			["org2", "org1"],
		]);
		expect(renameIds(card, "organizations", swap)).toBe(true);
		expect(Object.entries(card.organizations ?? {})).toEqual([
			["org2", { name: "ACME" }],
			["org1", { name: "Other" }],
		]);
		const named = Object.values(card.titles ?? {}).map((title) => title.organizationId);
		expect(named).toEqual(["org2", "org1", "org2", undefined]);
	});

	// `structuredClone` and IndexedDB keep such sharing; a Card read from JSON has none.
	test("an object the Card holds twice is renamed once", () => {
		const patch = { phones: { tel1: { number: "1" }, tel2: { number: "2" } } };
		const title = { name: "Writer", organizationId: "org1" };
		const card = sample({
			fr: patch,
			de: patch,
			es: { "titles/title1": title },
			it: { "titles/title1": title },
		});
		const swap = (a: string, b: string) =>
			new Map([
				[a, b],
				[b, a],
			]);
		expect(renameIds(card, "phones", swap("tel1", "tel2"))).toBe(true);
		expect(renameIds(card, "organizations", swap("org1", "org2"))).toBe(true);
		expect(ordered(patch)).toBe(
			ordered({ phones: { tel2: { number: "1" }, tel1: { number: "2" } } }),
		);
		expect(title).toEqual({ name: "Writer", organizationId: "org2" });
	});

	test("an Id only a patch names is renamed as one of the map", () => {
		const card = sample({ fr: { "phones/tel9": { number: "9" } } });
		expect(renameIds(card, "phones", new Map([["tel9", "tel4"]]))).toBe(true);
		expect(card.localizations).toEqual({ fr: { "phones/tel4": { number: "9" } } });
	});

	test("an Id nothing has is not looked at, and no change is no failure", () => {
		const card = sample();
		const ids = new Map([
			["tel1", "tel1"],
			["tel9", "not an Id"],
			["org1", "tel2"],
		]);
		expect(renameIds(card, "phones", ids)).toBe(true);
		expect(renameIds(card, "phones", new Map())).toBe(true);
		expect(card).toEqual(sample());
	});

	test.each([
		["two entries would have one Id", { tel1: "tel9", tel2: "tel9" }],
		["an entry would take the Id of one that keeps it", { tel1: "tel2", tel2: "tel3" }],
		["one of the Ids is none", { tel1: "tel9", tel2: "tel 8" }],
		["one of the Ids is __proto__", { tel1: "tel9", tel2: "__proto__" }],
		["an entry would take an Id a patch names", { tel1: "tel8" }],
	])("false and nothing changed: %s", (_name, ids) => {
		const localizations = { fr: { "phones/tel8/label": "huit" } };
		const card = sample(structuredClone(localizations));
		expect(renameIds(card, "phones", new Map(Object.entries(ids)))).toBe(false);
		expect(card).toEqual(sample(localizations));
	});
});

describe("removeEntry", () => {
	test("the entry goes, the others stay in their order", () => {
		const card = sample();
		expect(removeEntry(card, "phones", "tel2")).toBe(true);
		expect(Object.entries(card.phones ?? {})).toEqual([
			["tel1", { number: "1" }],
			["tel3", { number: "3" }],
		]);
		expect(card.emails).toEqual({ tel1: { address: "a@example.com" } });
	});

	test("the last entry leaves its map, which a patch may still add to", () => {
		const card = sample({ fr: { "speakToAs/pronouns/pron2": { pronouns: "iel" } } });
		expect(removeEntry(card, "pronouns", "pron1")).toBe(true);
		expect(card.speakToAs).toEqual({ pronouns: {} });
		expect(card.localizations).toEqual({
			fr: { "speakToAs/pronouns/pron2": { pronouns: "iel" } },
		});
	});

	test("no Title names an organization that is gone", () => {
		const card = sample();
		expect(removeEntry(card, "organizations", "org1")).toBe(true);
		expect(card.organizations).toEqual({ org2: { name: "Other" } });
		expect(card.titles).toEqual({
			title1: { name: "Writer" },
			title2: { name: "Reader", organizationId: "org2" },
			title3: { name: "Editor" },
			title4: { name: "Walker" },
		});
	});

	test("the patches at or under the entry go with it", () => {
		const card = sample({
			fr: {
				"phones/tel1/label": "un",
				"phones/tel2/label": "deux",
				"phones/tel2/features": { voice: true },
				"emails/tel2/label": "perso",
			},
			de: { "phones/tel2": { number: "2", label: "zwei" } },
			es: { "phones/tel2": null },
		});
		expect(removeEntry(card, "phones", "tel2")).toBe(true);
		expect(card.localizations).toEqual({
			fr: { "phones/tel1/label": "un", "emails/tel2/label": "perso" },
			de: {},
			es: {},
		});
	});

	test("nor does a patch still write it: in a map, in a Title, as an organizationId", () => {
		const card = sample({
			fr: {
				organizations: { org1: { name: "ACME France" }, org2: { name: "Autre" } },
				"titles/title1/organizationId": "org1",
				"titles/title2/organizationId": "org2",
				"titles/title3/organizationId": null,
			},
			de: { "titles/title4": { name: "Wanderer", organizationId: "org1" } },
			es: { titles: { title1: { name: "escritor", organizationId: "org1" } } },
		});
		expect(removeEntry(card, "organizations", "org1")).toBe(true);
		expect(card.localizations).toEqual({
			fr: {
				organizations: { org2: { name: "Autre" } },
				"titles/title1/organizationId": null,
				"titles/title2/organizationId": "org2",
				"titles/title3/organizationId": null,
			},
			de: { "titles/title4": { name: "Wanderer" } },
			es: { titles: { title1: { name: "escritor" } } },
		});
	});

	test("a patch that named it over another organization does not uncover that one", () => {
		const card = sample({ fr: { "titles/title2/organizationId": "org1" } });
		expect(removeEntry(card, "organizations", "org1")).toBe(true);
		expect(card.localizations).toEqual({ fr: { "titles/title2/organizationId": null } });
		expect(localize(card, "fr").card).toMatchObject({
			titles: { title2: { name: "Reader" } },
		});
		expect(localize(card, "fr").card).not.toHaveProperty("titles.title2.organizationId");
	});

	test("an object the Card holds twice is changed once", () => {
		const shared = { tel1: { number: "1" }, tel2: { number: "2" } };
		const card: Card = { ...CARD, phones: shared, localizations: { fr: { phones: shared } } };
		expect(removeEntry(card, "phones", "tel1")).toBe(true);
		expect(card.phones).toEqual({ tel2: { number: "2" } });
	});

	test.each([
		["no entry of that Id", "phones", "tel4"],
		["no such map", "nicknames", "nick1"],
		["an Id only a patch has", "phones", "tel9"],
		["a name every object answers to", "phones", "constructor"],
		["__proto__", "phones", "__proto__"],
	] as const)("false and nothing changed: %s", (_name, collection, id) => {
		const localizations = { fr: { "phones/tel9": { number: "9" } } };
		const card = sample(structuredClone(localizations));
		expect(removeEntry(card, collection, id)).toBe(false);
		expect(card).toEqual(sample(localizations));
	});
});

describe("newUid", () => {
	test("is a version 4 UUID as a URN, new at each call", () => {
		const uid = newUid();
		expect(uid).toMatch(
			/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		expect(newUid()).not.toBe(uid);
	});
});

describe("isListed", () => {
	test("is true for the values of the list only", () => {
		expect(isListed(CARD_KINDS, "group")).toBe(true);
		for (const value of [
			"Group",
			"example.com:robot",
			"robot",
			"",
			undefined,
			null,
			0,
			["group"],
		]) {
			expect(isListed(CARD_KINDS, value), String(value)).toBe(false);
		}
	});

	test("narrows a value to the type of the list", () => {
		const card: Card = { "@type": "Card", version: "2.0", kind: "example.com:robot" };
		const kind = isListed(CARD_KINDS, card.kind) ? card.kind : "individual";
		const standard: CardKind = kind;
		expect(standard).toBe("individual");
	});
});

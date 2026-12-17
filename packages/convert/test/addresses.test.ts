import { describe, expect, test } from "vitest";
import { importVCards } from "../src/index.js";
import { CARD, cardOf, convert } from "./helpers/fixtures.js";

const STREET = { kind: "name", value: "1 Main St" };
const ADR1 = "adr1";

describe("ADR", () => {
	test("makes a component of each value of the seven RFC 6350 has", () => {
		expect(convert("ADR:PO Box 1;Suite 2;1 Main St,Back door;Any Town;CA;91921;USA")).toEqual({
			card: {
				...CARD,
				addresses: {
					adr1: {
						components: [
							{ kind: "postOfficeBox", value: "PO Box 1" },
							{ kind: "apartment", value: "Suite 2" },
							STREET,
							{ kind: "name", value: "Back door" },
							{ kind: "locality", value: "Any Town" },
							{ kind: "region", value: "CA" },
							{ kind: "postcode", value: "91921" },
							{ kind: "country", value: "USA" },
						],
					},
				},
			},
			issues: [],
		});
	});

	test("reads the components RFC 9554 added where the one they detail stood", () => {
		const detailed =
			"ADR:Box;Room 3 Apt 4 Floor 5 Tower;12 Elm St Block 6 Sub District Fountain North;Town;;;;Room 3;Apt 4;Floor 5;12;Elm St;Tower;Block 6;Sub;District;Fountain;North";
		const { addresses } = cardOf(detailed);
		expect(addresses?.[ADR1]?.components).toEqual([
			{ kind: "postOfficeBox", value: "Box" },
			{ kind: "room", value: "Room 3" },
			{ kind: "apartment", value: "Apt 4" },
			{ kind: "floor", value: "Floor 5" },
			{ kind: "building", value: "Tower" },
			{ kind: "number", value: "12" },
			{ kind: "name", value: "Elm St" },
			{ kind: "block", value: "Block 6" },
			{ kind: "subdistrict", value: "Sub" },
			{ kind: "district", value: "District" },
			{ kind: "landmark", value: "Fountain" },
			{ kind: "direction", value: "North" },
			{ kind: "locality", value: "Town" },
		]);
	});

	test("says that a component is not read when its details say all of it", () => {
		const { card, issues } = convert("ADR:;;54321 Oak St;Reston;;;;;;;54321;Oak St;;;;;;");
		expect(card.addresses?.[ADR1]?.components?.map((component) => component.value)).toEqual([
			"54321",
			"Oak St",
			"Reston",
		]);
		expect(issues).toEqual([
			{
				severity: "info",
				code: "component-dropped",
				message:
					'Component 3 of ADR dropped with its value "54321 Oak St": the components RFC 9554 added say it in detail',
				line: 3,
				property: "ADR",
			},
		]);
		// Nothing to say when it was left empty, as RFC 9554 allows.
		expect(convert("ADR:;;;Reston;;;;;;;54321;Oak St;;;;;;").issues).toEqual([]);
	});

	test("reads a component beside its details when it says more than they do", () => {
		// A floor says nothing of whose care the mail is in; the street is said whole, in any order.
		const cared = convert("ADR:;c/o Mrs Smith;Main St 1;;;;;;;3;1;Main St;;;;;;");
		expect(cared.card.addresses?.[ADR1]?.components).toEqual([
			{ kind: "apartment", value: "c/o Mrs Smith" },
			{ kind: "floor", value: "3" },
			{ kind: "number", value: "1" },
			{ kind: "name", value: "Main St" },
		]);
		expect(cared.issues.map((issue) => issue.message)).toEqual([
			'Component 3 of ADR dropped with its value "Main St 1": the components RFC 9554 added say it in detail',
		]);
		const named = convert(
			"ADR:;;Les Jardins 12 rue de Vaugirard;;;;;;;;12;rue de Vaugirard;;;;;;",
		);
		expect(named.card.addresses?.[ADR1]?.components).toEqual([
			{ kind: "name", value: "Les Jardins 12 rue de Vaugirard" },
			{ kind: "number", value: "12" },
			{ kind: "name", value: "rue de Vaugirard" },
		]);
		expect(named.issues).toEqual([]);
	});

	test("reads LABEL, GEO, TZ and CC, the contexts of an address and PREF", () => {
		const line =
			'ADR;LABEL="1 Main St, Any Town";GEO="geo:12.3,78.9";TZ=America/New_York;CC=us;TYPE=home,work,billing,DELIVERY,postal;PREF=2:;;1 Main St;;;;';
		expect(cardOf(line).addresses).toEqual({
			adr1: {
				components: [STREET],
				full: "1 Main St, Any Town",
				coordinates: "geo:12.3,78.9",
				timeZone: "America/New_York",
				countryCode: "US",
				contexts: { private: true, work: true, billing: true, delivery: true },
				pref: 2,
				vCardParams: { type: "postal" },
			},
		});
	});

	test("reads a TZ parameter as it reads the property, an offset included", () => {
		expect(cardOf("ADR;TZ=-0500:;;1 Main St;;;;").addresses?.[ADR1]?.timeZone).toBe(
			"Etc/GMT+5",
		);
	});

	test("keeps as a parameter what is no coordinates, no zone and no country code", () => {
		const line = 'ADR;GEO="http://a.example";TZ=EST;CC=USA:;;1 Main St;;;;';
		expect(cardOf(line).addresses).toEqual({
			adr1: {
				components: [STREET],
				vCardParams: { geo: "http://a.example", tz: "EST", cc: "USA" },
			},
		});
	});

	test("is an Address by any one thing that says where", () => {
		const said = [
			["ADR;LABEL=Somewhere:;;;;;;", { full: "Somewhere" }],
			["ADR;CC=FR:;;;;;;", { countryCode: "FR" }],
			['ADR;GEO="geo:1,2":;;;;;;', { coordinates: "geo:1,2" }],
			["ADR;TZ=Europe/Paris:;;;;;;", { timeZone: "Europe/Paris" }],
		] as const;
		for (const [line, address] of said) {
			expect(cardOf(line).addresses, line).toEqual({ adr1: address });
		}
	});

	test("an ADR that says nowhere is kept as it is", () => {
		// No value, a type alone, another type of value, and a nineteenth component.
		const lines = [
			"ADR:;;;;;;",
			"ADR;TYPE=home;PREF=1:;;;;;;",
			"ADR;VALUE=uri:http://a.example",
			`ADR:${";".repeat(18)}x`,
		];
		for (const line of lines) {
			const card = cardOf(line);
			expect(card.addresses, line).toBeUndefined();
			expect(card.vCardProps, line).toHaveLength(1);
		}
	});

	test("is the LABEL of an older card, with or without its ADR", () => {
		const { addresses } = cardOf(
			"ADR;TYPE=home:;;1 Main St;;;;",
			"LABEL;TYPE=home:1 Main St\\nAny Town",
			"LABEL;TYPE=work:2 Side St",
		);
		expect(addresses).toEqual({
			adr1: {
				components: [STREET],
				full: "1 Main St\nAny Town",
				contexts: { private: true },
			},
			adr2: { full: "2 Side St", contexts: { work: true } },
		});
	});
});

describe("TZ", () => {
	test.each([
		[
			"a name of the time zone database",
			"TZ:America/Argentina/Buenos_Aires",
			"America/Argentina/Buenos_Aires",
		],
		["a zone of the Etc area", "TZ:Etc/GMT+5", "Etc/GMT+5"],
		["an offset west of Greenwich", "TZ;VALUE=utc-offset:-0500", "Etc/GMT+5"],
		["an offset east of it", "TZ;VALUE=utc-offset:+01", "Etc/GMT-1"],
		["no offset", "TZ;VALUE=utc-offset:+0000", "Etc/UTC"],
		["no offset, written as a negative one", "TZ;VALUE=utc-offset:-0000", "Etc/UTC"],
		["the last offset west", "TZ;VALUE=utc-offset:-1200", "Etc/GMT+12"],
		["the last offset east", "TZ;VALUE=utc-offset:+1400", "Etc/GMT-14"],
		["an offset written as text, as RFC 6350 itself does", "TZ:-0500", "Etc/GMT+5"],
	])("%s", (_what, line, timeZone) => {
		expect(convert(line)).toEqual({
			card: { ...CARD, addresses: { adr1: { timeZone } } },
			issues: [],
		});
	});

	test.each([
		["an offset with minutes", "TZ;VALUE=utc-offset:+0530"],
		["an offset past the last zone, west", "TZ;VALUE=utc-offset:-1300"],
		["an offset past the last zone, east", "TZ;VALUE=utc-offset:+1500"],
		["a text that names no zone", "TZ:Raleigh/North America"],
		["an abbreviation", "TZ:EST"],
		[
			"the three parts RFC 2426 allowed",
			"TZ;VALUE=text:-05:00\\; EST\\; Raleigh/North America",
		],
		["a URI", "TZ;VALUE=uri:https://a.example/tz"],
		["nothing", "TZ:"],
	])("%s is no zone and is kept as it is", (_what, line) => {
		const card = cardOf(line);
		expect(card.addresses).toBeUndefined();
		expect(card.vCardProps).toHaveLength(1);
	});
});

describe("TZ of an older card, where the value is an offset", () => {
	const older = (version: string, line: string) =>
		importVCards(["BEGIN:VCARD", `VERSION:${version}`, line, "END:VCARD", ""].join("\r\n"));

	test.each(["2.1", "3.0"])("a name of the database is read all the same, in %s", (version) => {
		const { cards, issues } = older(version, "TZ:Europe/Paris");
		expect(cards[0]?.addresses).toEqual({ adr1: { timeZone: "Europe/Paris" } });
		expect(cards[0]?.vCardProps).toBeUndefined();
		// The reader says it is no offset; the converter has nothing to add.
		expect(issues.map((issue) => issue.code)).toEqual(["invalid-value"]);
	});

	test("what is neither is kept as it is", () => {
		const { cards } = older("3.0", "TZ:Raleigh; North America");
		expect(cards[0]?.addresses).toBeUndefined();
		expect(cards[0]?.vCardProps).toEqual([["tz", {}, "unknown", "Raleigh; North America"]]);
	});
});

describe("GEO", () => {
	test("is the coordinates of an Address when it is a geo: URI", () => {
		expect(cardOf("GEO:geo:37.386013,-122.082932").addresses).toEqual({
			adr1: { coordinates: "geo:37.386013,-122.082932" },
		});
		expect(cardOf("GEO:GEO:1,2;u=10").addresses).toEqual({
			adr1: { coordinates: "GEO:1,2;u=10" },
		});
	});

	test("is the two numbers of an older card", () => {
		const lines = ["BEGIN:VCARD", "VERSION:3.0", "GEO:37.386013;-122.082932", "END:VCARD", ""];
		expect(importVCards(lines.join("\r\n")).cards[0]?.addresses).toEqual({
			adr1: { coordinates: "geo:37.386013,-122.082932" },
		});
	});

	test("of another scheme, of no URI or of no coordinates is kept as it is", () => {
		const lines = ["GEO:https://a.example/map", "GEO;VALUE=text:somewhere", "GEO:", "GEO:geo:"];
		for (const line of lines) {
			const card = cardOf(line);
			expect(card.addresses, line).toBeUndefined();
			expect(card.vCardProps, line).toHaveLength(1);
		}
	});
});

describe("where a GEO or a TZ goes", () => {
	const ADR = "ADR:;;1 Main St;;;;";
	const HERE = { coordinates: "geo:1,2", timeZone: "Europe/Paris" };

	test("to the only ADR of the card, before or after it, when it has no group", () => {
		const joined = { adr1: { components: [STREET], ...HERE } };
		expect(cardOf(ADR, "GEO:geo:1,2", "TZ:Europe/Paris").addresses).toEqual(joined);
		expect(cardOf("TZ:Europe/Paris", "GEO:geo:1,2", ADR).addresses).toEqual(joined);
		expect(cardOf("GEO:geo:1,2", "TZ:Europe/Paris", `item1.${ADR}`).addresses).toEqual(joined);
	});

	test("to the ADR of its group, whatever else the card holds", () => {
		const lines = [
			"item1.ADR:;;1 Main St;;;;",
			"item2.ADR:;;2 Side St;;;;",
			"item2.GEO:geo:1,2",
			"item2.TZ:Europe/Paris",
		];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET] },
			adr2: { components: [{ kind: "name", value: "2 Side St" }], ...HERE },
		});
	});

	test("to the ADR that has no group either, when the other ADR have one", () => {
		const lines = [
			ADR,
			"GEO:geo:1,2",
			"TZ:Europe/Paris",
			"item1.ADR:;;2 Side St;;;;",
			"item1.GEO:geo:3,4",
		];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET], ...HERE },
			adr2: { components: [{ kind: "name", value: "2 Side St" }], coordinates: "geo:3,4" },
		});
	});

	test("to the first ADR of its group when the group has two", () => {
		const lines = [
			"item1.ADR:;;2 Side St;;;;",
			"item1.ADR:;;1 Main St;;;;",
			"item1.GEO:geo:1,2",
		];
		const [first, second] = Object.values(cardOf(...lines).addresses ?? {});
		expect(first?.coordinates).toBe("geo:1,2");
		expect(second?.coordinates).toBeUndefined();
	});

	test("to an Address of its own when the card has several ADR and it names none", () => {
		const lines = [ADR, "ADR:;;2 Side St;;;;", "GEO:geo:1,2", "TZ:Europe/Paris"];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET] },
			adr2: { components: [{ kind: "name", value: "2 Side St" }] },
			adr3: HERE,
		});
	});

	test("to an Address of its own when its group has no ADR, the one of the card or not", () => {
		expect(cardOf(ADR, "item1.GEO:geo:1,2", "item1.TZ:Europe/Paris").addresses).toEqual({
			adr1: { components: [STREET] },
			adr2: HERE,
		});
	});

	test("a GEO and a TZ without an ADR are one Address, group by group", () => {
		const lines = ["GEO:geo:1,2", "item1.GEO:geo:3,4", "TZ:Europe/Paris", "item1.TZ:Etc/UTC"];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: HERE,
			adr2: { coordinates: "geo:3,4", timeZone: "Etc/UTC" },
		});
	});

	test("to an Address of its own when the one it would join says it already", () => {
		const lines = [
			'ADR;GEO="geo:9,9":;;1 Main St;;;;',
			"GEO:geo:1,2",
			"GEO:geo:3,4",
			"TZ:Etc/UTC",
		];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET], coordinates: "geo:9,9", timeZone: "Etc/UTC" },
			adr2: { coordinates: "geo:1,2" },
			adr3: { coordinates: "geo:3,4" },
		});
	});

	test("to one Address of their own when the ADR has parameters of their names it could not read", () => {
		const lines = [
			'ADR;TZ="hello world";GEO="geo:":;;1 Main St;;;;',
			"TZ:Europe/Paris",
			"GEO:geo:1,2",
		];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET], vCardParams: { tz: "hello world", geo: "geo:" } },
			adr2: HERE,
		});
	});

	test("to one Address of their own when the ADR is another place than theirs", () => {
		const lines = [
			"ADR;TYPE=home:;;1 Main St;;;;",
			"GEO;TYPE=work:geo:1,2",
			"TZ;TYPE=work:Europe/Paris",
		];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET], contexts: { private: true } },
			adr2: { ...HERE, contexts: { work: true } },
		});
		const said = ['item1.ADR;GEO="geo:9,9";TZ=Etc/UTC:;;1 Main St;;;;', "item1.GEO:geo:1,2"];
		expect(Object.keys(cardOf(...said, "item1.TZ:Europe/Paris").addresses ?? {})).toEqual([
			"adr1",
			"adr2",
		]);
	});

	test("to no other Address when the one it would join says the same already", () => {
		expect(cardOf('ADR;GEO="geo:1,2":;;1 Main St;;;;', "GEO:geo:1,2").addresses).toEqual({
			adr1: { components: [STREET], coordinates: "geo:1,2" },
		});
	});

	test("to an Address of its own, numbered after every ADR, when it says more than where", () => {
		const lines = ["GEO;TYPE=work;PREF=1;X-A=1:geo:1,2", "TZ;PID=1.1:Europe/Paris", ADR];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: { components: [STREET] },
			adr2: {
				coordinates: "geo:1,2",
				contexts: { work: true },
				pref: 1,
				vCardParams: { "x-a": "1" },
			},
			adr3: { timeZone: "Europe/Paris", vCardParams: { pid: "1.1" } },
		});
	});

	test("joins the ADR that says the same of itself: the context and the preference", () => {
		const lines = ["ADR;TYPE=work,home;PREF=1:;;1 Main St;;;;", "GEO;TYPE=work;PREF=1:geo:1,2"];
		expect(cardOf(...lines).addresses).toEqual({
			adr1: {
				components: [STREET],
				coordinates: "geo:1,2",
				contexts: { work: true, private: true },
				pref: 1,
			},
		});
		// Another context, or a preference the ADR has not: it is a place of its own.
		for (const geo of ["GEO;TYPE=work:geo:1,2", "GEO;PREF=1:geo:1,2"]) {
			const other = cardOf("ADR;TYPE=home:;;1 Main St;;;;", geo);
			expect(Object.keys(other.addresses ?? {}), geo).toEqual(["adr1", "adr2"]);
		}
	});

	test("the group is not kept when its ADR, GEO and TZ became one Address", () => {
		const lines = ["item1.ADR:;;1 Main St;;;;", "item1.GEO:geo:1,2", "item1.TZ:Europe/Paris"];
		expect(cardOf(...lines).addresses).toEqual({ adr1: { components: [STREET], ...HERE } });
		const tied = { vCardParams: { group: "item1" } };
		expect(cardOf(...lines, "item1.GEO:geo:3,4").addresses).toEqual({
			adr1: { components: [STREET], ...HERE, ...tied },
			adr2: { coordinates: "geo:3,4", ...tied },
		});
	});

	test("a card of many is placed in one pass", () => {
		const lines = Array.from({ length: 20_000 }, (_, i) =>
			i % 2 === 0 ? `ADR:;;${i} Main St;;;;` : `GEO:geo:${i},2`,
		);
		expect(Object.keys(cardOf(...lines).addresses ?? {})).toHaveLength(20_000);
	});
});

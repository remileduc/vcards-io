import type { Address, Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { exportVCards, importVCards } from "../../src/index.js";
import { cardOf, expectRoundTrip, said, written } from "../helpers/export.js";
import { vcard } from "../helpers/fixtures.js";

/** The ADR lines of one address, and what follows them in their group, with what is said. */
function addressOf(address: Address) {
	const { lines, issues } = written({ addresses: { a1: address } }, "rfc");
	return { lines: lines.slice(1), issues: said(issues) };
}

const info = (code: string, path: string) => ({ severity: "info", code, path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });

describe("ADR", () => {
	test("holds the components by kind in the eighteen places of RFC 9554, the street said twice", () => {
		const components: Address["components"] = [
			{ kind: "number", value: "54321" },
			{ kind: "name", value: "Oak St" },
			{ kind: "locality", value: "Reston" },
			{ kind: "region", value: "VA" },
			{ kind: "postcode", value: "20190" },
			{ kind: "country", value: "USA" },
		];
		expect(addressOf({ components })).toEqual({
			lines: ["ADR:;;54321 Oak St;Reston;VA;20190;USA;;;;54321;Oak St;;;;;;"],
			issues: [],
		});
	});

	test("says the street in the order of the Card, when the Card states one", () => {
		const address: Address = {
			components: [
				{ kind: "name", value: "Hauptstrasse" },
				{ kind: "number", value: "5" },
				{ kind: "locality", value: "Berlin" },
			],
			isOrdered: true,
		};
		expect(addressOf(address).lines).toEqual([
			"ADR:;;Hauptstrasse 5;Berlin;;;;;;;5;Hauptstrasse;;;;;;",
		]);
		expectRoundTrip([cardOf({ addresses: { a1: address } })]);
	});

	test("says the extended address of the room, the apartment, the floor and the building", () => {
		const components: Address["components"] = [
			{ kind: "postOfficeBox", value: "PO 1" },
			{ kind: "room", value: "R1" },
			{ kind: "apartment", value: "Apt 2" },
			{ kind: "floor", value: "3" },
			{ kind: "building", value: "B" },
			{ kind: "block", value: "K" },
			{ kind: "subdistrict", value: "S" },
			{ kind: "district", value: "D" },
			{ kind: "landmark", value: "L" },
			{ kind: "direction", value: "N" },
		];
		expect(addressOf({ components }).lines).toEqual([
			"ADR:PO 1;R1 Apt 2 3 B;K S D L N;;;;;R1;Apt 2;3;;;B;K;S;D;L;N",
		]);
	});

	test("an address of the kinds RFC 6350 has is written in its seven components, as a phone wrote it", () => {
		const line = String.raw`ADR;TYPE=home:PO 1;Apt 2,Floor 3;1 Main St\, back door;Town;ST;12345;USA`;
		const { cards } = importVCards(vcard("FN:A", line));
		const exported = exportVCards(cards, { profile: "rfc" });
		expect(exported.text).toContain(`\r\n${line}\r\n`);
		expect(exported.issues).toEqual([]);
		expect(importVCards(exported.text)).toEqual({ cards, issues: [] });
	});

	test("one component RFC 9554 added and the address takes the eighteen", () => {
		const components: Address["components"] = [
			{ kind: "name", value: "Oak St" },
			{ kind: "locality", value: "Reston" },
			{ kind: "landmark", value: "by the lake" },
		];
		expect(addressOf({ components }).lines).toEqual([
			"ADR:;;Oak St by the lake;Reston;;;;;;;;Oak St;;;;;by the lake;",
		]);
	});

	test("a pronunciation of such an address is in seven components too, at the same places", () => {
		const components: Address["components"] = [
			{ kind: "name", value: "永田町", phonetic: "Nagatacho" },
			{ kind: "region", value: "東京都", phonetic: "Tokyo" },
		];
		const address: Address = { components, phoneticScript: "Latn" };
		expect(addressOf(address)).toEqual({
			lines: [
				"ADR;ALTID=1:;;永田町;;東京都;;",
				"ADR;ALTID=1;PHONETIC=script;SCRIPT=Latn:;;Nagatacho;;Tokyo;;",
			],
			issues: [],
		});
		expectRoundTrip([cardOf({ addresses: { a1: address } })]);
	});

	test("says where the address is as parameters: LABEL, CC, GEO and TZ", () => {
		const address: Address = {
			full: "54321 Oak St\nReston, VA",
			countryCode: "US",
			coordinates: "geo:38.95,-77.35",
			timeZone: "America/New_York",
			contexts: { private: true, billing: true, delivery: true },
			pref: 1,
		};
		expect(addressOf(address)).toEqual({
			lines: [
				'ADR;PREF=1;TYPE=home,billing,delivery;LABEL="54321 Oak St^nReston, VA";CC=US;GEO="geo:38.95,-77.35";TZ=America/New_York:;;;;;;',
			],
			issues: [],
		});
	});

	test("a place the import would not read as one is said, and the rest written", () => {
		const address: Address = {
			full: "a",
			countryCode: "USA",
			coordinates: "38.95,-77.35",
			timeZone: "EST",
		};
		expect(addressOf(address)).toEqual({
			lines: ["ADR;LABEL=a:;;;;;;"],
			issues: [
				refused("/addresses/a1/countryCode"),
				refused("/addresses/a1/coordinates"),
				refused("/addresses/a1/timeZone"),
			],
		});
	});

	test("a country code reads back in capitals, and a \\n of a full address as a line break", () => {
		expect(addressOf({ countryCode: "fr", full: String.raw`a\nb` })).toEqual({
			lines: [String.raw`ADR;LABEL=a\nb;CC=FR:;;;;;;`],
			issues: [
				{ severity: "warning", code: "export-altered", path: "/addresses/a1/full" },
				info("export-altered", "/addresses/a1/countryCode"),
			],
		});
	});

	test("a \\N in capitals reads back as a line break too: said", () => {
		expect(addressOf({ full: String.raw`a\Nb` })).toEqual({
			lines: [String.raw`ADR;LABEL=a\Nb:;;;;;;`],
			issues: [{ severity: "warning", code: "export-altered", path: "/addresses/a1/full" }],
		});
	});

	test("a country code alone says where: the address is written", () => {
		expect(addressOf({ countryCode: "FR" })).toEqual({
			lines: ["ADR;CC=FR:;;;;;;"],
			issues: [],
		});
		expectRoundTrip([cardOf({ addresses: { a1: { countryCode: "FR" } } })]);
	});

	test("an address that says nowhere a vCard can hold is left out", () => {
		const address = { components: [{ kind: "separator", value: ", " }], pref: 1 };
		expect(addressOf(address as Address)).toEqual({
			lines: [],
			issues: [info("not-exported", "/addresses/a1/components"), refused("/addresses/a1")],
		});
	});

	test("the label of the phone is the X-ABLabel of its group", () => {
		const address = { full: "a", "remileduc.github.io:label": "Summer house" };
		expect(addressOf(address).lines).toEqual([
			"item1.ADR;LABEL=a:;;;;;;",
			"item1.X-ABLABEL:Summer house",
		]);
	});

	test("components that state no order are a set: read back in another one, nothing is said", () => {
		const components: Address["components"] = [
			{ kind: "country", value: "USA" },
			{ kind: "locality", value: "Reston" },
		];
		expect(addressOf({ components })).toEqual({ lines: ["ADR:;;;Reston;;;USA"], issues: [] });
		expectRoundTrip([cardOf({ addresses: { a1: { components } } })]);
	});

	test("an order the Card states that is the one the import reads is not said to change", () => {
		const short: Address["components"] = [
			{ kind: "postOfficeBox", value: "PO 1" },
			{ kind: "apartment", value: "Apt 2" },
			{ kind: "name", value: "Main St" },
			{ kind: "locality", value: "Town" },
		];
		expect(addressOf({ components: short, isOrdered: true })).toEqual({
			lines: ["ADR:PO 1;Apt 2;Main St;Town;;;"],
			issues: [info("not-exported", "/addresses/a1/isOrdered")],
		});
		// The details of RFC 9554 are read where the component they say stood.
		const long: Address["components"] = [
			{ kind: "room", value: "R1" },
			{ kind: "building", value: "B" },
			{ kind: "number", value: "5" },
			{ kind: "name", value: "Oak St" },
			{ kind: "locality", value: "Town" },
		];
		expect(addressOf({ components: long, isOrdered: true })).toEqual({
			lines: ["ADR:;R1 B;5 Oak St;Town;;;;R1;;;5;Oak St;B;;;;;"],
			issues: [info("not-exported", "/addresses/a1/isOrdered")],
		});
	});

	test("the order and the separators of the components have no place: said", () => {
		const address: Address = {
			components: [
				{ kind: "postcode", value: "100-8994" },
				{ kind: "separator", value: " " },
				{ kind: "region", value: "Tokyo" },
			],
			isOrdered: true,
			defaultSeparator: ", ",
		};
		expect(addressOf(address)).toEqual({
			lines: ["ADR:;;;;Tokyo;100-8994;"],
			issues: [
				info("not-exported", "/addresses/a1/components"),
				info("export-altered", "/addresses/a1/components"),
				info("not-exported", "/addresses/a1/isOrdered"),
				info("not-exported", "/addresses/a1/defaultSeparator"),
			],
		});
	});

	test("a pronunciation is a second ADR of an ALTID set, said at the place of each value", () => {
		const address: Address = {
			components: [
				{ kind: "number", value: "1-7-1", phonetic: "1-7-1" },
				{ kind: "name", value: "永田町", phonetic: "Nagatacho" },
				{ kind: "locality", value: "千代田区", phonetic: "Chiyoda-ku" },
				{ kind: "region", value: "東京都" },
			],
			phoneticScript: "Latn",
		};
		expect(addressOf(address)).toEqual({
			lines: [
				"ADR;ALTID=1:;;1-7-1 永田町;千代田区;東京都;;;;;;1-7-1;永田町;;;;;;",
				"ADR;ALTID=1;PHONETIC=script;SCRIPT=Latn:;;;Chiyoda-ku;;;;;;;1-7-1;Nagatacho;;;;;;",
			],
			issues: [],
		});
	});

	test("a component that has no pronunciation after one that has ends the second ADR with no comma", () => {
		const address: Address = {
			components: [
				{ kind: "locality", value: "Paris", phonetic: "pa.ri" },
				{ kind: "locality", value: "Lutèce" },
			],
			phoneticSystem: "ipa",
		};
		expect(addressOf(address)).toEqual({
			lines: ["ADR;ALTID=1:;;;Paris,Lutèce;;;", "ADR;ALTID=1;PHONETIC=ipa:;;;pa.ri;;;"],
			issues: [],
		});
	});

	describe("an Address a GEO or a TZ made, written as an ADR", () => {
		test("comes back as it was", () => {
			const text = vcard("FN:A", "TZ;TYPE=work:Europe/Paris", "item1.GEO:geo:46.2,6.1");
			const { cards } = importVCards(text);
			const exported = exportVCards(cards, { profile: "rfc" });
			expect(exported.issues).toEqual([]);
			expect(importVCards(exported.text).cards).toEqual(cards);
		});

		test("leaves out a parameter it kept that an ADR would read: the Address says no such thing", () => {
			const vCardParams = {
				label: "a",
				cc: "fr",
				geo: "geo:1,2",
				phonetic: "ipa",
				"x-a": "b",
			};
			const address: Address = { timeZone: "Europe/Paris", vCardParams };
			expect(addressOf(address)).toEqual({
				lines: ["ADR;TZ=Europe/Paris;X-A=b:;;;;;;"],
				issues: [
					info("not-exported", "/addresses/a1/vCardParams/label"),
					info("not-exported", "/addresses/a1/vCardParams/cc"),
					info("not-exported", "/addresses/a1/vCardParams/geo"),
					info("not-exported", "/addresses/a1/vCardParams/phonetic"),
				],
			});
		});

		test("keeps one an ADR would not read: no country code, or two values where it reads one", () => {
			const vCardParams = { cc: "france", label: ["12 Main St", "Springfield"] };
			const address: Address = { timeZone: "Europe/Paris", vCardParams };
			expect(addressOf(address)).toEqual({
				lines: ["ADR;TZ=Europe/Paris;CC=france;LABEL=12 Main St,Springfield:;;;;;;"],
				issues: [],
			});
		});

		test("says the word X-OTHER it kept: on an ADR it is the type Other of Android", () => {
			const vCardParams = { type: ["X-OTHER", "x-boat"], group: "g" };
			const address: Address = { timeZone: "Europe/Paris", vCardParams };
			const kept: Card["vCardProps"] = [
				["x-ablabel", { group: "g", index: "1" }, "text", "L"],
			];
			const { lines, issues } = written({ addresses: { a1: address }, vCardProps: kept });
			expect(lines.slice(1)).toEqual([
				"g.ADR;TZ=Europe/Paris;TYPE=X-OTHER,x-boat:;;;;;;",
				"g.X-ABLABEL;INDEX=1:L",
			]);
			expect(said(issues)).toEqual([
				info("export-altered", "/addresses/a1/vCardParams/type"),
			]);
			// The file the fuzz found it in: the label that is none keeps the words as words.
			const text = vcard("g.X-ABLabel;INDEX=1:L", "g.TZ;TYPE=X-OTHER,x-boat:Europe/Paris");
			expectRoundTrip(importVCards(text).cards);
		});

		test("keeps a GEO that is no geo: URI and a TZ that names no zone: an ADR reads neither", () => {
			const address: Address = { full: "a", vCardParams: { geo: "x", tz: "y" } };
			expect(addressOf(address)).toEqual({
				lines: ["ADR;LABEL=a;GEO=x;TZ=y:;;;;;;"],
				issues: [],
			});
		});

		test("leaves out a PHONETIC of several values: any makes an ADR a pronunciation", () => {
			const vCardParams = { phonetic: ["ipa", "jyut"] };
			const address: Address = { coordinates: "geo:1,2", vCardParams };
			expect(addressOf(address)).toEqual({
				lines: ['ADR;GEO="geo:1,2":;;;;;;'],
				issues: [info("not-exported", "/addresses/a1/vCardParams/phonetic")],
			});
		});

		test("says once a parameter it kept that the Address says itself", () => {
			const address: Address = {
				full: "Paris",
				countryCode: "FR",
				coordinates: "geo:1,2",
				timeZone: "Europe/Paris",
				vCardParams: { label: "Lyon", cc: "DE", geo: "geo:9,9", tz: "Europe/Rome" },
			};
			expect(addressOf(address)).toEqual({
				lines: ['ADR;LABEL=Paris;CC=FR;GEO="geo:1,2";TZ=Europe/Paris:;;;;;;'],
				issues: [
					info("not-exported", "/addresses/a1/vCardParams/label"),
					info("not-exported", "/addresses/a1/vCardParams/cc"),
					info("not-exported", "/addresses/a1/vCardParams/geo"),
					info("not-exported", "/addresses/a1/vCardParams/tz"),
				],
			});
		});

		test("leaves out a zone it kept, as it does a place", () => {
			const address: Address = { full: "a", vCardParams: { tz: "Europe/Paris" } };
			expect(addressOf(address)).toEqual({
				lines: ["ADR;LABEL=a:;;;;;;"],
				issues: [info("not-exported", "/addresses/a1/vCardParams/tz")],
			});
		});
	});

	test("the addresses stand after the emails, in the order of a card", () => {
		const card: Partial<Card> = {
			name: { full: "A" },
			addresses: { a1: { full: "a" } },
			emails: { e1: { address: "a@b.example" } },
		};
		expect(written(card).lines.slice(1)).toEqual(["EMAIL:a@b.example", "ADR;LABEL=a:;;;;;;"]);
	});

	test("every address of a Card is written, in the order of the Card", () => {
		const addresses: Card["addresses"] = { a1: { full: "a" }, a2: { full: "b" } };
		expect(written({ addresses }).lines.slice(1)).toEqual([
			"ADR;LABEL=a:;;;;;;",
			"ADR;LABEL=b:;;;;;;",
		]);
	});
});

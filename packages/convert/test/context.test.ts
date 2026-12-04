import { readFileSync } from "node:fs";
import { isId, nextId } from "@vcards-io/jscontact";
import { parseVCards, type VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { ConvertContext, ID_PREFIXES, type IdCollection } from "../src/context.js";
import { isUnsafeKey } from "../src/keys.js";
import { fixtureRoot, vcard } from "./helpers/fixtures.js";

const collections = Object.keys(ID_PREFIXES) as IdCollection[];

function contextOf(...lines: string[]): ConvertContext {
	const [card] = parseVCards(vcard(...lines)).cards;
	if (card === undefined) throw new Error("the card did not parse");
	return new ConvertContext(card);
}

describe("Ids", () => {
	test("each collection counts on its own, from 1 and forward only", () => {
		const ctx = contextOf();
		expect([ctx.nextId("phones"), ctx.nextId("phones"), ctx.nextId("emails")]).toEqual([
			"tel1",
			"tel2",
			"email1",
		]);
		expect(ctx.nextId("phones")).toBe("tel3");
	});

	test("a prefix is one of a single collection and starts an Id as nextId numbers them", () => {
		expect(new Set(Object.values(ID_PREFIXES)).size).toBe(collections.length);
		for (const collection of collections) {
			const first = new ConvertContext({ version: "4.0", properties: [] }).nextId(collection);
			expect(isId(first), first).toBe(true);
			// What the editor will give an entry added to an empty map: the same Id.
			expect(nextId(undefined, ID_PREFIXES[collection])).toBe(first);
		}
	});

	test("the collections are the Id maps of the registry", () => {
		const registry = JSON.parse(
			readFileSync(`${fixtureRoot}jscontact/rfc9553-registry.json`, "utf-8"),
		) as { properties: Record<string, Record<string, string>> };
		const idMaps = Object.values(registry.properties).flatMap((properties) =>
			Object.entries(properties)
				.filter(([, signature]) => signature.startsWith("Id["))
				.map(([name]) => name),
		);
		expect([...collections].sort()).toEqual(idMaps.sort());
	});

	test("a card of 200 000 phones is numbered without a scan", () => {
		const ctx = contextOf();
		let last = "";
		for (let i = 0; i < 200_000; i++) last = ctx.nextId("phones");
		expect(last).toBe("tel200000");
	});
});

describe("groups", () => {
	test("the members of a group are found by its name, with its label", () => {
		const ctx = contextOf(
			"item1.TEL:1",
			"item1.X-ABLabel:Boat",
			"item2.EMAIL:a@b.example",
			"TEL:2",
		);
		expect([...ctx.groups.keys()]).toEqual(["item1", "item2"]);
		expect(ctx.groups.get("item1")?.members.map((p) => p.name)).toEqual(["TEL"]);
		expect(ctx.groups.get("item1")?.label?.value).toEqual({ kind: "text", value: "Boat" });
	});
});

describe("pick", () => {
	test("chooses once among the properties of a name that are read", () => {
		const ctx = contextOf(
			"X-A;DERIVED=true:0",
			"X-A;ALTID=1;LANGUAGE=fr:1",
			"X-A;ALTID=1:2",
			"X-B:3",
			"X-A:4",
		);
		const seen: VProperty[][] = [];
		const last = (candidates: VProperty[]) => {
			seen.push(candidates);
			return candidates.at(-1);
		};
		expect(ctx.pick("X-A", last)).toBe(ctx.pick("X-A", last));
		// Neither the derived one nor the member of an ALTID set that is not its base.
		expect(seen.map((candidates) => candidates.map((p) => p.value))).toEqual([
			[
				{ kind: "unknown", raw: "2" },
				{ kind: "unknown", raw: "4" },
			],
		]);
	});

	test("keeps the choice of one name apart from that of another", () => {
		const ctx = contextOf("X-A:1", "X-B:2");
		const first = <T>(candidates: T[]) => candidates[0];
		expect(ctx.pick("X-A", first)?.name).toBe("X-A");
		expect(ctx.pick("X-B", first)?.name).toBe("X-B");
		expect(ctx.pick("X-C", first)).toBeUndefined();
	});
});

describe("keys that come from the input", () => {
	test("__proto__ and a key over 255 characters are the keys no Card can hold", () => {
		expect(isUnsafeKey("__proto__")).toBe(true);
		expect(isUnsafeKey("a".repeat(256))).toBe(true);
		for (const key of ["constructor", "toString", "__PROTO__", "", "proto", "a".repeat(255)]) {
			expect(isUnsafeKey(key), key).toBe(false);
		}
	});

	test("the length is the one a path gives the key: ~ and / count twice", () => {
		expect(isUnsafeKey("~".repeat(127))).toBe(false);
		expect(isUnsafeKey(`${"/".repeat(127)}a`)).toBe(false);
		expect(isUnsafeKey("~".repeat(128))).toBe(true);
		expect(isUnsafeKey(`${"a".repeat(254)}/`)).toBe(true);
	});
});

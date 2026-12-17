// The ALTID sets of a card (RFC 6350 5.4, RFC 9555 2.3.1 and 2.3.11): the properties of one name
// that say one thing in several languages, or how to pronounce it.

import type { VCard, VProperty } from "@vcards-io/vcard";
import { isDerived, soleParam } from "./params.js";
import { stringOf } from "./values.js";

/** RFC 9554 4.6 defines PHONETIC for these two: on any other property it is a parameter like another. */
const PRONOUNCED: ReadonlySet<string> = new Set(["N", "ADR"]);

const LANGUAGE = "LANGUAGE";

/** The sets of one card, indexed once: which property of each is read, and what the others are. */
export class AlternativeSets {
	private readonly bases = new Map<VProperty, VProperty>();
	private readonly pronunciations = new Map<VProperty, VProperty>();
	private readonly pairs = new Set<VProperty>();

	constructor(card: VCard) {
		const byName = setsByName(card);
		// The sets of LANGUAGE first: the language of the Card is the base of its own set.
		this.indexAll(byName.get(LANGUAGE), LANGUAGE, undefined);
		const language = card.properties
			.filter((p) => p.name === LANGUAGE && !isDerived(p) && !this.isAlternative(p))
			.map((p) => stringOf(p, "language-tag"))
			.find((tag) => tag !== undefined);
		for (const [name, sets] of byName) {
			if (name !== LANGUAGE) this.indexAll(sets, name, language?.toLowerCase());
		}
	}

	private indexAll(
		sets: ReadonlyMap<string, VProperty[]> | undefined,
		name: string,
		language: string | undefined,
	): void {
		for (const members of sets?.values() ?? []) {
			if (members.length > 1) this.index(name, members, language);
		}
	}

	private index(name: string, members: VProperty[], language: string | undefined): void {
		const isPhonetic = (p: VProperty) => PRONOUNCED.has(name) && p.params.has("PHONETIC");
		const written = members.filter((p) => !isPhonetic(p));
		// Without a language it is the default; else the language of the card; else the first.
		const base =
			written.find((p) => !p.params.has(LANGUAGE)) ??
			written.find((p) => isIn(p, language)) ??
			written[0];
		if (base === undefined) return;
		for (const member of members) if (member !== base) this.bases.set(member, base);
		// Of several written members, nothing says which one is pronounced: none is.
		const pronunciation = written.length === 1 ? members.find(isPhonetic) : undefined;
		if (pronunciation !== undefined) this.pronunciations.set(base, pronunciation);
		if (pronunciation !== undefined && members.length === 2) this.pairs.add(base);
	}

	/** The property a member of a set says again; undefined for the base and outside a set. */
	baseOf(p: VProperty): VProperty | undefined {
		return this.bases.get(p);
	}

	/** The first PHONETIC member of a set, when its base is the only one written. */
	pronunciationOf(base: VProperty): VProperty | undefined {
		return this.pronunciations.get(base);
	}

	/** Whether the set of a base holds it and its pronunciation, and nothing else. */
	isPair(base: VProperty): boolean {
		return this.pairs.has(base);
	}

	/** Whether a property says in another language what its base says: it is kept as it is. */
	isAlternative(p: VProperty): boolean {
		const base = this.bases.get(p);
		return base !== undefined && this.pronunciations.get(base) !== p;
	}
}

function isIn(p: VProperty, language: string | undefined): boolean {
	return language !== undefined && soleParam(p, LANGUAGE)?.toLowerCase() === language;
}

/** The properties that have one ALTID, by name then by its value. */
function setsByName(card: VCard): Map<string, Map<string, VProperty[]>> {
	const byName = new Map<string, Map<string, VProperty[]>>();
	for (const p of card.properties) {
		const altId = soleParam(p, "ALTID");
		// A derived property is not read at all: it is the base of nothing.
		if (altId === undefined || altId === "" || isDerived(p)) continue;
		let sets = byName.get(p.name);
		if (sets === undefined) {
			sets = new Map();
			byName.set(p.name, sets);
		}
		const members = sets.get(altId);
		if (members === undefined) sets.set(altId, [p]);
		else members.push(p);
	}
	return byName;
}

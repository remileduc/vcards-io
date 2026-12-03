@vcards-io/convert
==================

vCard <-> JSContact conversion (RFC 9555) with Android, Apple and RFC export profiles

Status: milestone 4, checkpoint 2 of 4 (the simple handlers).
`importVCards` and `vcardToJSContact` convert the properties that map one
to one (UID, FN, ORG, TITLE, EMAIL, TEL, URL, PHOTO, NOTE, RELATED and the
like) and keep the others in `vCardProps`: N, ADR and the dates come
next. See `docs/plan.md` at the repository root.

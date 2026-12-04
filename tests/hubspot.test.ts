// HubSpot client: auth header, URL building, paging, friendly errors, ensure-property (mocked fetch).
// Usage: tsx tests/hubspot.test.ts
import { hsEnsureProperty, hsFetch, hsSearchAll, HubSpotError } from '../src/shared/hubspot';

let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
const calls: Call[] = [];
let script: Array<{ status: number; json?: unknown }> = [];
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
  const r = script.shift() ?? { status: 200, json: {} };
  return { ok: r.status < 400, status: r.status, json: async () => r.json ?? null } as any;
};

(async () => {
  script = [{ status: 200, json: { portalId: 1 } }];
  const r = await hsFetch<any>('tok', '/account-info/v3/details');
  ok(r.portalId === 1 && calls[0].url === 'https://api.hubapi.com/account-info/v3/details' && calls[0].headers.Authorization === 'Bearer tok', 'GET with bearer token');

  script = [{ status: 401, json: { message: 'bad' } }];
  try { await hsFetch('tok', '/x'); ok(false, '401 throws'); } catch (e) { ok(e instanceof HubSpotError && e.status === 401 && /نامعتبر/.test(e.message), '401 -> friendly Persian message'); }

  try { await hsFetch('', '/x'); ok(false, 'empty token throws'); } catch (e) { ok(/وارد نشده/.test((e as Error).message), 'empty token -> not configured'); }

  calls.length = 0;
  script = [
    { status: 200, json: { results: [{ id: '1', properties: {} }], paging: { next: { after: '200' } } } },
    { status: 200, json: { results: [{ id: '2', properties: {} }] } },
  ];
  const all = await hsSearchAll('tok', 'deals', [{ filters: [{ propertyName: 'hs_is_closed_won', operator: 'EQ', value: 'true' }] }], ['dealname']);
  ok(all.length === 2 && calls.length === 2 && calls[1].body.after === '200' && calls[0].body.limit === 200, 'search follows paging.next.after');

  calls.length = 0;
  script = [{ status: 404, json: { message: 'nf' } }, { status: 201, json: {} }];
  const created = await hsEnsureProperty('tok', 'contacts', { name: 'national_code', label: 'کد ملی', type: 'string', fieldType: 'text', groupName: 'contactinformation' });
  ok(created === 'created' && calls[1].method === 'POST' && calls[1].url.endsWith('/crm/v3/properties/contacts'), 'ensureProperty creates a missing property');

  calls.length = 0;
  script = [{ status: 200, json: {} }];
  ok((await hsEnsureProperty('tok', 'contacts', { name: 'national_code', label: 'x', type: 'string', fieldType: 'text', groupName: 'g' })) === 'exists' && calls.length === 1, 'ensureProperty keeps an existing property');

  console.log(fails ? `\n${fails} FAILED` : '\nall passed');
  process.exit(fails ? 1 : 0);
})();

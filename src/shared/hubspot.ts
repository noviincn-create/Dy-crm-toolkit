/**
 * HubSpot REST client (Private App token, Bearer). Pure `fetch` calls, so it runs in the service worker and in extension pages
 * (host permission for api.hubapi.com removes CORS) and can be tested with a mocked `fetch`.
 */
import { HUBSPOT_API } from "./config";

export class HubSpotError extends Error {
  constructor(message: string, readonly status: number, readonly category?: string) {
    super(message);
    this.name = "HubSpotError";
  }
}

export interface HsObject {
  id: string;
  properties: Record<string, string | null | undefined>;
  createdAt?: string;
  updatedAt?: string;
}

export interface HsPage<T = HsObject> {
  results: T[];
  paging?: { next?: { after?: string } };
}

export type HsObjectType = "contacts" | "companies" | "deals" | "line_items" | "products";

export interface HsFilter {
  propertyName: string;
  operator: "EQ" | "NEQ" | "GTE" | "LTE" | "GT" | "LT" | "IN" | "HAS_PROPERTY" | "CONTAINS_TOKEN";
  value?: string;
  values?: string[];
}

const FRIENDLY: Record<number, string> = {
  401: "توکن HubSpot نامعتبر یا منقضی است؛ در تنظیمات افزونه توکن Private App را دوباره وارد کنید.",
  403: "توکن HubSpot دسترسی (scope) لازم برای این عملیات را ندارد.",
  429: "تعداد درخواست‌ها به HubSpot زیاد است؛ چند ثانیه بعد دوباره تلاش کنید.",
};

export async function hsFetch<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!token) throw new HubSpotError("توکن HubSpot در تنظیمات افزونه وارد نشده است.", 0);
  let res: Response;
  try {
    res = await fetch(`${HUBSPOT_API}${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (e) {
    throw new HubSpotError(`اتصال به HubSpot ناموفق بود: ${e instanceof Error ? e.message : String(e)}`, 0);
  }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as (T & { message?: string; category?: string }) | null;
  if (!res.ok) {
    const detail = json && typeof json === "object" && "message" in json ? String(json.message) : "";
    throw new HubSpotError(`${FRIENDLY[res.status] ?? `خطای HubSpot (${res.status})`}${detail && !FRIENDLY[res.status] ? `: ${detail}` : ""}`, res.status, json?.category);
  }
  return json as T;
}

export const hsAccount = (token: string): Promise<{ portalId: number; uiDomain?: string }> =>
  hsFetch(token, "/account-info/v3/details");

export const hsGet = (token: string, type: HsObjectType, id: string, properties: string[]): Promise<HsObject> =>
  hsFetch(token, `/crm/v3/objects/${type}/${encodeURIComponent(id)}?properties=${encodeURIComponent(properties.join(","))}`);

export const hsCreate = (token: string, type: HsObjectType, properties: Record<string, string>): Promise<HsObject> =>
  hsFetch(token, `/crm/v3/objects/${type}`, { method: "POST", body: { properties } });

export const hsUpdate = (token: string, type: HsObjectType, id: string, properties: Record<string, string>): Promise<HsObject> =>
  hsFetch(token, `/crm/v3/objects/${type}/${encodeURIComponent(id)}`, { method: "PATCH", body: { properties } });

/** One page of the CRM search API. `filterGroups` are OR-ed, filters inside a group are AND-ed. */
export const hsSearch = (
  token: string, type: HsObjectType, filterGroups: Array<{ filters: HsFilter[] }>, properties: string[], limit = 10, after?: string,
): Promise<HsPage> =>
  hsFetch(token, `/crm/v3/objects/${type}/search`, { method: "POST", body: { filterGroups, properties, limit, ...(after ? { after } : {}) } });

/** Follows `paging.next.after` (bounded). The search API caps a query at 10 000 results. */
export async function hsSearchAll(
  token: string, type: HsObjectType, filterGroups: Array<{ filters: HsFilter[] }>, properties: string[],
  onPage?: (page: number, count: number) => void, maxPages = 50,
): Promise<HsObject[]> {
  const out: HsObject[] = [];
  let after: string | undefined;
  for (let page = 1; page <= maxPages; page++) {
    onPage?.(page, out.length);
    const r = await hsSearch(token, type, filterGroups, properties, 200, after);
    out.push(...r.results);
    after = r.paging?.next?.after;
    if (!after) break;
  }
  return out;
}

/** Ids associated with each source object (v4 batch read), e.g. deals → line_items. */
export async function hsAssociations(token: string, from: HsObjectType, to: HsObjectType, ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 1000) {
    const r = await hsFetch<{ results: Array<{ from: { id: string }; to: Array<{ toObjectId: number | string }> }> }>(
      token, `/crm/v4/associations/${from}/${to}/batch/read`,
      { method: "POST", body: { inputs: ids.slice(i, i + 1000).map((id) => ({ id })) } },
    );
    for (const row of r.results ?? []) map.set(String(row.from.id), row.to.map((t) => String(t.toObjectId)));
  }
  return map;
}

/** Reads many objects by id (100 per call). Unknown ids are skipped. */
export async function hsBatchRead(token: string, type: HsObjectType, ids: string[], properties: string[]): Promise<HsObject[]> {
  const out: HsObject[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await hsFetch<HsPage>(token, `/crm/v3/objects/${type}/batch/read`, {
      method: "POST", body: { properties, inputs: ids.slice(i, i + 100).map((id) => ({ id })) },
    });
    out.push(...(r.results ?? []));
  }
  return out;
}

export interface HsPropertyDef {
  name: string;
  label: string;
  type: "string";
  fieldType: "text";
  groupName: string;
  description?: string;
}

/** Creates a custom property when it does not exist yet (needs the `crm.schemas.<type>.write` scope). */
export async function hsEnsureProperty(token: string, type: "contacts" | "companies", def: HsPropertyDef): Promise<"exists" | "created"> {
  try {
    await hsFetch(token, `/crm/v3/properties/${type}/${encodeURIComponent(def.name)}`);
    return "exists";
  } catch (e) {
    if (!(e instanceof HubSpotError) || e.status !== 404) throw e;
  }
  await hsFetch(token, `/crm/v3/properties/${type}`, { method: "POST", body: def });
  return "created";
}

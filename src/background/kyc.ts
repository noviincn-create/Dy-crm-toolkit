/** HubSpot side of the KYC flow (service worker): lookups, duplicate guards, create / update with custom properties. */
import { HS_PROP, HUBSPOT_TOKEN_KEY } from "../shared/config";
import {
  hsAccount, hsCreate, hsEnsureProperty, hsSearch, hsUpdate, HubSpotError, type HsFilter, type HsObject, type HsPropertyDef,
} from "../shared/hubspot";
import type { BgResponseMap, HsRef, KycKind } from "../shared/messages";

const CONTACT_PROPS = ["firstname", "lastname", "mobilephone", "salutation", HS_PROP.nationalCode, HS_PROP.birthDate, HS_PROP.fatherName];
const COMPANY_PROPS = ["name", "phone", "address", "zip", "description", HS_PROP.nationalId];

const DEFS: Record<KycKind, HsPropertyDef[]> = {
  person: [
    { name: HS_PROP.nationalCode, label: "کد ملی", type: "string", fieldType: "text", groupName: "contactinformation", description: "کد ملی ۱۰ رقمی (احراز هویت زحل)" },
    { name: HS_PROP.birthDate, label: "تاریخ تولد (شمسی)", type: "string", fieldType: "text", groupName: "contactinformation", description: "مثال 1377/06/30" },
    { name: HS_PROP.fatherName, label: "نام پدر", type: "string", fieldType: "text", groupName: "contactinformation" },
  ],
  company: [
    { name: HS_PROP.nationalId, label: "شناسه ملی", type: "string", fieldType: "text", groupName: "companyinformation", description: "شناسه ملی ۱۱ رقمی شرکت (زحل)" },
  ],
};

const ensured = new Set<KycKind>();
let account: { portalId: number; uiDomain?: string } | null = null;

async function token(): Promise<string> {
  const r = await chrome.storage.local.get<Record<string, string>>({ [HUBSPOT_TOKEN_KEY]: "" });
  return r[HUBSPOT_TOKEN_KEY] ?? "";
}

const mobileForms = (mobile: string): string[] => [`0${mobile}`, mobile, `+98${mobile}`, `98${mobile}`];
const arabic = (v: string): string => v.replace(/ی/g, "ي").replace(/ک/g, "ك");

async function url(t: string, kind: KycKind, id: string): Promise<string> {
  account ??= await hsAccount(t);
  const host = account.uiDomain || "app.hubspot.com";
  return `https://${host}/contacts/${account.portalId}/record/${kind === "person" ? "0-1" : "0-2"}/${id}`;
}

async function ref(t: string, kind: KycKind, o: HsObject): Promise<HsRef> {
  const props: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.properties)) if (v != null && v !== "") props[k] = String(v);
  const name = kind === "person" ? [props.firstname, props.lastname].filter(Boolean).join(" ") : props.name ?? "";
  return { id: o.id, name, url: await url(t, kind, o.id), props };
}

async function first(t: string, kind: KycKind, groups: Array<{ filters: HsFilter[] }>): Promise<HsRef | null> {
  const r = await hsSearch(t, kind === "person" ? "contacts" : "companies", groups, kind === "person" ? CONTACT_PROPS : COMPANY_PROPS, 1);
  return r.results[0] ? ref(t, kind, r.results[0]) : null;
}

export async function hsFindByCode(kind: KycKind, code: string): Promise<BgResponseMap["hsFindByCode"]> {
  const t = await token();
  const prop = kind === "person" ? HS_PROP.nationalCode : HS_PROP.nationalId;
  try {
    return { found: await first(t, kind, [{ filters: [{ propertyName: prop, operator: "EQ", value: code }] }]) };
  } catch (e) {
    // the custom property does not exist yet (nothing was ever saved with it): there cannot be a duplicate
    if (e instanceof HubSpotError && e.status === 400) return { found: null };
    throw e;
  }
}

export async function hsFindMobile(mobile: string): Promise<BgResponseMap["hsFindMobile"]> {
  const t = await token();
  return { found: await first(t, "person", mobileForms(mobile).map((m) => ({ filters: [{ propertyName: "mobilephone", operator: "EQ", value: m }] }))) };
}

/** First AND last name must match together (never each one alone). */
export async function hsNameTaken(firstName: string, lastName: string): Promise<BgResponseMap["hsNameTaken"]> {
  if (!firstName || !lastName) return { found: null };
  const t = await token();
  const pair = (f: string, l: string) => ({ filters: [{ propertyName: "firstname", operator: "EQ" as const, value: f }, { propertyName: "lastname", operator: "EQ" as const, value: l }] });
  return { found: await first(t, "person", [pair(firstName, lastName), pair(arabic(firstName), arabic(lastName))]) };
}

async function ensureProps(t: string, kind: KycKind): Promise<void> {
  if (ensured.has(kind)) return;
  for (const def of DEFS[kind]) {
    try {
      await hsEnsureProperty(t, kind === "person" ? "contacts" : "companies", def);
    } catch (e) {
      if (e instanceof HubSpotError && e.status === 403) {
        throw new Error(`ساخت فیلد «${def.label}» در HubSpot مجاز نیست؛ scope مربوط به crm.schemas را به Private App اضافه کنید یا فیلد با نام داخلی ${def.name} را دستی بسازید.`);
      }
      throw e;
    }
  }
  ensured.add(kind);
}

export async function hsSave(kind: KycKind, id: string | undefined, props: Record<string, string>): Promise<BgResponseMap["hsSave"]> {
  const t = await token();
  await ensureProps(t, kind);
  const type = kind === "person" ? "contacts" : "companies";
  const o = id ? await hsUpdate(t, type, id, props) : await hsCreate(t, type, props);
  return { id: o.id, url: await url(t, kind, o.id), created: !id };
}

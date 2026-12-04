/** Options page: HubSpot / Zohal / IPPanel secrets, invoice print settings and print footer. */
import {
  FOOTER_STORAGE_KEY, HUBSPOT_TOKEN_KEY, INVOICE_DEFAULTS, INVOICE_STORAGE_KEY, mergeFooterConfig, mergeInvoiceConfig,
  type FooterConfig, type FooterConfigInput, type InvoiceConfig, type InvoiceConfigInput, type InvoiceSeller,
} from "../shared/config";
import type { BgError, BgResponseMap } from "../shared/messages";

const SECRET_IDS = ["hubspotToken", "token", "ippanelApiKey"] as const;
const STORAGE_KEY: Record<(typeof SECRET_IDS)[number], string> = { hubspotToken: HUBSPOT_TOKEN_KEY, token: "token", ippanelApiKey: "ippanelApiKey" };

const $ = <T extends HTMLElement = HTMLInputElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from options.html`);
  return el as T;
};
let statusTimer = 0;

$<HTMLElement>("ver").textContent = "نسخه " + chrome.runtime.getManifest().version;

chrome.storage.local.get(Object.fromEntries(SECRET_IDS.map((id) => [STORAGE_KEY[id], ""]))).then((stored) => {
  SECRET_IDS.forEach((id) => { $(id).value = String(stored[STORAGE_KEY[id]] ?? ""); });
});

const say = (text: string, ok = false): void => {
  const el = $<HTMLElement>("status");
  el.textContent = text;
  el.className = ok ? "ok" : "";
  clearTimeout(statusTimer);
  if (text) statusTimer = window.setTimeout(() => say(""), 2500);
};

// tabs
const tabs = [["tab-hs", "p-hs"], ["tab-kyc", "p-kyc"], ["tab-inv", "p-inv"], ["tab-foot", "p-foot"]] as const;
tabs.forEach(([t, p]) => {
  $<HTMLElement>(t).onclick = () => tabs.forEach(([t2, p2]) => {
    $<HTMLElement>(t2).setAttribute("aria-selected", String(t2 === t));
    $<HTMLElement>(p2).hidden = p2 !== p;
  });
});

// show / hide secrets
document.querySelectorAll<HTMLElement>(".eye").forEach((b) => {
  b.onclick = () => {
    const i = $(b.dataset.for ?? "");
    i.type = i.type === "password" ? "text" : "password";
  };
});

async function saveSecrets(): Promise<void> {
  await chrome.storage.local.set(Object.fromEntries(SECRET_IDS.map((id) => [STORAGE_KEY[id], $(id).value.trim()])));
}

async function save(): Promise<void> {
  await saveSecrets();
  await saveInvoice();
  await saveFooter();
  say("ذخیره شد ✓", true);
}

$<HTMLElement>("save").onclick = () => void save();
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); }
});

// HubSpot connection test (the token is saved first, then the background checks it)
$<HTMLElement>("hs-test").onclick = async () => {
  const out = $<HTMLElement>("hs-status");
  out.textContent = "در حال بررسی…";
  out.className = "";
  try {
    await saveSecrets();
    const res = (await chrome.runtime.sendMessage({ type: "hsStatus" })) as BgResponseMap["hsStatus"] | BgError;
    if ("error" in res) throw new Error(res.error);
    out.textContent = `اتصال برقرار است ✓ (Portal ${res.portalId})`;
    out.className = "ok";
  } catch (e) {
    out.textContent = e instanceof Error ? e.message : String(e);
    out.className = "";
  }
};

// ---- invoice print (read by invoice/content.ts) ----
const INV_SELLER: Record<keyof InvoiceSeller, string> = {
  name: "inv-sname", guild: "inv-sguild", economicCode: "inv-seco", regNo: "inv-sreg", province: "inv-sprov", county: "inv-scounty", city: "inv-scity", postal: "inv-spostal", phone: "inv-sphone", address: "inv-saddr",
};
const sellerKeys = Object.keys(INV_SELLER) as Array<keyof InvoiceSeller>;

chrome.storage.local.get({ [INVOICE_STORAGE_KEY]: {} }).then((r) => {
  const c: InvoiceConfig = mergeInvoiceConfig(r[INVOICE_STORAGE_KEY] as InvoiceConfigInput);
  $("inv-ctrlp").checked = !!c.ctrlP;
  $("inv-buyer").checked = !!c.showBuyer;
  $("inv-title").value = c.title;
  $("inv-numfield").value = c.numberField;
  for (const k of sellerKeys) $(INV_SELLER[k]).value = c.seller[k];
});

async function saveInvoice(): Promise<void> {
  const seller = {} as InvoiceSeller;
  for (const k of sellerKeys) seller[k] = $(INV_SELLER[k]).value.trim();
  const cfg: InvoiceConfig = {
    ctrlP: $("inv-ctrlp").checked,
    showBuyer: $("inv-buyer").checked,
    title: $("inv-title").value.trim() || INVOICE_DEFAULTS.title,
    numberField: $("inv-numfield").value.trim() || INVOICE_DEFAULTS.numberField,
    seller,
  };
  await chrome.storage.local.set({ [INVOICE_STORAGE_KEY]: cfg });
}

// ---- print footer (read by footer/content.ts) ----
const FT_BOOL = { enabled: "ft-enabled", page: "ft-page", date: "ft-date", title: "ft-title", url: "ft-url", trimUrl: "ft-trim" } as const;
const ftKeys = Object.keys(FT_BOOL) as Array<keyof typeof FT_BOOL>;

chrome.storage.local.get({ [FOOTER_STORAGE_KEY]: {} }).then((r) => {
  const c = mergeFooterConfig(r[FOOTER_STORAGE_KEY] as FooterConfigInput);
  for (const k of ftKeys) $(FT_BOOL[k]).checked = !!c[k];
  $("ft-size").value = String(c.size);
});

async function saveFooter(): Promise<void> {
  const raw: FooterConfigInput = { size: Number($("ft-size").value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))) };
  for (const k of ftKeys) raw[k] = $(FT_BOOL[k]).checked;
  const cfg: FooterConfig = mergeFooterConfig(raw);
  $("ft-size").value = String(cfg.size);
  await chrome.storage.local.set({ [FOOTER_STORAGE_KEY]: cfg });
}

/** Constants and settings shared by the content scripts, the background worker and the options page. */

export const ZOHAL_URL = "https://service.zohal.io/api/v0/services/inquiry";
export const IPPANEL_URL = "https://edge.ippanel.com/v1/api/send";
export const OTP_LENGTH = 6;
export const OTP_PARAM_NAME = "otp";
export const OTP_PATTERN = "75cpgflgz2q9rxt"; // fixed: only param is "otp"
export const SENDER_NUMBER = "+983000505";
export const WELCOME_PATTERN = "4vegiqdx6umlmn2";

// ───────────── HubSpot ─────────────
export const HUBSPOT_API = "https://api.hubapi.com";
/** chrome.storage.local key of the HubSpot Private App token (read by the service worker and the report page only). */
export const HUBSPOT_TOKEN_KEY = "hubspotToken";

/** Custom HubSpot properties written by the KYC flow (created automatically on first use). */
export const HS_PROP = {
  nationalCode: "national_code", // contact: 10-digit Iranian national code
  birthDate: "birth_date_fa", // contact: Jalali "1377/06/30"
  fatherName: "father_name", // contact
  nationalId: "national_id", // company: 11-digit legal-entity ID
} as const;

/** Secrets: only ever read inside the background worker (and edited on the options page). */
export interface SecretSettings {
  token: string;
  ippanelApiKey: string;
}

// ───────────── Invoice print settings ─────────────
export interface InvoiceSeller {
  name: string;
  /** شمارهٔ صنفی; printed under «شماره ثبت / شماره ملی» when `regNo` is empty. */
  guild: string;
  /** شمارهٔ اقتصادی. */
  economicCode: string;
  /** شماره ثبت / شماره ملی (empty = `guild`). */
  regNo: string;
  province: string;
  /** شهرستان (empty = `city`). */
  county: string;
  city: string;
  postal: string;
  phone: string;
  address: string;
}

export interface InvoiceConfig {
  /** Ctrl+P on a deal record prints the invoice. */
  ctrlP: boolean;
  showBuyer: boolean;
  numberField: string;
  title: string;
  seller: InvoiceSeller;
}

export type InvoiceConfigInput = Partial<Omit<InvoiceConfig, "seller">> & { seller?: Partial<InvoiceSeller> };

export const INVOICE_DEFAULTS: InvoiceConfig = {
  ctrlP: true,
  showBuyer: true,
  numberField: "hs_object_id",
  title: "صورت‌حساب فروش کالا و خدمات",
  seller: {
    name: "کافی نت نوین",
    guild: "1404352002",
    economicCode: "",
    regNo: "",
    province: "خراسان رضوی",
    county: "",
    city: "مشهد",
    postal: "9189936636",
    phone: "09040201536",
    address: "قاسم‌آباد، بلوار امامیه ۳۳، کافی نت نوین",
  },
};

export const mergeInvoiceConfig = (raw: InvoiceConfigInput | null | undefined): InvoiceConfig => ({
  ...INVOICE_DEFAULTS,
  ...raw,
  seller: { ...INVOICE_DEFAULTS.seller, ...(raw?.seller ?? {}) },
});

/** chrome.storage.local key of the invoice settings. */
export const INVOICE_STORAGE_KEY = "invoiceCfg";

// ───────────── Print footer (پاورقی چاپی) ─────────────
export interface FooterConfig {
  enabled: boolean;
  /** "صفحه ۱ از ۳" (bottom, right). */
  page: boolean;
  /** Persian date + Tehran time of the print (bottom, left). */
  date: boolean;
  /** Page title (bottom, centre). */
  title: boolean;
  /** Page address (bottom, centre, second line). */
  url: boolean;
  /** Drop the query string of the address (the record path stays). */
  trimUrl: boolean;
  /** Font size in pt. */
  size: number;
}

export type FooterConfigInput = Partial<FooterConfig>;

export const FOOTER_DEFAULTS: FooterConfig = { enabled: true, page: true, date: true, title: true, url: true, trimUrl: true, size: 8 };

export const mergeFooterConfig = (raw: FooterConfigInput | null | undefined): FooterConfig => {
  const c = { ...FOOTER_DEFAULTS, ...raw };
  const size = Number(c.size);
  c.size = Number.isFinite(size) ? Math.min(14, Math.max(6, size)) : FOOTER_DEFAULTS.size;
  return c;
};

export const FOOTER_STORAGE_KEY = "footerCfg";


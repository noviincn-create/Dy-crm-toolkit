/** Typed message contract between the content scripts / extension pages and the background service worker. */
export type KycKind = "person" | "company";

/** A HubSpot record found by a KYC lookup. */
export interface HsRef {
  id: string;
  name: string;
  url: string;
  props: Record<string, string>;
}

export type ZohalEndpoint = "national_identity_inquiry" | "company_inquiry";

export type BgRequest =
  | { type: "zohal"; endpoint: ZohalEndpoint; body: Record<string, unknown> }
  | { type: "otpSend"; mobile: string }
  | { type: "welcome"; mobile: string; firstname?: string; lastname?: string }
  | { type: "otpVerify"; mobile: string; code: string }
  /** Token check: returns the HubSpot portal id. */
  | { type: "hsStatus" }
  | { type: "hsFindByCode"; kind: KycKind; code: string }
  | { type: "hsFindMobile"; mobile: string }
  | { type: "hsNameTaken"; first: string; last: string }
  /** Creates (no id) or updates a contact / company; custom properties are created on first use. */
  | { type: "hsSave"; kind: KycKind; id?: string; props: Record<string, string> };

export type BgRequestType = BgRequest["type"];

export interface ZohalResponse {
  result?: number;
  response_body?: { message?: string; data?: Record<string, unknown> };
}

export interface BgResponseMap {
  zohal: { status: number; json: ZohalResponse | null };
  otpSend: Record<string, never>;
  welcome: Record<string, never>;
  otpVerify: Record<string, never>;
  hsStatus: { portalId: number; uiDomain?: string };
  hsFindByCode: { found: HsRef | null };
  hsFindMobile: { found: HsRef | null };
  hsNameTaken: { found: HsRef | null };
  hsSave: { id: string; url: string; created: boolean };
}

export type BgError = { error: string };

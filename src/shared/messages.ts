/** Typed message contract between the content scripts / extension pages and the background service worker. */
export type ZohalEndpoint = "national_identity_inquiry" | "company_inquiry";

export type BgRequest =
  | { type: "zohal"; endpoint: ZohalEndpoint; body: Record<string, unknown> }
  | { type: "otpSend"; mobile: string }
  | { type: "welcome"; mobile: string; firstname?: string; lastname?: string }
  | { type: "otpVerify"; mobile: string; code: string }
  /** Token check: returns the HubSpot portal id. */
  | { type: "hsStatus" };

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
}

export type BgError = { error: string };

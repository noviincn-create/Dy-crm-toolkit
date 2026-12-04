/** Injected by esbuild (`define`) from package.json. */
declare const __VERSION__: string;

interface Window {
  /** Guards against loading the KYC content script twice. */
  __kycLoaded?: boolean;
}

/** KYC content script (ISOLATED world, any HubSpot page): a floating button opens the identity-check dialog. */
import { KycPanel } from "./panel";

const FAB_ID = "kyc-fab";
const DIALOG_ID = "kyc-dialog";

if (!window.__kycLoaded) {
  window.__kycLoaded = true;

  const fab = Object.assign(document.createElement("button"), { id: FAB_ID, type: "button", textContent: "احراز هویت", title: "احراز هویت (زحل)" });
  fab.setAttribute("dir", "rtl");
  fab.style.cssText =
    "position:fixed;left:18px;bottom:18px;z-index:2147483000;padding:11px 18px;border:0;border-radius:14px;cursor:pointer;" +
    'background:#4f46e5;color:#fff;font:700 14px Vazirmatn,"Segoe UI",Tahoma,sans-serif;box-shadow:0 8px 22px rgba(79,70,229,.4)';

  const dialog = Object.assign(document.createElement("div"), { id: DIALOG_ID });
  dialog.hidden = true;
  dialog.style.cssText = "position:fixed;left:18px;bottom:70px;z-index:2147483001;width:min(400px,calc(100vw - 36px))";

  const close = (): void => { dialog.hidden = true; };
  const panel = new KycPanel(close);
  dialog.append(panel.host);

  fab.onclick = () => {
    dialog.hidden = !dialog.hidden;
    if (!dialog.hidden) panel.focus();
  };

  const mount = (): void => {
    if (!fab.isConnected) document.body.append(fab, dialog);
  };
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
  // HubSpot is a single-page app: put the button back if the page tree is rebuilt
  new MutationObserver(() => { if (document.body && !fab.isConnected) mount(); }).observe(document.documentElement, { childList: true });
}

/** Opens the sales dashboard (extension page report.html): omnibox keyword `nv` and the toolbar button. */
const REPORT_PAGE = "report.html";

export async function openReport(): Promise<void> {
  const url = chrome.runtime.getURL(REPORT_PAGE);
  const [existing] = await chrome.tabs.query({ url });
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url });
}

const isReport = (text: string): boolean => {
  const t = text.trim().toLowerCase();
  return t === "" || t === "report" || t === "گزارش";
};

export function installReport(): void {
  chrome.omnibox.setDefaultSuggestion({ description: "گزارش فروش نوین (Enter)" });
  chrome.omnibox.onInputChanged.addListener((text, suggest) => {
    if (text.trim() === "" || "report".startsWith(text.trim().toLowerCase())) suggest([{ content: "report", description: "report — داشبورد فروش نوین" }]);
    else suggest([]);
  });
  chrome.omnibox.onInputEntered.addListener((text) => { if (isReport(text)) void openReport(); });
  chrome.action.onClicked.addListener(() => { void openReport(); });
}

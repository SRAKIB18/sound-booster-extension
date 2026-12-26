const OFFSCREEN_URL = "offscreen.html";
const DEFAULT_CONFIG = {
  enabled: false,
  volume: 100,
  muted: false,
  bass: 0,
  treble: 0,
  stereoWidth: 0,
  mono: false,
  eq: [0, 0, 0, 0, 0],
  compressor: false,
  preset: "Custom"
};

async function ensureOffscreenDocument() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA"],
    justification: "Capture and process the active tab audio while the popup is closed."
  });
}

async function readActiveTabs() {
  const result = await chrome.storage.session.get("activeTabs");
  return result.activeTabs || {};
}

async function updateActiveTab(tabId, value) {
  const activeTabs = await readActiveTabs();
  if (value) activeTabs[String(tabId)] = value;
  else delete activeTabs[String(tabId)];
  await chrome.storage.session.set({ activeTabs });
  return activeTabs;
}

async function sendToOffscreen(message) {
  if (!(await chrome.offscreen.hasDocument())) return;
  return chrome.runtime.sendMessage(message);
}

async function startCapture(tabId, config, streamId) {
  // Request the stream ID before awaiting storage. tabCapture must be invoked
  // directly in the extension user-action flow.
  streamId ||= await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  const current = await readActiveTabs();
  if (current[String(tabId)]) {
    await sendToOffscreen({ type: "AUDIO_CONFIG", tabId, config });
    await updateActiveTab(tabId, { enabled: true });
    return { ok: true, alreadyActive: true };
  }
  // Chrome 116+ lets the offscreen document consume a worker-created ID.
  await ensureOffscreenDocument();
  await updateActiveTab(tabId, { enabled: true });
  const result = await sendToOffscreen({ type: "AUDIO_START", tabId, streamId, config });
  if (result?.ok === false) {
    await updateActiveTab(tabId, null);
    return result;
  }
  return { ok: true };
}

async function stopCapture(tabId) {
  await updateActiveTab(tabId, null);
  await sendToOffscreen({ type: "AUDIO_STOP", tabId });
  return { ok: true };
}

async function saveSiteConfig(host, config) {
  const { siteSettings = {} } = await chrome.storage.local.get("siteSettings");
  siteSettings[host] = config;
  await chrome.storage.local.set({ siteSettings });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const run = async () => {
    switch (message?.type) {
      case "START_CAPTURE":
        return startCapture(message.tabId, message.config, message.streamId);
      case "STOP_CAPTURE":
        return stopCapture(message.tabId);
      case "UPDATE_AUDIO": {
        const activeTabs = await readActiveTabs();
        if (activeTabs[String(message.tabId)]) {
          await sendToOffscreen({ type: "AUDIO_CONFIG", tabId: message.tabId, config: message.config });
        }
        return { ok: true };
      }
      case "GET_AUDIO_STATE": {
        const activeTabs = await readActiveTabs();
        const { levels = {} } = await chrome.storage.session.get("levels");
        return { active: Boolean(activeTabs[String(message.tabId)]), level: levels[String(message.tabId)] || 0 };
      }
      case "LEVEL_UPDATE": {
        const { levels = {} } = await chrome.storage.session.get("levels");
        levels[String(message.tabId)] = message.level || 0;
        await chrome.storage.session.set({ levels });
        return { ok: true };
      }
      case "CAPTURE_ENDED":
        await updateActiveTab(message.tabId, null);
        return { ok: true };
      case "SAVE_SITE_CONFIG":
        await saveSiteConfig(message.host, message.config);
        return { ok: true };
      case "RESET_ALL": {
        const activeTabs = await readActiveTabs();
        for (const tabId of Object.keys(activeTabs)) await sendToOffscreen({ type: "AUDIO_STOP", tabId: Number(tabId) });
        await chrome.storage.local.clear();
        await chrome.storage.session.clear();
        if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
        return { ok: true };
      }
      default:
        return undefined;
    }
  };
  run().then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message }));
  return true;
});

chrome.tabs.onRemoved.addListener(tabId => {
  stopCapture(tabId).catch(() => {});
});

chrome.commands.onCommand.addListener(async command => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url) return;
  let host;
  try { host = new URL(tab.url).hostname; } catch { return; }
  const { siteSettings = {} } = await chrome.storage.local.get("siteSettings");
  const config = { ...DEFAULT_CONFIG, ...(siteSettings[host] || {}) };
  if (command === "toggle-booster") {
    const activeTabs = await readActiveTabs();
    if (activeTabs[String(tab.id)]) {
      config.enabled = false;
      await saveSiteConfig(host, config);
      await stopCapture(tab.id);
    } else {
      config.enabled = true;
      await saveSiteConfig(host, config);
      await startCapture(tab.id, config);
    }
  } else if (command === "volume-up" || command === "volume-down") {
    config.volume = Math.max(100, Math.min(600, config.volume + (command === "volume-up" ? 10 : -10)));
    await saveSiteConfig(host, config);
    await sendToOffscreen({ type: "AUDIO_CONFIG", tabId: tab.id, config });
  }
});

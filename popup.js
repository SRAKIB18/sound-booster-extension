const defaults = { enabled: false, volume: 100, muted: false, bass: 0, treble: 0, stereoWidth: 0, mono: false, eq: [0, 0, 0, 0, 0], compressor: false, preset: "Custom" };
const profiles = {
  Movie: { volume: 130, bass: 2, treble: 2, stereoWidth: 16, mono: false, eq: [3, 1, 0, 2, 3], compressor: true },
  Music: { volume: 140, bass: 3, treble: 2, stereoWidth: 22, mono: false, eq: [4, 2, -1, 2, 3], compressor: false },
  Voice: { volume: 120, bass: -1, treble: 3, stereoWidth: 0, mono: false, eq: [-2, 1, 3, 3, 4], compressor: true },
  Gaming: { volume: 140, bass: 2, treble: 4, stereoWidth: 28, mono: false, eq: [2, 1, 0, 3, 4], compressor: false },
  Headphone: { volume: 130, bass: 1, treble: 2, stereoWidth: 18, mono: false, eq: [2, 1, 0, 2, 2], compressor: false },
  Podcast: { volume: 120, bass: -2, treble: 3, stereoWidth: 0, mono: true, eq: [-2, 0, 3, 3, 2], compressor: true }
};
let tabId;
let host = "";
let config = { ...defaults };
let customPreset = null;
let audioEnabled = false;
let saveTimer;
let settingsDirty = false;

const $ = id => document.getElementById(id);
const volume = $("volume");
const bass = $("bass");
const treble = $("treble");
const stereoWidth = $("stereoWidth");
const eqInputs = [...document.querySelectorAll("[data-band]")];

async function message(payload) {
  return chrome.runtime.sendMessage(payload);
}

function setRangeFill(input, min, max) {
  const range = Number(input.value) - min;
  const percentage = (range / (max - min)) * 100;
  input.style.setProperty("--fill", `${percentage}%`);
}

function draw() {
  volume.value = config.volume;
  bass.value = config.bass;
  treble.value = config.treble;
  stereoWidth.value = config.stereoWidth;
  eqInputs.forEach((input, index) => {
    input.value = config.eq[index] ?? 0;
    document.querySelector(`[data-value="${index}"]`).textContent = `${config.eq[index] > 0 ? "+" : ""}${config.eq[index]}`;
    setRangeFill(input, -12, 12);
  });
  setRangeFill(volume, 100, 600);
  setRangeFill(bass, -12, 12);
  setRangeFill(treble, -12, 12);
  setRangeFill(stereoWidth, 0, 100);
  $("volumeNumber").textContent = config.volume;
  $("bassValue").textContent = `${config.bass > 0 ? "+" : ""}${config.bass} dB`;
  $("trebleValue").textContent = `${config.treble > 0 ? "+" : ""}${config.treble} dB`;
  $("muteLabel").textContent = config.muted ? "Unmute" : "Mute";
  $("muteIcon").textContent = config.muted ? "◖̸" : "◖";
  $("compressorSwitch").setAttribute("aria-checked", String(config.compressor));
  $("monoSwitch").setAttribute("aria-checked", String(config.mono));
  $("widthValue").textContent = `${config.stereoWidth}%`;
  $("powerButton").classList.toggle("active", audioEnabled);
  $("powerLabel").textContent = audioEnabled ? "Booster enabled" : "Enable booster";
  $("statusPill").classList.toggle("on", audioEnabled);
  $("statusText").textContent = audioEnabled ? "ON" : "OFF";
  document.querySelectorAll(".preset-chip").forEach(button => button.classList.toggle("selected", button.dataset.preset === config.preset));
  $("volumeRing").style.background = `conic-gradient(var(--accent) ${Math.max(8, (config.volume / 600) * 360)}deg, #344538 ${Math.max(8, (config.volume / 600) * 360)}deg 360deg)`;
}

function toast(text) {
  const element = $("toast");
  element.textContent = text;
  element.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 1700);
}

function persist() {
  settingsDirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    settingsDirty = false;
    message({ type: "SAVE_SITE_CONFIG", host, config: { ...config } }).catch(() => {});
  }, 120);
  message({ type: "UPDATE_AUDIO", tabId, config: { ...config } }).catch(() => {});
}

window.addEventListener("pagehide", () => {
  clearTimeout(saveTimer);
  if (!settingsDirty) return;
  settingsDirty = false;
  message({ type: "SAVE_SITE_CONFIG", host, config: { ...config } }).catch(() => {});
});

async function setEnabled(enabled) {
  config.enabled = enabled;
  if (enabled) {
    try {
      const result = await message({ type: "START_CAPTURE", tabId, config: { ...config } });
      if (!result?.ok) throw new Error(result?.error || "Could not capture this tab");
    } catch (error) {
      config.enabled = false;
      toast(error.message || "Could not capture this tab");
      draw();
      return;
    }
    audioEnabled = true;
    toast("Booster enabled for this tab");
  } else {
    await message({ type: "STOP_CAPTURE", tabId });
    audioEnabled = false;
    toast("Booster turned off");
  }
  persist();
  draw();
}

function applyPreset(name) {
  config = { ...config, ...(profiles[name] || {}), eq: [...(profiles[name]?.eq || config.eq)], preset: name };
  persist();
  draw();
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;
  if (!tabId) {
    host = "unavailable-tab";
    $("siteName").textContent = "No active tab found";
    $("powerButton").disabled = true;
    $("powerButton").style.opacity = ".5";
  } else if (tab?.url) {
    try {
      host = new URL(tab.url).hostname || `tab-${tabId}`;
      $("siteName").textContent = new URL(tab.url).hostname || "Current tab";
    } catch {
      host = `tab-${tabId}`;
      $("siteName").textContent = "Current tab";
    }
  } else {
    host = `tab-${tabId}`;
    $("siteName").textContent = "Current tab";
  }
  const saved = await chrome.storage.local.get(["siteSettings", "theme", "customPreset"]);
  config = { ...defaults, ...(saved.siteSettings?.[host] || {}) };
  config.eq = Array.isArray(config.eq) ? config.eq.slice(0, 5) : [...defaults.eq];
  while (config.eq.length < 5) config.eq.push(0);
  customPreset = saved.customPreset || null;
  if (saved.theme === "light") document.body.classList.add("light");
  if (customPreset) {
    $("customRow").hidden = false;
    $("customPreset").textContent = customPreset.name || "My preset";
  }
  const state = await message({ type: "GET_AUDIO_STATE", tabId });
  const shouldResume = Boolean(config.enabled);
  audioEnabled = Boolean(state?.active);
  config.enabled = audioEnabled || shouldResume;
  draw();
  updateMeter(state?.level || 0);
  if (shouldResume && !audioEnabled) await setEnabled(true);
  $("app").removeAttribute("inert");
  $("app").setAttribute("aria-busy", "false");
  document.body.classList.remove("loading");
  setInterval(async () => {
    if (!tabId) return;
    const current = await message({ type: "GET_AUDIO_STATE", tabId }).catch(() => null);
    if (!current) return;
    if (audioEnabled !== Boolean(current.active)) {
      audioEnabled = Boolean(current.active);
      draw();
    }
    updateMeter(current.level || 0);
  }, 350);
}

function updateMeter(level) {
  const amount = Math.round(Math.max(0, Math.min(1, level)) * 100);
  $("meterTrack").firstElementChild.style.width = `${amount}%`;
  $("meterPercent").textContent = `${amount}%`;
}

volume.addEventListener("input", () => {
  config.volume = Number(volume.value);
  config.preset = "Custom";
  draw();
  persist();
});
bass.addEventListener("input", () => { config.bass = Number(bass.value); config.preset = "Custom"; draw(); persist(); });
treble.addEventListener("input", () => { config.treble = Number(treble.value); config.preset = "Custom"; draw(); persist(); });
stereoWidth.addEventListener("input", () => { config.stereoWidth = Number(stereoWidth.value); config.preset = "Custom"; draw(); persist(); });
eqInputs.forEach(input => input.addEventListener("input", () => {
  config.eq[Number(input.dataset.band)] = Number(input.value);
  config.preset = "Custom";
  draw();
  persist();
}));

$("powerButton").addEventListener("click", () => setEnabled(!audioEnabled));
$("muteButton").addEventListener("click", async () => {
  config.muted = !config.muted;
  if (config.muted && !audioEnabled) {
    draw();
    await setEnabled(true);
    if (!audioEnabled) {
      config.muted = false;
      draw();
    }
    return;
  }
  draw();
  persist();
});
$("resetVolume").addEventListener("click", () => { config.volume = 100; config.muted = false; config.preset = "Custom"; draw(); persist(); });
$("resetEq").addEventListener("click", () => { config.eq = [0, 0, 0, 0, 0]; config.bass = 0; config.treble = 0; config.preset = "Custom"; draw(); persist(); });
$("compressorSwitch").addEventListener("click", () => { config.compressor = !config.compressor; config.preset = "Custom"; draw(); persist(); });
$("monoSwitch").addEventListener("click", () => { config.mono = !config.mono; config.preset = "Custom"; draw(); persist(); });
document.querySelectorAll(".preset-chip").forEach(button => button.addEventListener("click", () => applyPreset(button.dataset.preset)));
$("customPreset").addEventListener("click", () => {
  if (!customPreset) return;
  config = { ...config, ...customPreset.values, eq: [...customPreset.values.eq], preset: "Custom" };
  draw(); persist(); toast("Custom preset loaded");
});
$("savePreset").addEventListener("click", async () => {
  const name = prompt("Name your custom preset", "My preset");
  if (!name?.trim()) return;
  customPreset = { name: name.trim().slice(0, 18), values: { volume: config.volume, bass: config.bass, treble: config.treble, stereoWidth: config.stereoWidth, mono: config.mono, eq: [...config.eq], compressor: config.compressor } };
  await chrome.storage.local.set({ customPreset });
  $("customRow").hidden = false;
  $("customPreset").textContent = customPreset.name;
  toast("Custom preset saved");
});
$("themeButton").addEventListener("click", async () => {
  const light = !document.body.classList.contains("light");
  document.body.classList.toggle("light", light);
  await chrome.storage.local.set({ theme: light ? "light" : "dark" });
});
$("resetAll").addEventListener("click", async () => {
  if (!confirm("Reset all Sound Booster settings and stop active tab audio?")) return;
  clearTimeout(saveTimer);
  settingsDirty = false;
  await message({ type: "RESET_ALL" });
  config = { ...defaults, eq: [...defaults.eq] };
  customPreset = null;
  audioEnabled = false;
  document.body.classList.remove("light");
  $("customRow").hidden = true;
  draw();
  toast("All settings reset");
});

init().catch(error => {
  $("app").removeAttribute("inert");
  $("app").setAttribute("aria-busy", "false");
  document.body.classList.remove("loading");
  toast(error.message || "Could not load tab settings");
});

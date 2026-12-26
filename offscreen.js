const engines = new Map();

function applyConfig(engine, config = {}) {
  const cfg = { volume: 100, muted: false, bass: 0, treble: 0, stereoWidth: 0, mono: false, eq: [0, 0, 0, 0, 0], compressor: false, ...config };
  engine.bass.gain.setTargetAtTime(cfg.bass, engine.context.currentTime, 0.025);
  engine.treble.gain.setTargetAtTime(cfg.treble, engine.context.currentTime, 0.025);
  cfg.eq.forEach((value, index) => engine.bands[index].gain.setTargetAtTime(value, engine.context.currentTime, 0.025));
  engine.gain.gain.setTargetAtTime(cfg.muted ? 0 : cfg.volume / 100, engine.context.currentTime, 0.025);
  engine.limiter.threshold.setTargetAtTime(cfg.compressor ? -16 : -2, engine.context.currentTime, 0.04);
  engine.limiter.knee.setTargetAtTime(cfg.compressor ? 12 : 0, engine.context.currentTime, 0.04);
  engine.limiter.ratio.setTargetAtTime(cfg.compressor ? 4 : 20, engine.context.currentTime, 0.04);
  engine.limiter.attack.setTargetAtTime(cfg.compressor ? 0.012 : 0.003, engine.context.currentTime, 0.04);
  const width = Math.max(0, Math.min(1, cfg.stereoWidth / 100));
  const direct = cfg.mono ? 0.5 : 1 + width * 0.5;
  const cross = cfg.mono ? 0.5 : -width * 0.5;
  engine.leftDirect.gain.setTargetAtTime(direct, engine.context.currentTime, 0.04);
  engine.rightDirect.gain.setTargetAtTime(direct, engine.context.currentTime, 0.04);
  engine.leftCross.gain.setTargetAtTime(cross, engine.context.currentTime, 0.04);
  engine.rightCross.gain.setTargetAtTime(cross, engine.context.currentTime, 0.04);
  engine.config = cfg;
}

async function startEngine(tabId, streamId, config) {
  await stopEngine(tabId);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const bass = context.createBiquadFilter();
  bass.type = "lowshelf";
  bass.frequency.value = 110;
  const frequencies = [60, 250, 1000, 4000, 12000];
  const bands = frequencies.map((frequency, index) => {
    const filter = context.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = index === 0 || index === 4 ? 0.8 : 1.1;
    return filter;
  });
  const treble = context.createBiquadFilter();
  treble.type = "highshelf";
  treble.frequency.value = 8500;
  const gain = context.createGain();
  const limiter = context.createDynamicsCompressor();
  const splitter = context.createChannelSplitter(2);
  const merger = context.createChannelMerger(2);
  const leftDirect = context.createGain();
  const rightDirect = context.createGain();
  const leftCross = context.createGain();
  const rightCross = context.createGain();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  source.connect(bass);
  let previous = bass;
  for (const band of bands) { previous.connect(band); previous = band; }
  previous.connect(treble);
  treble.connect(gain);
  gain.connect(splitter);
  splitter.connect(leftDirect, 0);
  splitter.connect(leftCross, 0);
  splitter.connect(rightCross, 1);
  splitter.connect(rightDirect, 1);
  leftDirect.connect(merger, 0, 0);
  rightCross.connect(merger, 0, 0);
  leftCross.connect(merger, 0, 1);
  rightDirect.connect(merger, 0, 1);
  merger.connect(limiter);
  limiter.connect(analyser);
  analyser.connect(context.destination);
  const engine = { tabId, stream, context, bass, bands, treble, gain, limiter, splitter, merger, leftDirect, rightDirect, leftCross, rightCross, analyser, config };
  engines.set(String(tabId), engine);
  applyConfig(engine, config);
  await context.resume();
  stream.getAudioTracks().forEach(track => track.addEventListener("ended", () => {
    if (engines.get(String(tabId)) === engine) {
      stopEngine(tabId).catch(() => {});
      chrome.runtime.sendMessage({ type: "CAPTURE_ENDED", tabId }).catch(() => {});
    }
  }));
}

async function stopEngine(tabId) {
  const key = String(tabId);
  const engine = engines.get(key);
  if (!engine) return;
  engines.delete(key);
  engine.stream.getTracks().forEach(track => track.stop());
  await engine.context.close().catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "AUDIO_START") {
    startEngine(message.tabId, message.streamId, message.config)
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === "AUDIO_CONFIG") {
    const engine = engines.get(String(message.tabId));
    if (engine) applyConfig(engine, message.config);
  }
  if (message?.type === "AUDIO_STOP") stopEngine(message.tabId).catch(() => {});
  return false;
});

setInterval(() => {
  for (const engine of engines.values()) {
    const values = new Uint8Array(engine.analyser.frequencyBinCount);
    engine.analyser.getByteTimeDomainData(values);
    let sum = 0;
    for (const value of values) { const sample = (value - 128) / 128; sum += sample * sample; }
    const level = Math.min(1, Math.sqrt(sum / values.length) * 2.8);
    chrome.runtime.sendMessage({ type: "LEVEL_UPDATE", tabId: engine.tabId, level }).catch(() => {});
  }
}, 250);

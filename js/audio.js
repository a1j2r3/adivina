(function (root) {
  let ctx = null;
  let enabled = true;

  function context() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") ctx.resume().catch(function () {});
    return ctx;
  }

  function tone(freq, duration, type, gainValue, when) {
    const audio = context();
    if (!audio || !enabled) return;
    const t0 = audio.currentTime + (when || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(gainValue || 0.18, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function setEnabled(value) {
    enabled = !!value;
  }

  function unlock() {
    context();
  }

  function correct() {
    tone(880, 0.12, "triangle", 0.2, 0);
    tone(1320, 0.16, "sine", 0.16, 0.08);
  }

  function pass() {
    tone(420, 0.14, "square", 0.08, 0);
    tone(280, 0.18, "square", 0.07, 0.1);
  }

  function tick() {
    tone(980, 0.05, "square", 0.07, 0);
  }

  function countdown() {
    tone(660, 0.12, "triangle", 0.16, 0);
  }

  function go() {
    tone(520, 0.1, "triangle", 0.16, 0);
    tone(780, 0.18, "triangle", 0.18, 0.1);
  }

  function buzzer() {
    const audio = context();
    if (!audio || !enabled) return;
    const t0 = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(180, t0);
    osc.frequency.exponentialRampToValueAtTime(90, t0 + 0.55);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.2, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + 0.62);
  }

  root.AdivinaAudio = {
    setEnabled,
    unlock,
    correct,
    pass,
    tick,
    countdown,
    go,
    buzzer,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AdivinaStorage = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const KEYS = {
    settings: "adivina.settings.v1",
    recent: "adivina.recent.v1",
    custom: "adivina.custom.v1",
  };

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getSettings() {
    const saved = read(KEYS.settings, {});
    const duration = [30, 60, 90, 120].includes(saved.duration) ? saved.duration : 60;
    return {
      duration,
      sound: saved.sound !== false,
    };
  }

  function saveSettings(settings) {
    write(KEYS.settings, {
      duration: settings.duration,
      sound: settings.sound !== false,
    });
  }

  function getRecent(deckId) {
    const all = read(KEYS.recent, {});
    return Array.isArray(all[deckId]) ? all[deckId] : [];
  }

  function rememberWords(deckId, words) {
    const all = read(KEYS.recent, {});
    const prev = Array.isArray(all[deckId]) ? all[deckId] : [];
    const next = [];
    const seen = new Set();
    for (const word of [...words, ...prev]) {
      const key = String(word).toLocaleLowerCase("es");
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(word);
      if (next.length >= 36) break;
    }
    all[deckId] = next;
    write(KEYS.recent, all);
  }

  function getCustomDecks() {
    const list = read(KEYS.custom, []);
    return Array.isArray(list) ? list : [];
  }

  function saveCustomDecks(list) {
    write(KEYS.custom, list);
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /** Shuffle a round, preferring words not used in recent rounds. */
  function buildRound(words, recent) {
    const recentSet = new Set((recent || []).map((w) => String(w).toLocaleLowerCase("es")));
    const fresh = [];
    const stale = [];
    for (const word of words) {
      if (recentSet.has(String(word).toLocaleLowerCase("es"))) stale.push(word);
      else fresh.push(word);
    }
    return shuffle(fresh).concat(shuffle(stale));
  }

  return {
    getSettings,
    saveSettings,
    getRecent,
    rememberWords,
    getCustomDecks,
    saveCustomDecks,
    shuffle,
    buildRound,
  };
});

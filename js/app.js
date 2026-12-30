(function () {
  const decksApi = window.AdivinaDecks;
  const store = window.AdivinaStorage;
  const tiltApi = window.AdivinaTilt;
  const audio = window.AdivinaAudio;

  const app = document.getElementById("app");
  const rotate = document.getElementById("rotate");

  const state = {
    screen: "home",
    settings: store.getSettings(),
    deck: null,
    customDecks: store.getCustomDecks(),
    queue: [],
    index: 0,
    history: [],
    score: 0,
    endsAt: 0,
    timerId: 0,
    lastTickSecond: null,
    sensors: "unknown",
    tapMode: false,
    tracker: tiltApi.createTiltTracker(),
    latest: null,
    lastMotionAt: 0,
    listening: false,
    heldSince: 0,
    wakeLock: null,
    flashUntil: 0,
    accepting: false,
    editingId: null,
  };

  function isIOS() {
    return typeof DeviceOrientationEvent !== "undefined"
      && typeof DeviceOrientationEvent.requestPermission === "function";
  }

  function orientationAngle() {
    if (screen.orientation && Number.isFinite(screen.orientation.angle)) {
      return screen.orientation.angle;
    }
    if (typeof window.orientation === "number") return window.orientation;
    return window.innerWidth > window.innerHeight ? 90 : 0;
  }

  function isLandscapeNow() {
    return tiltApi.isLandscapeAngle(orientationAngle()) || window.innerWidth > window.innerHeight;
  }

  function isPortrait() {
    return window.innerHeight >= window.innerWidth;
  }

  function playingScreens() {
    return state.screen === "ready" || state.screen === "countdown" || state.screen === "play";
  }

  function updateRotate() {
    const show = playingScreens() && isPortrait();
    rotate.classList.toggle("hidden", !show);
  }

  async function keepAwake() {
    if (!navigator.wakeLock || state.wakeLock) return;
    try {
      state.wakeLock = await navigator.wakeLock.request("screen");
      state.wakeLock.addEventListener("release", function () {
        state.wakeLock = null;
      });
    } catch (err) {
      state.wakeLock = null;
    }
  }

  function releaseAwake() {
    if (state.wakeLock) {
      state.wakeLock.release().catch(function () {});
      state.wakeLock = null;
    }
  }

  function tryLockLandscape() {
    const orientation = screen.orientation;
    if (orientation && typeof orientation.lock === "function") {
      orientation.lock("landscape").catch(function () {});
    }
  }

  function unlockOrientation() {
    const orientation = screen.orientation;
    if (orientation && typeof orientation.unlock === "function") {
      try { orientation.unlock(); } catch (err) {}
    }
  }

  function allDecks() {
    const custom = state.customDecks.map(function (deck) {
      return {
        id: deck.id,
        name: deck.name,
        emoji: "✏️",
        color: "#ffe08a",
        ink: "#3a2c00",
        description: "Tu mazo personalizado. " + deck.words.length + " palabras.",
        words: deck.words,
        custom: true,
      };
    });
    return decksApi.decks.concat(custom);
  }

  function findDeck(id) {
    return allDecks().find(function (deck) { return deck.id === id; }) || null;
  }

  function el(html) {
    app.innerHTML = html;
  }

  function render() {
    audio.setEnabled(state.settings.sound);
    updateRotate();
    if (state.screen === "home") renderHome();
    else if (state.screen === "deck") renderDeck();
    else if (state.screen === "permission") renderPermission();
    else if (state.screen === "ready") renderReady();
    else if (state.screen === "countdown") renderCountdown(state.countValue);
    else if (state.screen === "play") renderPlay();
    else if (state.screen === "flash") renderFlash();
    else if (state.screen === "results") renderResults();
    else if (state.screen === "editor") renderEditor();
  }

  function renderHome() {
    const chips = [30, 60, 90, 120].map(function (sec) {
      const active = state.settings.duration === sec ? " active" : "";
      return '<button class="chip' + active + '" data-duration="' + sec + '">' + sec + "s</button>";
    }).join("");

    const cards = allDecks().map(function (deck) {
      return (
        '<button class="deck" data-deck="' + deck.id + '" style="background:' + deck.color + ";color:" + deck.ink + '">' +
          '<span class="emoji">' + deck.emoji + "</span>" +
          "<strong>" + escapeHtml(deck.name) + "</strong>" +
          "<span>" + deck.words.length + " palabras</span>" +
        "</button>"
      );
    }).join("");

    el(
      '<header class="topbar">' +
        '<div class="brand"><h1>¡Adivina!</h1><p>El teléfono en la frente. Tu equipo da las pistas.</p></div>' +
        '<div class="durations" aria-label="Duración de la ronda">' + chips +
          '<button class="chip" data-sound>' + (state.settings.sound ? "Sonido" : "Silencio") + "</button>" +
        "</div>" +
      "</header>" +
      '<div class="grid">' + cards +
        '<button class="deck" data-editor style="background:#fff7ea;color:#1c1230">' +
          '<span class="emoji">📝</span><strong>Mi mazo</strong><span>Crea tus palabras</span>' +
        "</button>" +
      "</div>"
    );
  }

  function renderDeck() {
    const deck = state.deck;
    el(
      '<section class="panel">' +
        '<button class="ghost" data-home>Volver</button>' +
        '<div class="emoji" style="font-size:3rem;margin-top:12px">' + deck.emoji + "</div>" +
        "<h2>" + escapeHtml(deck.name) + "</h2>" +
        "<p>" + escapeHtml(deck.description) + "</p>" +
        '<p class="note">' + deck.words.length + " palabras · ronda de " + state.settings.duration + " segundos</p>" +
        '<div class="row">' +
          '<button class="primary" data-play>Jugar</button>' +
          (deck.custom ? '<button class="ghost" data-edit>Editar</button>' : "") +
        "</div>" +
      "</section>"
    );
  }

  function renderPermission() {
    el(
      '<section class="panel play-shell">' +
        '<p class="kicker">Sensores</p>' +
        "<h2>Activa el movimiento</h2>" +
        "<p>En el iPhone hay que permitir el sensor para inclinar el teléfono: abajo es correcto y arriba es paso.</p>" +
        '<div class="row">' +
          '<button class="primary" data-permit>Activar sensores</button>' +
          '<button class="ghost" data-tapmode>Jugar tocando</button>' +
        "</div>" +
      "</section>"
    );
  }

  function renderReady() {
    el(
      '<section class="stage play-shell">' +
        '<p class="kicker">' + escapeHtml(state.deck.name) + "</p>" +
        '<p class="huge">📱</p>' +
        "<h2>Pon el teléfono en la frente</h2>" +
        '<p class="hint">Pantalla hacia afuera, en horizontal. La ronda empieza sola.</p>' +
        '<p class="hint">Abajo = correcto · Arriba = paso</p>' +
        '<button class="primary" data-force-start>Empezar</button>' +
        (state.tapMode ? "" : '<button class="ghost" data-tapmode>Mejor tocar la pantalla</button>') +
      "</section>"
    );
  }

  function renderCountdown(value) {
    el(
      '<section class="stage play-shell">' +
        '<p class="kicker">Prepárate</p>' +
        '<p class="huge">' + value + "</p>" +
      "</section>"
    );
  }

  function currentWord() {
    return state.queue[state.index] || "";
  }

  function remainingSeconds() {
    return Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
  }

  function renderPlay() {
    const word = currentWord();
    const seconds = remainingSeconds();
    el(
      '<section class="stage play-shell">' +
        '<div class="timer">' + seconds + "</div>" +
        '<p class="word">' + escapeHtml(word) + "</p>" +
        '<p class="hint">Abajo o derecha: correcto · Arriba o izquierda: paso</p>' +
        '<div class="tap-layer">' +
          '<button data-pass aria-label="Paso"></button>' +
          '<button data-correct aria-label="Correcto"></button>' +
        "</div>" +
      "</section>"
    );
    fitWord();
  }

  function renderFlash() {
    const kind = state.flashKind;
    el(
      '<section class="stage flash ' + kind + '">' +
        (kind === "correct" ? "CORRECTO" : "PASO") +
      "</section>"
    );
  }

  function renderResults() {
    const items = state.history.map(function (item) {
      const cls = item.result === "pass" ? ' class="passed"' : "";
      return "<li" + cls + ">" + escapeHtml(item.word) + "</li>";
    }).join("");
    el(
      '<section class="panel">' +
        '<p class="kicker">Fin de la ronda</p>' +
        '<p class="score">' + state.score + "</p>" +
        "<p>" + state.score + (state.score === 1 ? " acierto" : " aciertos") + " · " + escapeHtml(state.deck.name) + "</p>" +
        '<ul class="results">' + (items || "<li>No apareció ninguna palabra</li>") + "</ul>" +
        '<div class="row">' +
          '<button class="primary" data-again>Jugar otra vez</button>' +
          '<button class="ghost" data-home>Volver a mazos</button>' +
        "</div>" +
      "</section>"
    );
  }

  function renderEditor() {
    const existing = state.customDecks.find(function (deck) { return deck.id === state.editingId; });
    const name = existing ? existing.name : "";
    const words = existing ? existing.words.join("\n") : "";
    const list = state.customDecks.map(function (deck) {
      return '<button class="ghost" data-edit-id="' + deck.id + '">' + escapeHtml(deck.name) + "</button>";
    }).join("");
    el(
      '<section class="panel">' +
        '<button class="ghost" data-home>Volver</button>' +
        "<h2>Mi mazo</h2>" +
        "<p>Escribe un nombre y una palabra o frase por línea. Se guarda en este teléfono.</p>" +
        '<div class="row">' + list + '<button class="ghost" data-new-deck>Nuevo</button></div>' +
        '<label for="deck-name">Nombre</label>' +
        '<input id="deck-name" maxlength="40" value="' + escapeAttr(name) + '" />' +
        '<label for="deck-words">Palabras</label>' +
        '<textarea id="deck-words" placeholder="Una por línea">' + escapeHtml(words) + "</textarea>" +
        '<div class="row">' +
          '<button class="primary" data-save-deck>Guardar</button>' +
          (existing ? '<button class="danger" data-delete-deck>Borrar</button>' : "") +
        "</div>" +
        '<p class="note" id="editor-note"></p>' +
      "</section>"
    );
  }

  function fitWord() {
    const node = app.querySelector(".word");
    if (!node) return;
    let size = parseFloat(getComputedStyle(node).fontSize);
    let guard = 0;
    while (guard < 18 && (node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > window.innerHeight * 0.62)) {
      size -= 4;
      node.style.fontSize = size + "px";
      guard += 1;
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/'/g, "&#39;");
  }

  function go(screen) {
    state.screen = screen;
    render();
  }

  function startRound() {
    const deck = state.deck;
    state.queue = store.buildRound(deck.words, store.getRecent(deck.id));
    state.index = 0;
    state.history = [];
    state.score = 0;
    state.tracker.reset();
    state.accepting = false;
    state.lastTickSecond = null;
    state.endsAt = Date.now() + state.settings.duration * 1000;
    state.screen = "play";
    state.accepting = true;
    render();
    clearInterval(state.timerId);
    state.timerId = setInterval(onTick, 200);
    keepAwake();
  }

  function onTick() {
    if (state.screen !== "play" && state.screen !== "flash") return;
    const left = remainingSeconds();
    const timer = app.querySelector(".timer");
    if (timer) timer.textContent = String(left);
    if (left <= 10 && left > 0 && state.lastTickSecond !== left) {
      state.lastTickSecond = left;
      audio.tick();
    }
    if (Date.now() >= state.endsAt) endRound();
  }

  function endRound() {
    clearInterval(state.timerId);
    state.accepting = false;
    audio.buzzer();
    store.rememberWords(state.deck.id, state.history.map(function (item) { return item.word; }));
    releaseAwake();
    unlockOrientation();
    go("results");
  }

  function advance(result) {
    if (!state.accepting || state.screen !== "play") return;
    if (Date.now() < state.flashUntil) return;
    const word = currentWord();
    if (!word) return;
    state.accepting = false;
    state.history.push({ word: word, result: result });
    if (result === "correct") {
      state.score += 1;
      audio.correct();
      if (navigator.vibrate) navigator.vibrate(40);
    } else {
      audio.pass();
      if (navigator.vibrate) navigator.vibrate([20, 30, 20]);
    }
    state.flashKind = result;
    state.flashUntil = Date.now() + 650;
    state.screen = "flash";
    render();
    setTimeout(function () {
      if (Date.now() >= state.endsAt) {
        endRound();
        return;
      }
      state.index += 1;
      if (state.index >= state.queue.length) {
        const shown = {};
        state.history.forEach(function (item) {
          shown[String(item.word).toLocaleLowerCase("es")] = true;
        });
        const unused = state.deck.words.filter(function (word) {
          return !shown[String(word).toLocaleLowerCase("es")];
        });
        state.queue = store.shuffle(unused.length ? unused : state.deck.words);
        state.index = 0;
      }
      state.screen = "play";
      state.accepting = true;
      render();
    }, 650);
  }

  function beginCountdown() {
    if (state.screen !== "ready") return;
    state.screen = "countdown";
    state.countValue = 3;
    render();
    audio.countdown();
    let n = 3;
    const id = setInterval(function () {
      if (state.screen !== "countdown") {
        clearInterval(id);
        return;
      }
      n -= 1;
      if (n <= 0) {
        clearInterval(id);
        audio.go();
        startRound();
        return;
      }
      state.countValue = n;
      audio.countdown();
      renderCountdown(n);
    }, 800);
  }

  function maybeStartFromHold() {
    if (state.screen !== "ready" || state.tapMode) return;
    if (!state.latest) return;
    const held = tiltApi.isHeldUp(state.latest);
    if (!held) {
      state.heldSince = 0;
      return;
    }
    if (!state.heldSince) state.heldSince = Date.now();
    if (Date.now() - state.heldSince > 450) beginCountdown();
  }

  function onSensorSample(sample) {
    sample.landscape = isLandscapeNow();
    state.latest = sample;
    if (state.screen === "ready") maybeStartFromHold();
    if (state.screen !== "play" || !state.accepting || state.tapMode) return;
    const result = state.tracker.update(sample, Date.now());
    if (result.action === "correct") advance("correct");
    else if (result.action === "pass") advance("pass");
  }

  function handleOrientation(event) {
    if (event.beta == null || event.gamma == null) return;
    if (Date.now() - state.lastMotionAt < 250) return;
    onSensorSample({
      beta: event.beta,
      gamma: event.gamma,
      orientationAngle: orientationAngle(),
    });
  }

  function handleMotion(event) {
    const acc = event.accelerationIncludingGravity;
    if (!acc || acc.z == null) return;
    state.lastMotionAt = Date.now();
    onSensorSample({
      gx: acc.x,
      gy: acc.y,
      gz: acc.z,
      invertGravity: isIOS(),
      orientationAngle: orientationAngle(),
    });
  }

  function listenSensors() {
    if (state.listening) return;
    state.listening = true;
    window.addEventListener("deviceorientation", handleOrientation);
    window.addEventListener("devicemotion", handleMotion);
  }

  async function requestSensors() {
    audio.unlock();
    try {
      if (isIOS()) {
        const orient = await DeviceOrientationEvent.requestPermission();
        let motion = "granted";
        if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
          motion = await DeviceMotionEvent.requestPermission();
        }
        if (orient !== "granted" && motion !== "granted") {
          state.sensors = "denied";
          state.tapMode = true;
          go("ready");
          return;
        }
      }
      state.sensors = "granted";
      state.tapMode = false;
      listenSensors();
      go("ready");
    } catch (err) {
      state.sensors = "denied";
      state.tapMode = true;
      go("ready");
    }
  }

  function preparePlay() {
    audio.unlock();
    tryLockLandscape();
    keepAwake();
    state.heldSince = 0;
    state.tracker.reset();
    if (isIOS() && state.sensors !== "granted") {
      go("permission");
      return;
    }
    if (!isIOS() && state.sensors !== "granted") {
      state.sensors = "granted";
      listenSensors();
    }
    go("ready");
  }

  function saveDeckFromEditor() {
    const name = (document.getElementById("deck-name").value || "").trim();
    const words = (document.getElementById("deck-words").value || "")
      .split(/\n+/)
      .map(function (line) { return line.trim(); })
      .filter(Boolean);
    const note = document.getElementById("editor-note");
    if (!name || words.length < 4) {
      note.textContent = "Pon un nombre y al menos 4 palabras.";
      return;
    }
    const unique = [];
    const seen = new Set();
    words.forEach(function (word) {
      const key = word.toLocaleLowerCase("es");
      if (seen.has(key)) return;
      seen.add(key);
      unique.push(word);
    });
    const id = state.editingId || ("custom-" + Date.now());
    const next = state.customDecks.filter(function (deck) { return deck.id !== id; });
    next.push({ id: id, name: name, words: unique });
    state.customDecks = next;
    store.saveCustomDecks(next);
    state.editingId = id;
    state.deck = findDeck(id);
    go("deck");
  }

  app.addEventListener("click", function (event) {
    const target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.duration) {
      state.settings.duration = Number(target.dataset.duration);
      store.saveSettings(state.settings);
      render();
      return;
    }
    if (target.hasAttribute("data-sound")) {
      state.settings.sound = !state.settings.sound;
      store.saveSettings(state.settings);
      render();
      return;
    }
    if (target.dataset.deck) {
      state.deck = findDeck(target.dataset.deck);
      go("deck");
      return;
    }
    if (target.hasAttribute("data-home")) {
      clearInterval(state.timerId);
      releaseAwake();
      unlockOrientation();
      go("home");
      return;
    }
    if (target.hasAttribute("data-play") || target.hasAttribute("data-again")) {
      preparePlay();
      return;
    }
    if (target.hasAttribute("data-permit")) {
      requestSensors();
      return;
    }
    if (target.hasAttribute("data-tapmode")) {
      state.tapMode = true;
      go("ready");
      return;
    }
    if (target.hasAttribute("data-force-start")) {
      beginCountdown();
      return;
    }
    if (target.hasAttribute("data-correct")) {
      advance("correct");
      return;
    }
    if (target.hasAttribute("data-pass")) {
      advance("pass");
      return;
    }
    if (target.hasAttribute("data-editor") || target.hasAttribute("data-new-deck")) {
      state.editingId = null;
      go("editor");
      return;
    }
    if (target.dataset.editId) {
      state.editingId = target.dataset.editId;
      render();
      return;
    }
    if (target.hasAttribute("data-edit")) {
      state.editingId = state.deck.id;
      go("editor");
      return;
    }
    if (target.hasAttribute("data-save-deck")) {
      saveDeckFromEditor();
      return;
    }
    if (target.hasAttribute("data-delete-deck")) {
      state.customDecks = state.customDecks.filter(function (deck) { return deck.id !== state.editingId; });
      store.saveCustomDecks(state.customDecks);
      state.editingId = null;
      go("home");
    }
  });

  window.addEventListener("resize", function () {
    updateRotate();
    fitWord();
  });
  window.addEventListener("orientationchange", updateRotate);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && playingScreens()) keepAwake();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }

  render();
})();

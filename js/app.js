/* Controlador principal de Tuba Studio */
(function () {
  "use strict";

  const {
    GUITAR_STRINGS_TUBA,
    GUITAR_STRINGS_STD,
    FRET_MARKERS,
    getNoteParts,
    formatDuration,
    formatBytes,
  } = window.TubaNotes;

  const engine = new window.TubaAudioEngine();

  /* ==================== ESTADO DE LA APP ==================== */
  const state = {
    mode: "keyboard",        // "keyboard" | "strings"
    notation: "solfeo",      // "solfeo" | "en"
    baseOctave: 2,           // 1..4 (octava inicial del teclado; tuba ideal en 1–3)
    kbOctaves: 2,            // 1 | 2
    guitarTuning: "tuba",    // "tuba" (E1) | "std" (E2)
    fretCount: 12,           // 7 | 12
    showFretNotes: false,
    sustain: false,
    activePreset: "banda",
    tracks: [],
    trackUrls: new Map(),
    toastTimer: null,

    // Metrónomo
    metroPlaying: false,
    metroBpm: 110,
    metroBeat: 0,
    metroTimer: null,
    tapTimes: [],
  };

  // Mapeo de punteros activos para multitouch real en iPhone
  const kbPointers = new Map();     // pointerId -> { midi, el }
  const fretPointers = new Map();   // pointerId -> { voiceId, midi, el, wireEl }
  const strumPointers = new Map();  // pointerId -> lastStringIdx
  const keyBoardMidiHeld = new Map(); // keyboardEvent.code -> midi

  /* ==================== REFERENCIAS DOM ==================== */
  const el = {
    noteReadout: document.getElementById("noteReadout"),
    modeKeyboardBtn: document.getElementById("modeKeyboardBtn"),
    modeStringsBtn: document.getElementById("modeStringsBtn"),
    keyboardView: document.getElementById("keyboardView"),
    fretboardView: document.getElementById("fretboardView"),
    keyboardOptions: document.getElementById("keyboardOptions"),
    stringsOptions: document.getElementById("stringsOptions"),
    octaveGroup: document.getElementById("octaveGroup"),
    octaveDivider: document.getElementById("octaveDivider"),

    pianoKeys: document.getElementById("pianoKeys"),
    fretboard: document.getElementById("fretboard"),
    strumRail: document.getElementById("strumRail"),

    presetBtns: document.querySelectorAll("[data-preset]"),
    octaveDownBtn: document.getElementById("octaveDownBtn"),
    octaveUpBtn: document.getElementById("octaveUpBtn"),
    octaveLabel: document.getElementById("octaveLabel"),
    notationBtn: document.getElementById("notationBtn"),
    sustainBtn: document.getElementById("sustainBtn"),
    kbSpanBtn: document.getElementById("kbSpanBtn"),
    tuningBtn: document.getElementById("tuningBtn"),
    fretSpanBtn: document.getElementById("fretSpanBtn"),
    fretNotesBtn: document.getElementById("fretNotesBtn"),

    soundPanelToggleBtn: document.getElementById("soundPanelToggleBtn"),
    soundPanel: document.getElementById("soundPanel"),
    ctrlBrightness: document.getElementById("ctrlBrightness"),
    ctrlAttack: document.getElementById("ctrlAttack"),
    ctrlReverb: document.getElementById("ctrlReverb"),
    ctrlVibrato: document.getElementById("ctrlVibrato"),
    ctrlVolume: document.getElementById("ctrlVolume"),
    valBrightness: document.getElementById("valBrightness"),
    valAttack: document.getElementById("valAttack"),
    valReverb: document.getElementById("valReverb"),
    valVibrato: document.getElementById("valVibrato"),
    valVolume: document.getElementById("valVolume"),

    metronomeToggleBtn: document.getElementById("metronomeToggleBtn"),
    metronomePanel: document.getElementById("metronomePanel"),
    metroPlayBtn: document.getElementById("metroPlayBtn"),
    metroMinusBtn: document.getElementById("metroMinusBtn"),
    metroPlusBtn: document.getElementById("metroPlusBtn"),
    metroBpmVal: document.getElementById("metroBpmVal"),
    metroBpmSlider: document.getElementById("metroBpmSlider"),
    metroTapBtn: document.getElementById("metroTapBtn"),
    metroDots: document.querySelectorAll("#metroDots span"),

    recordBtn: document.getElementById("recordBtn"),
    recordBtnText: document.getElementById("recordBtnText"),
    recTimer: document.getElementById("recTimer"),
    vuFillL: document.getElementById("vuFillL"),
    vuFillR: document.getElementById("vuFillR"),
    quickSaveBtn: document.getElementById("quickSaveBtn"),
    tracksToggleBtn: document.getElementById("tracksToggleBtn"),
    tracksCount: document.getElementById("tracksCount"),

    tracksBackdrop: document.getElementById("tracksBackdrop"),
    tracksDrawer: document.getElementById("tracksDrawer"),
    closeTracksBtn: document.getElementById("closeTracksBtn"),
    tracksList: document.getElementById("tracksList"),

    installHelpBtn: document.getElementById("installHelpBtn"),
    installBackdrop: document.getElementById("installBackdrop"),
    installDrawer: document.getElementById("installDrawer"),
    closeInstallBtn: document.getElementById("closeInstallBtn"),

    toast: document.getElementById("toast"),
  };

  /* ==================== UTILIDADES UI ==================== */
  function showToast(msg, ms = 2400) {
    el.toast.textContent = msg;
    el.toast.classList.remove("is-hidden");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.classList.add("is-hidden");
    }, ms);
  }

  function updateReadout(midi) {
    if (midi === null || midi === undefined) {
      el.noteReadout.textContent = "Listo · Toca una nota";
      return;
    }
    const info = getNoteParts(midi, state.notation);
    el.noteReadout.textContent = `${info.full} · ${info.freq.toFixed(1)} Hz`;
  }

  function triggerStringVibration(wireEl) {
    if (!wireEl) return;
    wireEl.classList.remove("is-vibrating");
    // Reinicia la animación en el siguiente frame
    void wireEl.offsetWidth;
    wireEl.classList.add("is-vibrating");
  }

  function safeFilename(name) {
    const clean = (name || "tuba-pista")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return (clean || "tuba-pista") + ".wav";
  }

  /* ==================== PREFERENCIAS ==================== */
  function loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem("tuba_studio_prefs") || "{}");
      if (saved.mode === "keyboard" || saved.mode === "strings") state.mode = saved.mode;
      if (saved.notation === "solfeo" || saved.notation === "en") state.notation = saved.notation;
      if (typeof saved.baseOctave === "number") state.baseOctave = Math.max(1, Math.min(4, saved.baseOctave));
      if (saved.kbOctaves === 1 || saved.kbOctaves === 2) state.kbOctaves = saved.kbOctaves;
      if (saved.guitarTuning === "tuba" || saved.guitarTuning === "std") state.guitarTuning = saved.guitarTuning;
      if (saved.fretCount === 7 || saved.fretCount === 12) state.fretCount = saved.fretCount;
      if (typeof saved.showFretNotes === "boolean") state.showFretNotes = saved.showFretNotes;
      if (saved.activePreset && window.TUBA_PRESETS[saved.activePreset]) {
        state.activePreset = saved.activePreset;
      }
      if (typeof saved.metroBpm === "number") {
        state.metroBpm = Math.max(50, Math.min(220, saved.metroBpm));
      }
    } catch (_) {
      // Ignora preferencias corruptas
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        "tuba_studio_prefs",
        JSON.stringify({
          mode: state.mode,
          notation: state.notation,
          baseOctave: state.baseOctave,
          kbOctaves: state.kbOctaves,
          guitarTuning: state.guitarTuning,
          fretCount: state.fretCount,
          showFretNotes: state.showFretNotes,
          activePreset: state.activePreset,
          metroBpm: state.metroBpm,
        })
      );
    } catch (_) {}
  }

  /* ==================== RENDER DEL TECLADO ==================== */
  function renderKeyboard() {
    const startMidi = (state.baseOctave + 1) * 12; // C2 = MIDI 36 cuando baseOctave = 2
    const semitones = state.kbOctaves * 12 + 1;    // Incluye la tónica final (Do superior)
    const endMidi = startMidi + semitones - 1;

    const whites = [];
    const blacks = [];
    for (let m = startMidi; m <= endMidi; m++) {
      const info = getNoteParts(m, state.notation);
      if (info.isBlack) blacks.push(info);
      else whites.push(info);
    }

    el.pianoKeys.innerHTML = "";
    const whiteCount = whites.length;
    const whitePct = 100 / whiteCount;

    // Creamos primero todas las teclas blancas
    const whiteIndexByMidi = new Map();
    whites.forEach((info, idx) => {
      whiteIndexByMidi.set(info.midi, idx);
      const key = document.createElement("button");
      key.type = "button";
      key.className = "key-white" + (info.isRoot ? " is-root" : "");
      key.dataset.midi = String(info.midi);
      key.setAttribute("aria-label", `Nota ${info.full}`);
      key.style.flex = `1 0 ${Math.max(40, Math.floor(100 / whiteCount))}px`;

      const label = document.createElement("span");
      label.className = "key-label";
      label.textContent = info.name;
      key.appendChild(label);

      if (info.isRoot) {
        const oct = document.createElement("span");
        oct.className = "key-octave";
        oct.textContent = String(info.octave);
        key.appendChild(oct);
      }

      el.pianoKeys.appendChild(key);
    });

    // Posicionamos cada tecla negra entre sus dos blancas vecinas
    blacks.forEach((info) => {
      const prevWhiteIdx = whiteIndexByMidi.get(info.midi - 1);
      if (prevWhiteIdx === undefined) return;
      const key = document.createElement("button");
      key.type = "button";
      key.className = "key-black";
      key.dataset.midi = String(info.midi);
      key.setAttribute("aria-label", `Nota ${info.full}`);
      const blackWidthPct = whitePct * 0.64;
      const leftPct = (prevWhiteIdx + 1) * whitePct - blackWidthPct / 2;
      key.style.width = `${blackWidthPct}%`;
      key.style.left = `${leftPct}%`;

      const label = document.createElement("span");
      label.className = "key-label";
      label.textContent = info.name;
      key.appendChild(label);

      el.pianoKeys.appendChild(key);
    });

    el.octaveLabel.textContent = `Oct ${state.baseOctave}`;
    el.kbSpanBtn.textContent = `${state.kbOctaves} Oct`;
  }

  function findKeyElementAtPoint(x, y) {
    const target = document.elementFromPoint(x, y);
    if (!target) return null;
    if (target.matches && target.matches(".key-black, .key-white")) {
      return target;
    }
    return target.closest ? target.closest(".key-black, .key-white") : null;
  }

  function pressKeyPointer(pointerId, keyEl) {
    if (!keyEl) return;
    const midi = Number(keyEl.dataset.midi);
    const prev = kbPointers.get(pointerId);
    if (prev && prev.el === keyEl) return;

    if (prev) {
      engine.noteOff(`kb-${pointerId}-${prev.midi}`);
      prev.el.classList.remove("is-pressed");
    }

    keyEl.classList.add("is-pressed");
    kbPointers.set(pointerId, { midi, el: keyEl });
    updateReadout(midi);
    engine.noteOn(`kb-${pointerId}-${midi}`, midi, 0.92);
  }

  function releaseKeyPointer(pointerId) {
    const prev = kbPointers.get(pointerId);
    if (!prev) return;
    kbPointers.delete(pointerId);
    prev.el.classList.remove("is-pressed");
    engine.noteOff(`kb-${pointerId}-${prev.midi}`);
  }

  /* ==================== RENDER DE CUERDAS / DIAPASÓN ==================== */
  function getCurrentStrings() {
    return state.guitarTuning === "std" ? GUITAR_STRINGS_STD : GUITAR_STRINGS_TUBA;
  }

  function renderFretboard() {
    const strings = getCurrentStrings();
    const maxFret = state.fretCount;

    el.fretboard.classList.toggle("is-compact", maxFret <= 7);
    el.fretboard.classList.toggle("show-notes", state.showFretNotes);
    el.fretboard.innerHTML = "";

    // Fila superior con números de traste
    const numRow = document.createElement("div");
    numRow.className = "fret-numbers";
    for (let f = 0; f <= maxFret; f++) {
      const cell = document.createElement("div");
      cell.className =
        "fret-num-cell" +
        (f === 0 ? " is-nut" : "") +
        (FRET_MARKERS.has(f) ? " is-marker" : "");
      cell.textContent = f === 0 ? "Aire" : String(f);
      numRow.appendChild(cell);
    }
    el.fretboard.appendChild(numRow);

    // Área de cuerdas y trastes
    const area = document.createElement("div");
    area.className = "strings-area";

    // Capa de trastes metálicos e incrustaciones de nácar
    const inlayLayer = document.createElement("div");
    inlayLayer.className = "inlay-layer";
    for (let f = 0; f <= maxFret; f++) {
      const col = document.createElement("div");
      col.className = "inlay-col" + (f === 0 ? " is-nut" : "");
      if (f === 12) {
        col.innerHTML = '<span class="pearl-dot"></span><span class="pearl-dot"></span>';
      } else if (FRET_MARKERS.has(f)) {
        col.innerHTML = '<span class="pearl-dot"></span>';
      }
      inlayLayer.appendChild(col);
    }
    area.appendChild(inlayLayer);

    // 6 cuerdas reales
    strings.forEach((str, sIdx) => {
      const row = document.createElement("div");
      row.className = "string-row";
      row.dataset.stringIdx = String(sIdx);

      const wire = document.createElement("div");
      wire.className = "string-wire";
      wire.style.height = `${str.gauge}px`;
      wire.dataset.wireIdx = String(sIdx);
      row.appendChild(wire);

      for (let f = 0; f <= maxFret; f++) {
        const midi = str.midi + f;
        const info = getNoteParts(midi, state.notation);
        const cell = document.createElement("div");
        cell.className = "fret-cell" + (f === 0 ? " is-nut" : "");
        cell.dataset.midi = String(midi);
        cell.dataset.stringIdx = String(sIdx);
        cell.dataset.fret = String(f);
        cell.setAttribute("role", "button");
        cell.setAttribute("aria-label", `Cuerda ${str.stringNumber}, traste ${f}, nota ${info.full}`);

        const badge = document.createElement("span");
        badge.className = "fret-badge";
        badge.textContent = f === 0 ? info.full : info.name;
        cell.appendChild(badge);
        row.appendChild(cell);
      }

      area.appendChild(row);
    });

    el.fretboard.appendChild(area);
    el.tuningBtn.textContent = state.guitarTuning === "std" ? "Guit E2" : "Tuba E1";
    el.fretSpanBtn.textContent = `0–${state.fretCount}`;
    el.fretNotesBtn.classList.toggle("is-active", state.showFretNotes);
    el.fretNotesBtn.setAttribute("aria-pressed", String(state.showFretNotes));
  }

  function findFretCellAtPoint(x, y) {
    const target = document.elementFromPoint(x, y);
    if (!target) return null;
    if (target.classList && target.classList.contains("fret-cell")) return target;
    return target.closest ? target.closest(".fret-cell") : null;
  }

  function pressFretPointer(pointerId, cellEl) {
    if (!cellEl) return;
    const prev = fretPointers.get(pointerId);
    if (prev && prev.el === cellEl) return;

    if (prev) {
      engine.noteOff(prev.voiceId);
      prev.el.classList.remove("is-pressed");
    }

    const sIdx = Number(cellEl.dataset.stringIdx);
    const midi = Number(cellEl.dataset.midi);
    const voiceId = `str-${sIdx}`;
    const wireEl = el.fretboard.querySelector(`.string-wire[data-wire-idx="${sIdx}"]`);

    cellEl.classList.add("is-pressed");
    triggerStringVibration(wireEl);
    fretPointers.set(pointerId, { voiceId, midi, el: cellEl, wireEl });
    updateReadout(midi);
    engine.noteOn(voiceId, midi, 0.94);
  }

  function releaseFretPointer(pointerId) {
    const prev = fretPointers.get(pointerId);
    if (!prev) return;
    fretPointers.delete(pointerId);
    prev.el.classList.remove("is-pressed");
    engine.noteOff(prev.voiceId);
  }

  /* ==================== RASGUEO VERTICAL ==================== */
  function handleStrumAt(pointerId, clientY) {
    const rect = el.strumRail.getBoundingClientRect();
    const norm = Math.max(0, Math.min(0.999, (clientY - rect.top) / rect.height));
    const strings = getCurrentStrings();
    const targetIdx = Math.floor(norm * strings.length);
    const lastIdx = strumPointers.get(pointerId);
    if (lastIdx === targetIdx) return;

    // Si el dedo saltó rápido, también dispara las cuerdas intermedias
    const start = lastIdx === undefined ? targetIdx : lastIdx;
    const step = targetIdx >= start ? 1 : -1;
    let delay = 0;

    for (let i = start; ; i += step) {
      if (i !== lastIdx) {
        const s = strings[i];
        const midi = s.midi;
        const voiceId = `strum-${i}`;
        const wireEl = el.fretboard.querySelector(`.string-wire[data-wire-idx="${i}"]`);
        const playNote = () => {
          triggerStringVibration(wireEl);
          updateReadout(midi);
          engine.noteOn(voiceId, midi, 0.72);
          setTimeout(() => engine.noteOff(voiceId), 680);
        };
        if (delay === 0) playNote();
        else setTimeout(playNote, delay);
        delay += 22;
      }
      if (i === targetIdx) break;
    }

    strumPointers.set(pointerId, targetIdx);
  }

  /* ==================== MODO / CONTROLES ==================== */
  function setMode(mode) {
    state.mode = mode;
    engine.stopAll();
    kbPointers.forEach((v) => v.el.classList.remove("is-pressed"));
    kbPointers.clear();
    fretPointers.forEach((v) => v.el.classList.remove("is-pressed"));
    fretPointers.clear();

    const isKb = mode === "keyboard";
    el.modeKeyboardBtn.classList.toggle("is-active", isKb);
    el.modeKeyboardBtn.setAttribute("aria-selected", String(isKb));
    el.modeStringsBtn.classList.toggle("is-active", !isKb);
    el.modeStringsBtn.setAttribute("aria-selected", String(!isKb));

    el.keyboardView.classList.toggle("is-hidden", !isKb);
    el.fretboardView.classList.toggle("is-hidden", isKb);
    el.keyboardOptions.classList.toggle("is-hidden", !isKb);
    el.stringsOptions.classList.toggle("is-hidden", isKb);
    el.octaveGroup.classList.toggle("is-hidden", !isKb);
    el.octaveDivider.classList.toggle("is-hidden", !isKb);
    savePrefs();
  }

  function applyPreset(key) {
    state.activePreset = key;
    const p = engine.setPreset(key);
    el.presetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.preset === key);
    });
    el.ctrlBrightness.value = p.brightness;
    el.valBrightness.textContent = `${p.brightness}%`;
    el.ctrlAttack.value = p.attack;
    el.valAttack.textContent = `${p.attack}%`;
    el.ctrlReverb.value = p.reverb;
    el.valReverb.textContent = `${p.reverb}%`;
    el.ctrlVibrato.value = p.vibrato;
    el.valVibrato.textContent = `${p.vibrato}%`;
    savePrefs();
  }

  function togglePopover(which) {
    const showSound = which === "sound" && el.soundPanel.classList.contains("is-hidden");
    const showMetro = which === "metro" && el.metronomePanel.classList.contains("is-hidden");

    el.soundPanel.classList.toggle("is-hidden", !showSound);
    el.soundPanelToggleBtn.classList.toggle("is-active", showSound);
    el.soundPanelToggleBtn.setAttribute("aria-expanded", String(showSound));

    el.metronomePanel.classList.toggle("is-hidden", !showMetro);
    el.metronomeToggleBtn.classList.toggle("is-active", showMetro);
    el.metronomeToggleBtn.setAttribute("aria-expanded", String(showMetro));
  }

  /* ==================== METRÓNOMO ==================== */
  function updateMetroBpm(bpm) {
    state.metroBpm = Math.max(50, Math.min(220, Math.round(bpm)));
    el.metroBpmVal.textContent = String(state.metroBpm);
    el.metroBpmSlider.value = String(state.metroBpm);
    savePrefs();
    if (state.metroPlaying) {
      restartMetroTimer();
    }
  }

  function metroTick() {
    const beat = state.metroBeat % 4;
    const isAccent = beat === 0;
    engine.playClick(isAccent);
    el.metroDots.forEach((dot, idx) => {
      dot.classList.toggle("is-beat", idx === beat && !isAccent);
      dot.classList.toggle("is-accent", idx === beat && isAccent);
    });
    state.metroBeat = (state.metroBeat + 1) % 4;
  }

  function restartMetroTimer() {
    clearInterval(state.metroTimer);
    const intervalMs = 60000 / state.metroBpm;
    state.metroTimer = setInterval(metroTick, intervalMs);
  }

  async function toggleMetronome() {
    await engine.ensureReady();
    state.metroPlaying = !state.metroPlaying;
    el.metroPlayBtn.textContent = state.metroPlaying ? "Detener" : "Iniciar";
    el.metroPlayBtn.classList.toggle("is-playing", state.metroPlaying);

    if (state.metroPlaying) {
      state.metroBeat = 0;
      metroTick();
      restartMetroTimer();
    } else {
      clearInterval(state.metroTimer);
      el.metroDots.forEach((dot) => {
        dot.classList.remove("is-beat", "is-accent");
      });
    }
  }

  /* ==================== GRABACIÓN Y ARCHIVO WAV ==================== */
  async function toggleRecording() {
    if (!engine.isRecording) {
      try {
        await engine.startRecording();
        el.recordBtn.classList.add("is-recording");
        el.recordBtn.setAttribute("aria-pressed", "true");
        el.recordBtn.setAttribute("aria-label", "Detener grabación");
        el.recordBtnText.textContent = "Detener";
        showToast("Grabando audio estéreo…");
      } catch (err) {
        console.error(err);
        showToast("No se pudo iniciar el audio en este navegador");
      }
      return;
    }

    const result = engine.stopRecording();
    el.recordBtn.classList.remove("is-recording");
    el.recordBtn.setAttribute("aria-pressed", "false");
    el.recordBtn.setAttribute("aria-label", "Grabar pista");
    el.recordBtnText.textContent = "Grabar";
    el.recTimer.textContent = "00:00.0";

    if (!result) {
      showToast("Grabación muy corta — toca al menos una nota");
      return;
    }

    const now = new Date();
    const num = state.tracks.length + 1;
    const presetLabel = window.TUBA_PRESETS[state.activePreset].label;
    const track = {
      id: "tuba-" + Date.now(),
      name: `Pista Tuba ${num} (${presetLabel})`,
      createdAt: now.getTime(),
      duration: result.duration,
      sampleRate: result.sampleRate,
      size: result.size,
      blob: result.blob,
    };

    await window.TubaStorage.saveTrack(track);
    state.tracks.unshift(track);
    renderTracks();
    showToast(`Pista guardada · ${formatDuration(result.duration)}`);
  }

  async function exportTrackFile(track) {
    if (!track || !track.blob) return;
    const fileName = safeFilename(track.name);
    const file = new File([track.blob], fileName, { type: "audio/wav" });

    // En iPhone Safari, navigator.share permite elegir "Guardar en Archivos", AirDrop, WhatsApp, etc.
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: track.name,
        });
        showToast("Archivo WAV listo");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }

    // Descarga directa (fallback universal en desktop y navegadores sin Web Share)
    const url = URL.createObjectURL(track.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Descargando ${fileName}`);
  }

  function clearTrackUrls() {
    state.trackUrls.forEach((url) => URL.revokeObjectURL(url));
    state.trackUrls.clear();
  }

  function renderTracks() {
    clearTrackUrls();
    const count = state.tracks.length;
    el.tracksCount.textContent = String(count);
    el.quickSaveBtn.classList.toggle("is-hidden", count === 0);

    if (count === 0) {
      el.tracksList.innerHTML =
        '<div class="tracks-empty"><strong>Aún no tienes pistas grabadas</strong>Toca el botón rojo <em>Grabar</em> mientras tocas la tuba y aquí podrás reproducirlas o guardarlas como archivo WAV en tu iPhone.</div>';
      return;
    }

    el.tracksList.innerHTML = "";
    state.tracks.forEach((track) => {
      const url = URL.createObjectURL(track.blob);
      state.trackUrls.set(track.id, url);

      const card = document.createElement("article");
      card.className = "track-card";

      const dateStr = new Date(track.createdAt).toLocaleString("es-MX", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });

      card.innerHTML = `
        <div class="track-top">
          <div class="track-info">
            <input type="text" class="track-name-input" value="${escapeAttr(track.name)}" aria-label="Nombre de la pista" maxlength="60" />
            <div class="track-meta">${formatDuration(track.duration)} · ${formatBytes(track.size)} · WAV · ${dateStr}</div>
          </div>
        </div>
        <audio class="track-audio" controls preload="metadata" src="${url}"></audio>
        <div class="track-actions">
          <button type="button" class="btn-export">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>
            </svg>
            Guardar archivo (.wav)
          </button>
          <button type="button" class="btn-delete" aria-label="Eliminar pista" title="Eliminar">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>
            </svg>
          </button>
        </div>
      `;

      const nameInput = card.querySelector(".track-name-input");
      nameInput.addEventListener("change", async () => {
        const clean = nameInput.value.trim() || track.name;
        track.name = clean;
        nameInput.value = clean;
        await window.TubaStorage.renameTrack(track.id, clean);
      });

      card.querySelector(".btn-export").addEventListener("click", () => {
        exportTrackFile(track);
      });

      card.querySelector(".btn-delete").addEventListener("click", async () => {
        await window.TubaStorage.deleteTrack(track.id);
        state.tracks = state.tracks.filter((t) => t.id !== track.id);
        renderTracks();
        showToast("Pista eliminada");
      });

      el.tracksList.appendChild(card);
    });
  }

  function escapeAttr(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function setDrawerOpen(drawer, backdrop, open) {
    drawer.classList.toggle("is-hidden", !open);
    backdrop.classList.toggle("is-hidden", !open);
  }

  /* ==================== LOOP DE MEDIDORES Y TIEMPO ==================== */
  function startMeterLoop() {
    const tick = () => {
      if (engine.isReady) {
        const { left, right } = engine.getLevels();
        el.vuFillL.style.width = `${Math.round(left * 100)}%`;
        el.vuFillR.style.width = `${Math.round(right * 100)}%`;
      }
      if (engine.isRecording) {
        el.recTimer.textContent = formatDuration(engine.getRecordingElapsedSec());
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ==================== EVENTOS ==================== */
  function bindEvents() {
    // Desbloquear AudioContext en el primer toque en iPhone Safari
    const unlockOnce = () => {
      engine.ensureReady().catch(() => {});
      window.removeEventListener("pointerdown", unlockOnce, true);
      window.removeEventListener("touchstart", unlockOnce, true);
    };
    window.addEventListener("pointerdown", unlockOnce, true);
    window.addEventListener("touchstart", unlockOnce, true);

    // Selector Teclado / Cuerdas
    el.modeKeyboardBtn.addEventListener("click", () => setMode("keyboard"));
    el.modeStringsBtn.addEventListener("click", () => setMode("strings"));

    // Presets de tuba
    el.presetBtns.forEach((btn) => {
      btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
    });

    // Octava
    el.octaveDownBtn.addEventListener("click", () => {
      state.baseOctave = Math.max(1, state.baseOctave - 1);
      renderKeyboard();
      savePrefs();
    });
    el.octaveUpBtn.addEventListener("click", () => {
      state.baseOctave = Math.min(4, state.baseOctave + 1);
      renderKeyboard();
      savePrefs();
    });

    // Notación Do Re Mi / C D E
    el.notationBtn.addEventListener("click", () => {
      state.notation = state.notation === "solfeo" ? "en" : "solfeo";
      el.notationBtn.textContent = state.notation === "solfeo" ? "Do Re" : "C D E";
      renderKeyboard();
      renderFretboard();
      savePrefs();
    });

    // Sostén
    el.sustainBtn.addEventListener("click", () => {
      state.sustain = !state.sustain;
      engine.setSustain(state.sustain);
      el.sustainBtn.classList.toggle("is-active", state.sustain);
      el.sustainBtn.setAttribute("aria-pressed", String(state.sustain));
    });

    // Controles específicos teclado
    el.kbSpanBtn.addEventListener("click", () => {
      state.kbOctaves = state.kbOctaves === 2 ? 1 : 2;
      renderKeyboard();
      savePrefs();
    });

    // Controles específicos cuerdas
    el.tuningBtn.addEventListener("click", () => {
      state.guitarTuning = state.guitarTuning === "tuba" ? "std" : "tuba";
      renderFretboard();
      savePrefs();
      showToast(
        state.guitarTuning === "tuba"
          ? "Cuerdas afinadas en registro de Tuba (E1)"
          : "Cuerdas afinadas en registro estándar (E2)"
      );
    });
    el.fretSpanBtn.addEventListener("click", () => {
      state.fretCount = state.fretCount === 12 ? 7 : 12;
      renderFretboard();
      savePrefs();
    });
    el.fretNotesBtn.addEventListener("click", () => {
      state.showFretNotes = !state.showFretNotes;
      renderFretboard();
      savePrefs();
    });

    // Popovers Sonido / Metrónomo
    el.soundPanelToggleBtn.addEventListener("click", () => togglePopover("sound"));
    el.metronomeToggleBtn.addEventListener("click", () => togglePopover("metro"));

    // Sliders de síntesis
    const sliderBindings = [
      [el.ctrlBrightness, el.valBrightness, "brightness"],
      [el.ctrlAttack, el.valAttack, "attack"],
      [el.ctrlReverb, el.valReverb, "reverb"],
      [el.ctrlVibrato, el.valVibrato, "vibrato"],
      [el.ctrlVolume, el.valVolume, "volume"],
    ];
    sliderBindings.forEach(([input, readout, key]) => {
      input.addEventListener("input", () => {
        const val = Number(input.value);
        readout.textContent = `${val}%`;
        engine.setParam(key, val);
      });
    });

    // Metrónomo
    el.metroPlayBtn.addEventListener("click", toggleMetronome);
    el.metroMinusBtn.addEventListener("click", () => updateMetroBpm(state.metroBpm - 5));
    el.metroPlusBtn.addEventListener("click", () => updateMetroBpm(state.metroBpm + 5));
    el.metroBpmSlider.addEventListener("input", () => updateMetroBpm(Number(el.metroBpmSlider.value)));
    el.metroTapBtn.addEventListener("click", () => {
      const now = performance.now();
      state.tapTimes = state.tapTimes.filter((t) => now - t < 2500);
      state.tapTimes.push(now);
      if (state.tapTimes.length >= 2) {
        const diffs = [];
        for (let i = 1; i < state.tapTimes.length; i++) {
          diffs.push(state.tapTimes[i] - state.tapTimes[i - 1]);
        }
        const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
        updateMetroBpm(60000 / avg);
      }
    });

    // Interacción multitouch del TECLADO (con glissando)
    el.pianoKeys.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      el.pianoKeys.setPointerCapture(e.pointerId);
      pressKeyPointer(e.pointerId, findKeyElementAtPoint(e.clientX, e.clientY));
    });
    el.pianoKeys.addEventListener("pointermove", (e) => {
      if (!kbPointers.has(e.pointerId)) return;
      e.preventDefault();
      const targetKey = findKeyElementAtPoint(e.clientX, e.clientY);
      if (targetKey) pressKeyPointer(e.pointerId, targetKey);
    });
    el.pianoKeys.addEventListener("pointerup", (e) => releaseKeyPointer(e.pointerId));
    el.pianoKeys.addEventListener("pointercancel", (e) => releaseKeyPointer(e.pointerId));

    // Interacción multitouch de CUERDAS / DIAPASÓN
    el.fretboard.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      el.fretboard.setPointerCapture(e.pointerId);
      pressFretPointer(e.pointerId, findFretCellAtPoint(e.clientX, e.clientY));
    });
    el.fretboard.addEventListener("pointermove", (e) => {
      if (!fretPointers.has(e.pointerId)) return;
      e.preventDefault();
      const cell = findFretCellAtPoint(e.clientX, e.clientY);
      if (cell) pressFretPointer(e.pointerId, cell);
    });
    el.fretboard.addEventListener("pointerup", (e) => releaseFretPointer(e.pointerId));
    el.fretboard.addEventListener("pointercancel", (e) => releaseFretPointer(e.pointerId));

    // Zona de rasgueo vertical
    el.strumRail.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.strumRail.setPointerCapture(e.pointerId);
      handleStrumAt(e.pointerId, e.clientY);
    });
    el.strumRail.addEventListener("pointermove", (e) => {
      if (!strumPointers.has(e.pointerId)) return;
      e.preventDefault();
      handleStrumAt(e.pointerId, e.clientY);
    });
    el.strumRail.addEventListener("pointerup", (e) => strumPointers.delete(e.pointerId));
    el.strumRail.addEventListener("pointercancel", (e) => strumPointers.delete(e.pointerId));

    // Grabadora y hojas deslizables
    el.recordBtn.addEventListener("click", toggleRecording);
    el.quickSaveBtn.addEventListener("click", () => {
      if (state.tracks[0]) exportTrackFile(state.tracks[0]);
    });

    el.tracksToggleBtn.addEventListener("click", () => {
      setDrawerOpen(el.tracksDrawer, el.tracksBackdrop, true);
    });
    el.closeTracksBtn.addEventListener("click", () => {
      setDrawerOpen(el.tracksDrawer, el.tracksBackdrop, false);
    });
    el.tracksBackdrop.addEventListener("click", () => {
      setDrawerOpen(el.tracksDrawer, el.tracksBackdrop, false);
    });

    el.installHelpBtn.addEventListener("click", () => {
      setDrawerOpen(el.installDrawer, el.installBackdrop, true);
    });
    el.closeInstallBtn.addEventListener("click", () => {
      setDrawerOpen(el.installDrawer, el.installBackdrop, false);
    });
    el.installBackdrop.addEventListener("click", () => {
      setDrawerOpen(el.installDrawer, el.installBackdrop, false);
    });

    // Atajos de teclado físico (práctico en Mac / PC)
    const keyMap = {
      KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5,
      KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
      KeyK: 12, KeyO: 13, KeyL: 14,
    };
    window.addEventListener("keydown", (e) => {
      if (e.repeat || e.target.tagName === "INPUT" || e.metaKey || e.ctrlKey) return;
      const offset = keyMap[e.code];
      if (offset === undefined) return;
      const midi = (state.baseOctave + 1) * 12 + offset;
      keyBoardMidiHeld.set(e.code, midi);
      updateReadout(midi);
      engine.noteOn(`pc-${e.code}`, midi, 0.9);
      const keyEl = el.pianoKeys.querySelector(`[data-midi="${midi}"]`);
      if (keyEl) keyEl.classList.add("is-pressed");
    });
    window.addEventListener("keyup", (e) => {
      const midi = keyBoardMidiHeld.get(e.code);
      if (midi === undefined) return;
      keyBoardMidiHeld.delete(e.code);
      engine.noteOff(`pc-${e.code}`);
      const keyEl = el.pianoKeys.querySelector(`[data-midi="${midi}"]`);
      if (keyEl) keyEl.classList.remove("is-pressed");
    });

    // Libera notas si el usuario bloquea la pantalla o cambia de app
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        engine.stopAll();
        kbPointers.forEach((v) => v.el.classList.remove("is-pressed"));
        kbPointers.clear();
        fretPointers.forEach((v) => v.el.classList.remove("is-pressed"));
        fretPointers.clear();
      }
    });
  }

  /* ==================== INICIALIZACIÓN ==================== */
  async function init() {
    loadPrefs();
    el.notationBtn.textContent = state.notation === "solfeo" ? "Do Re" : "C D E";
    el.metroBpmVal.textContent = String(state.metroBpm);
    el.metroBpmSlider.value = String(state.metroBpm);

    applyPreset(state.activePreset);
    renderKeyboard();
    renderFretboard();
    setMode(state.mode);
    bindEvents();
    startMeterLoop();

    // Recupera pistas guardadas previamente en el iPhone
    state.tracks = await window.TubaStorage.getAllTracks();
    renderTracks();

    // Registra Service Worker para uso offline como app instalada
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  init();
})();

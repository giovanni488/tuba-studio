/*
 * Motor acústico de Tuba Studio (Web Audio API)
 * - Síntesis física/aditiva de metal grave (Banda / Sinfónica / Suave)
 * - Articulación de boquilla (ataque de aire + ligero bend de labio)
 * - Resonancia de campana cónica y reverberación de sala estéreo
 * - Grabación estéreo directa del bus principal y exportación a archivo WAV 16-bit
 *   (100% compatible con Safari en iPhone, Archivos, AirDrop y WhatsApp)
 */
(function (global) {
  const PRESETS = {
    banda: {
      label: "Banda",
      brightness: 72,
      attack: 76,
      reverb: 22,
      vibrato: 12,
      baseCutoffRatio: 3.1,
      peakCutoffRatio: 11.2,
      sustainCutoffRatio: 5.8,
      q: 2.0,
      subMix: 0.42,
      detuneCents: 6.5,
      breathGain: 0.24,
      lipScoopCents: 22,
      lipScoopTime: 0.036,
      releaseTime: 0.16,
      formantFreq: 640,
      formantGain: 4.5,
      harmonics: [1.0, 0.92, 0.72, 0.56, 0.42, 0.30, 0.21, 0.14, 0.09, 0.06],
    },
    sinfonica: {
      label: "Sinfónica",
      brightness: 54,
      attack: 52,
      reverb: 38,
      vibrato: 20,
      baseCutoffRatio: 2.2,
      peakCutoffRatio: 7.8,
      sustainCutoffRatio: 4.2,
      q: 1.35,
      subMix: 0.55,
      detuneCents: 4.5,
      breathGain: 0.14,
      lipScoopCents: 14,
      lipScoopTime: 0.052,
      releaseTime: 0.24,
      formantFreq: 480,
      formantGain: 3.0,
      harmonics: [1.0, 0.80, 0.56, 0.38, 0.24, 0.15, 0.09, 0.05, 0.03, 0.02],
    },
    suave: {
      label: "Suave",
      brightness: 40,
      attack: 34,
      reverb: 34,
      vibrato: 26,
      baseCutoffRatio: 1.9,
      peakCutoffRatio: 5.6,
      sustainCutoffRatio: 3.3,
      q: 0.95,
      subMix: 0.62,
      detuneCents: 3.2,
      breathGain: 0.09,
      lipScoopCents: 10,
      lipScoopTime: 0.065,
      releaseTime: 0.30,
      formantFreq: 390,
      formantGain: 2.2,
      harmonics: [1.0, 0.66, 0.38, 0.22, 0.13, 0.07, 0.04, 0.02],
    },
  };

  class TubaAudioEngine {
    constructor() {
      this.ctx = null;
      this.isReady = false;

      // Parámetros actuales del usuario
      this.presetKey = "banda";
      this.params = {
        brightness: PRESETS.banda.brightness,
        attack: PRESETS.banda.attack,
        reverb: PRESETS.banda.reverb,
        vibrato: PRESETS.banda.vibrato,
        volume: 85,
      };
      this.sustain = false;

      // Nodos maestros
      this.brassBus = null;
      this.chestEq = null;
      this.formantEq = null;
      this.highRollOff = null;
      this.dryGain = null;
      this.wetGain = null;
      this.convolver = null;
      this.compressor = null;
      this.masterGain = null;
      this.metroGain = null;

      // Medidores de nivel
      this.analyserL = null;
      this.analyserR = null;
      this.splitter = null;
      this.meterBufL = null;
      this.meterBufR = null;

      // Voces activas y ondas
      this.activeVoices = new Map();
      this.brassWaves = {};
      this.noiseBuffer = null;

      // Grabador PCM estéreo
      this.isRecording = false;
      this.recChunksL = [];
      this.recChunksR = [];
      this.recSampleCount = 0;
      this.recStartTime = 0;
      this.recNode = null;
      this.recFallbackNode = null;
      this.recSilentGain = null;
      this.useWorklet = false;
    }

    async ensureReady() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) {
          throw new Error("Tu navegador no soporta Web Audio API");
        }
        this.ctx = new AudioCtx({ latencyHint: "interactive" });
        this._buildGraph();
        this._createBrassWaves();
        this._createNoiseBuffer();
        await this._setupRecorderNode();
        this.isReady = true;
      }

      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
        try {
          await this.ctx.resume();
        } catch (err) {
          console.warn("No se pudo reanudar AudioContext:", err);
        }
      }
      return this.ctx;
    }

    _buildGraph() {
      const ctx = this.ctx;

      // Bus de mezcla de todas las notas de tuba
      this.brassBus = ctx.createGain();
      this.brassBus.gain.value = 0.78;

      // EQ de cuerpo de tuba (grave cálido + resonancia de campana cónica)
      // Mantiene presencia audible incluso en la bocina pequeña del iPhone.
      this.chestEq = ctx.createBiquadFilter();
      this.chestEq.type = "peaking";
      this.chestEq.frequency.value = 185;
      this.chestEq.Q.value = 0.9;
      this.chestEq.gain.value = 3.2;

      this.formantEq = ctx.createBiquadFilter();
      this.formantEq.type = "peaking";
      this.formantEq.frequency.value = PRESETS[this.presetKey].formantFreq;
      this.formantEq.Q.value = 1.15;
      this.formantEq.gain.value = PRESETS[this.presetKey].formantGain;

      // Recorte suave de agudos metálicos estridentes
      this.highRollOff = ctx.createBiquadFilter();
      this.highRollOff.type = "lowpass";
      this.highRollOff.frequency.value = 2600;
      this.highRollOff.Q.value = 0.6;

      // Reverberación de sala de madera / auditorio
      this.dryGain = ctx.createGain();
      this.wetGain = ctx.createGain();
      this.convolver = ctx.createConvolver();
      this.convolver.buffer = this._createHallImpulse(1.45, 2.8);

      // Compresor para pegada uniforme y sin distorsión
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 3.6;
      this.compressor.attack.value = 0.012;
      this.compressor.release.value = 0.14;

      // Ganancia maestra (se graba aquí)
      this.masterGain = ctx.createGain();
      this._applyVolumeAndReverb();

      // Conexiones principales
      this.brassBus.connect(this.chestEq);
      this.chestEq.connect(this.formantEq);
      this.formantEq.connect(this.highRollOff);

      this.highRollOff.connect(this.dryGain);
      this.highRollOff.connect(this.convolver);
      this.convolver.connect(this.wetGain);

      this.dryGain.connect(this.compressor);
      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      // Medidor estéreo VU
      this.splitter = ctx.createChannelSplitter(2);
      this.analyserL = ctx.createAnalyser();
      this.analyserR = ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;
      this.meterBufL = new Float32Array(this.analyserL.fftSize);
      this.meterBufR = new Float32Array(this.analyserR.fftSize);
      this.masterGain.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);

      // Bus del metrónomo: va directo a speakers, NO al grabador
      this.metroGain = ctx.createGain();
      this.metroGain.gain.value = 0.24;
      this.metroGain.connect(ctx.destination);
    }

    _createHallImpulse(durationSec, decay) {
      const ctx = this.ctx;
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * durationSec);
      const impulse = ctx.createBuffer(2, length, sampleRate);

      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (sampleRate * 0.012)));
          // Suavizado para que la sala suene cálida y nunca siseante
          const white = Math.random() * 2 - 1;
          lp = lp * 0.72 + white * 0.28;
          data[i] = lp * env;
        }
      }
      return impulse;
    }

    _createBrassWaves() {
      const ctx = this.ctx;
      Object.keys(PRESETS).forEach((key) => {
        const harmonics = PRESETS[key].harmonics;
        const real = new Float32Array(harmonics.length + 1);
        const imag = new Float32Array(harmonics.length + 1);
        for (let i = 0; i < harmonics.length; i++) {
          // Armónicos en fase seno para ataque firme de metal grave
          imag[i + 1] = harmonics[i];
        }
        this.brassWaves[key] = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
      });
    }

    _createNoiseBuffer() {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * 0.35);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      // Ruido ligeramente rosado para simular aire natural en boquilla
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
      }
      this.noiseBuffer = buffer;
    }

    async _setupRecorderNode() {
      const ctx = this.ctx;
      this.recSilentGain = ctx.createGain();
      this.recSilentGain.gain.value = 0;
      this.recSilentGain.connect(ctx.destination);

      if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          await ctx.audioWorklet.addModule("./js/recorder-worklet.js");
          this.recNode = new AudioWorkletNode(ctx, "tuba-recorder-processor", {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.recNode.port.onmessage = (event) => {
            if (!this.isRecording || !event.data || event.data.type !== "chunk") return;
            this._pushRecChunk(event.data.left, event.data.right);
          };
          this.masterGain.connect(this.recNode);
          this.recNode.connect(this.recSilentGain);
          this.useWorklet = true;
          return;
        } catch (err) {
          console.warn("AudioWorklet fallback a ScriptProcessor:", err);
        }
      }

      // Respaldo universal para versiones antiguas de Safari iOS
      const bufferSize = 2048;
      this.recFallbackNode = ctx.createScriptProcessor(bufferSize, 2, 2);
      this.recFallbackNode.onaudioprocess = (event) => {
        if (!this.isRecording) return;
        const left = event.inputBuffer.getChannelData(0);
        const right =
          event.inputBuffer.numberOfChannels > 1
            ? event.inputBuffer.getChannelData(1)
            : left;
        const copyL = new Float32Array(left.length);
        const copyR = new Float32Array(right.length);
        copyL.set(left);
        copyR.set(right);
        this._pushRecChunk(copyL, copyR);
      };
      this.masterGain.connect(this.recFallbackNode);
      this.recFallbackNode.connect(this.recSilentGain);
      this.useWorklet = false;
    }

    _pushRecChunk(left, right) {
      this.recChunksL.push(left);
      this.recChunksR.push(right);
      this.recSampleCount += left.length;
    }

    _applyVolumeAndReverb() {
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const vol = Math.max(0, Math.min(1, this.params.volume / 100));
      const rev = Math.max(0, Math.min(1, this.params.reverb / 100));
      this.masterGain.gain.setTargetAtTime(vol * 1.15, now, 0.02);
      this.dryGain.gain.setTargetAtTime(1 - rev * 0.28, now, 0.02);
      this.wetGain.gain.setTargetAtTime(rev * 0.72, now, 0.02);
    }

    setPreset(key) {
      if (!PRESETS[key]) return this.params;
      this.presetKey = key;
      const p = PRESETS[key];
      this.params.brightness = p.brightness;
      this.params.attack = p.attack;
      this.params.reverb = p.reverb;
      this.params.vibrato = p.vibrato;

      if (this.ctx && this.formantEq) {
        const now = this.ctx.currentTime;
        this.formantEq.frequency.setTargetAtTime(p.formantFreq, now, 0.03);
        this.formantEq.gain.setTargetAtTime(p.formantGain, now, 0.03);
        this._applyVolumeAndReverb();
      }
      return { ...this.params };
    }

    setParam(name, value) {
      this.params[name] = value;
      if (name === "volume" || name === "reverb") {
        this._applyVolumeAndReverb();
      }
    }

    setSustain(enabled) {
      this.sustain = Boolean(enabled);
      if (!this.sustain) {
        // Libera voces que seguían sostenidas sin dedo presionado
        for (const [voiceId, voice] of Array.from(this.activeVoices.entries())) {
          if (voice.heldBySustain) {
            this._releaseVoice(voiceId);
          }
        }
      }
    }

    /* ==================== INTERPRETACIÓN DE NOTAS ==================== */
    noteOn(voiceId, midi, velocity = 0.9) {
      if (!this.isReady) {
        // Desbloquea en el mismo gesto táctil
        this.ensureReady().then(() => {
          this._startVoice(voiceId, midi, velocity);
        });
        return;
      }
      if (this.ctx.state !== "running") {
        this.ctx.resume().catch(() => {});
      }
      this._startVoice(voiceId, midi, velocity);
    }

    noteOff(voiceId) {
      const voice = this.activeVoices.get(voiceId);
      if (!voice) return;
      if (this.sustain) {
        voice.heldBySustain = true;
        return;
      }
      this._releaseVoice(voiceId);
    }

    stopAll() {
      for (const voiceId of Array.from(this.activeVoices.keys())) {
        this._releaseVoice(voiceId, 0.08);
      }
    }

    _startVoice(voiceId, midi, velocity) {
      // Si la misma tecla/cuerda ya sonaba, corta suavemente la instancia anterior
      if (this.activeVoices.has(voiceId)) {
        this._releaseVoice(voiceId, 0.04);
      }

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const preset = PRESETS[this.presetKey];
      const freq = global.TubaNotes.midiToFreq(midi);

      const brightnessNorm = Math.max(0.15, Math.min(1.4, this.params.brightness / 62));
      const attackNorm = Math.max(0.1, Math.min(1.3, this.params.attack / 65));
      const vibNorm = Math.max(0, Math.min(1, this.params.vibrato / 100));

      // Ganancia de envolvente principal de la voz
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(0.0001, now);

      // Dos filtros paso-bajo en cascada para carácter real de boquilla de latón (24 dB/oct)
      const filter1 = ctx.createBiquadFilter();
      const filter2 = ctx.createBiquadFilter();
      filter1.type = "lowpass";
      filter2.type = "lowpass";
      filter1.Q.value = preset.q;
      filter2.Q.value = 0.72;

      const baseHz = Math.min(1800, Math.max(120, freq * preset.baseCutoffRatio));
      const peakHz = Math.min(3400, Math.max(380, freq * preset.peakCutoffRatio * brightnessNorm));
      const susHz = Math.min(2200, Math.max(240, freq * preset.sustainCutoffRatio * brightnessNorm));

      // Envolvente de brillo de metal (ataque rápido "bwaah" -> sostén cálido)
      const attackSec = Math.max(0.018, 0.075 - attackNorm * 0.042);
      const decaySec = 0.14 + (1 - attackNorm) * 0.08;

      filter1.frequency.setValueAtTime(baseHz, now);
      filter1.frequency.linearRampToValueAtTime(peakHz, now + attackSec);
      filter1.frequency.exponentialRampToValueAtTime(susHz, now + attackSec + decaySec);

      filter2.frequency.setValueAtTime(baseHz * 1.4, now);
      filter2.frequency.linearRampToValueAtTime(peakHz * 1.25, now + attackSec);
      filter2.frequency.exponentialRampToValueAtTime(susHz * 1.35, now + attackSec + decaySec);

      // Oscilador principal (onda armónica cónica de tuba)
      const oscMain = ctx.createOscillator();
      oscMain.setPeriodicWave(this.brassWaves[this.presetKey]);

      // Segundo oscilador ligeramente desafinado para cuerpo realista de campana
      const oscWarm = ctx.createOscillator();
      oscWarm.type = "sawtooth";
      oscWarm.detune.value = preset.detuneCents;

      // Oscilador sub-fundamental para peso en el pecho
      const oscSub = ctx.createOscillator();
      oscSub.type = "triangle";

      // Pequeño "lip scoop" (bend ascendente al atacar la nota)
      const startFreq = freq * Math.pow(2, -preset.lipScoopCents / 1200);
      oscMain.frequency.setValueAtTime(startFreq, now);
      oscMain.frequency.exponentialRampToValueAtTime(freq, now + preset.lipScoopTime);

      oscWarm.frequency.setValueAtTime(startFreq, now);
      oscWarm.frequency.exponentialRampToValueAtTime(freq, now + preset.lipScoopTime);

      oscSub.frequency.setValueAtTime(startFreq, now);
      oscSub.frequency.exponentialRampToValueAtTime(freq, now + preset.lipScoopTime);

      // Mezcla de osciladores
      const mainMix = ctx.createGain();
      mainMix.gain.value = 0.62;
      const warmMix = ctx.createGain();
      warmMix.gain.value = 0.24 * brightnessNorm;
      const subMix = ctx.createGain();
      subMix.gain.value = preset.subMix;

      oscMain.connect(mainMix);
      oscWarm.connect(warmMix);
      oscSub.connect(subMix);

      mainMix.connect(filter1);
      warmMix.connect(filter1);
      subMix.connect(filter1);

      // Vibrato natural de aire que entra suavemente tras el ataque
      const vibLfo = ctx.createOscillator();
      vibLfo.type = "sine";
      vibLfo.frequency.value = 4.7 + Math.random() * 0.4;
      const vibGain = ctx.createGain();
      const vibDepthHz = freq * 0.011 * vibNorm;
      vibGain.gain.setValueAtTime(0, now);
      vibGain.gain.linearRampToValueAtTime(0, now + 0.16);
      vibGain.gain.linearRampToValueAtTime(vibDepthHz, now + 0.55);
      vibLfo.connect(vibGain);
      vibGain.connect(oscMain.frequency);
      vibGain.connect(oscWarm.frequency);

      // Transitorio de aire / golpe de lengua en la boquilla ("tuh")
      let breathSrc = null;
      if (this.noiseBuffer) {
        breathSrc = ctx.createBufferSource();
        breathSrc.buffer = this.noiseBuffer;

        const breathFilter = ctx.createBiquadFilter();
        breathFilter.type = "bandpass";
        breathFilter.frequency.value = Math.min(900, Math.max(240, freq * 3.8));
        breathFilter.Q.value = 1.6;

        const breathEnv = ctx.createGain();
        const burstPeak = preset.breathGain * attackNorm * velocity;
        breathEnv.gain.setValueAtTime(0.0001, now);
        breathEnv.gain.linearRampToValueAtTime(burstPeak, now + 0.008);
        breathEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

        breathSrc.connect(breathFilter);
        breathFilter.connect(breathEnv);
        breathEnv.connect(voiceGain);
        breathSrc.start(now);
        breathSrc.stop(now + 0.07);
      }

      // Envolvente de amplitud
      const peakAmp = Math.min(0.95, 0.72 * velocity);
      const susAmp = peakAmp * 0.78;
      voiceGain.gain.linearRampToValueAtTime(peakAmp, now + attackSec);
      voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.01, susAmp), now + attackSec + 0.12);

      // Conexión al bus de metal
      filter1.connect(filter2);
      filter2.connect(voiceGain);
      voiceGain.connect(this.brassBus);

      oscMain.start(now);
      oscWarm.start(now);
      oscSub.start(now);
      vibLfo.start(now);

      this.activeVoices.set(voiceId, {
        midi,
        heldBySustain: false,
        oscMain,
        oscWarm,
        oscSub,
        vibLfo,
        voiceGain,
        filter1,
        filter2,
        breathSrc,
      });
    }

    _releaseVoice(voiceId, customReleaseSec) {
      const voice = this.activeVoices.get(voiceId);
      if (!voice) return;
      this.activeVoices.delete(voiceId);

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const rel = customReleaseSec || PRESETS[this.presetKey].releaseTime;

      try {
        voice.voiceGain.gain.cancelScheduledValues(now);
        voice.voiceGain.gain.setValueAtTime(Math.max(0.0001, voice.voiceGain.gain.value), now);
        voice.voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + rel);

        voice.filter1.frequency.cancelScheduledValues(now);
        voice.filter1.frequency.setValueAtTime(Math.max(120, voice.filter1.frequency.value), now);
        voice.filter1.frequency.exponentialRampToValueAtTime(140, now + rel);

        const stopAt = now + rel + 0.04;
        voice.oscMain.stop(stopAt);
        voice.oscWarm.stop(stopAt);
        voice.oscSub.stop(stopAt);
        voice.vibLfo.stop(stopAt);
      } catch (err) {
        // Ignora si ya estaba detenido
      }
    }

    /* ==================== METRÓNOMO (FUERA DE LA GRABACIÓN) ==================== */
    playClick(isAccent) {
      if (!this.isReady) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(isAccent ? 1280 : 880, now);
      osc.frequency.exponentialRampToValueAtTime(isAccent ? 620 : 440, now + 0.032);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(isAccent ? 0.95 : 0.6, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      osc.connect(gain);
      gain.connect(this.metroGain);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    /* ==================== MEDIDOR DE NIVEL VU ==================== */
    getLevels() {
      if (!this.isReady || !this.analyserL) return { left: 0, right: 0 };
      this.analyserL.getFloatTimeDomainData(this.meterBufL);
      this.analyserR.getFloatTimeDomainData(this.meterBufR);

      let sumL = 0, sumR = 0;
      for (let i = 0; i < this.meterBufL.length; i++) {
        sumL += this.meterBufL[i] * this.meterBufL[i];
        sumR += this.meterBufR[i] * this.meterBufR[i];
      }
      const rmsL = Math.sqrt(sumL / this.meterBufL.length);
      const rmsR = Math.sqrt(sumR / this.meterBufR.length);
      return {
        left: Math.min(1, rmsL * 3.1),
        right: Math.min(1, rmsR * 3.1),
      };
    }

    /* ==================== GRABACIÓN Y EXPORTACIÓN WAV ==================== */
    async startRecording() {
      await this.ensureReady();
      this.recChunksL = [];
      this.recChunksR = [];
      this.recSampleCount = 0;
      this.recStartTime = performance.now();
      this.isRecording = true;

      if (this.useWorklet && this.recNode) {
        this.recNode.port.postMessage({ type: "setRecording", value: true });
      }
    }

    getRecordingElapsedSec() {
      if (!this.isRecording) return 0;
      return (performance.now() - this.recStartTime) / 1000;
    }

    stopRecording() {
      if (!this.isRecording) return null;
      this.isRecording = false;
      if (this.useWorklet && this.recNode) {
        this.recNode.port.postMessage({ type: "setRecording", value: false });
      }

      const sampleRate = this.ctx ? this.ctx.sampleRate : 44100;
      const totalSamples = this.recSampleCount;
      if (totalSamples < Math.floor(sampleRate * 0.12)) {
        // Grabación demasiado corta
        return null;
      }

      const mergedL = new Float32Array(totalSamples);
      const mergedR = new Float32Array(totalSamples);
      let offset = 0;
      for (let i = 0; i < this.recChunksL.length; i++) {
        mergedL.set(this.recChunksL[i], offset);
        mergedR.set(this.recChunksR[i], offset);
        offset += this.recChunksL[i].length;
      }

      // Libera buffers temporales
      this.recChunksL = [];
      this.recChunksR = [];
      this.recSampleCount = 0;

      const wavBlob = this._encodeWav16Stereo(mergedL, mergedR, sampleRate);
      return {
        blob: wavBlob,
        duration: totalSamples / sampleRate,
        sampleRate,
        size: wavBlob.size,
      };
    }

    _encodeWav16Stereo(left, right, sampleRate) {
      const numChannels = 2;
      const numFrames = left.length;
      const bytesPerSample = 2;
      const blockAlign = numChannels * bytesPerSample;
      const dataByteLength = numFrames * blockAlign;
      const buffer = new ArrayBuffer(44 + dataByteLength);
      const view = new DataView(buffer);

      const writeString = (pos, str) => {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(pos + i, str.charCodeAt(i));
        }
      };

      writeString(0, "RIFF");
      view.setUint32(4, 36 + dataByteLength, true);
      writeString(8, "WAVE");
      writeString(12, "fmt ");
      view.setUint32(16, 16, true); // PCM
      view.setUint16(20, 1, true);  // Linear PCM
      view.setUint16(22, numChannels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * blockAlign, true);
      view.setUint16(32, blockAlign, true);
      view.setUint16(34, 16, true);
      writeString(36, "data");
      view.setUint32(40, dataByteLength, true);

      let outPos = 44;
      for (let i = 0; i < numFrames; i++) {
        // Limitación suave para evitar clipping digital
        const sL = Math.max(-1, Math.min(1, left[i]));
        const sR = Math.max(-1, Math.min(1, right[i]));
        view.setInt16(outPos, sL < 0 ? sL * 0x8000 : sL * 0x7fff, true);
        view.setInt16(outPos + 2, sR < 0 ? sR * 0x8000 : sR * 0x7fff, true);
        outPos += 4;
      }

      return new Blob([buffer], { type: "audio/wav" });
    }
  }

  global.TubaAudioEngine = TubaAudioEngine;
  global.TUBA_PRESETS = PRESETS;
})(window);

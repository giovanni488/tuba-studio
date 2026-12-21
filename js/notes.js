/* Utilidades musicales para Tuba Studio */
(function (global) {
  const NAMES_EN = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const NAMES_SOLFEO = ["Do", "Do#", "Re", "Mib", "Mi", "Fa", "Fa#", "Sol", "Lab", "La", "Sib", "Si"];
  const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

  // Afinación estándar de guitarra (mostrada de cuerda 1 aguda arriba a cuerda 6 grave abajo)
  // En modo Tuba bajamos una octava para sonar en el registro grave real del instrumento (E1–E3).
  const GUITAR_STRINGS_TUBA = [
    { stringNumber: 1, midi: 52, gauge: 1.5 }, // Mi3
    { stringNumber: 2, midi: 47, gauge: 2.0 }, // Si2
    { stringNumber: 3, midi: 43, gauge: 2.5 }, // Sol2
    { stringNumber: 4, midi: 38, gauge: 3.1 }, // Re2
    { stringNumber: 5, midi: 33, gauge: 3.8 }, // La1
    { stringNumber: 6, midi: 28, gauge: 4.5 }, // Mi1
  ];

  const GUITAR_STRINGS_STD = [
    { stringNumber: 1, midi: 64, gauge: 1.5 }, // Mi4
    { stringNumber: 2, midi: 59, gauge: 2.0 }, // Si3
    { stringNumber: 3, midi: 55, gauge: 2.5 }, // Sol3
    { stringNumber: 4, midi: 50, gauge: 3.1 }, // Re3
    { stringNumber: 5, midi: 45, gauge: 3.8 }, // La2
    { stringNumber: 6, midi: 40, gauge: 4.5 }, // Mi2
  ];

  const FRET_MARKERS = new Set([3, 5, 7, 9, 12]);

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function getNoteParts(midi, notation) {
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    const name = notation === "en" ? NAMES_EN[pc] : NAMES_SOLFEO[pc];
    return {
      midi,
      pc,
      name,
      octave,
      full: name + octave,
      isBlack: IS_BLACK[pc],
      isRoot: pc === 0,
      freq: midiToFreq(midi),
    };
  }

  function formatDuration(seconds) {
    const safe = Math.max(0, seconds || 0);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return (
      String(mins).padStart(2, "0") +
      ":" +
      String(secs).padStart(2, "0") +
      "." +
      tenths
    );
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 KB";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  global.TubaNotes = {
    GUITAR_STRINGS_TUBA,
    GUITAR_STRINGS_STD,
    FRET_MARKERS,
    midiToFreq,
    getNoteParts,
    formatDuration,
    formatBytes,
  };
})(window);

/* AudioWorkletProcessor para capturar audio estéreo Float32 sin cortes en iOS Safari */
class TubaRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.isRecording = false;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === "setRecording") {
        this.isRecording = Boolean(event.data.value);
      }
    };
  }

  process(inputs) {
    if (!this.isRecording) return true;
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const left = input[0];
    const right = input[1] || input[0];
    if (!left || left.length === 0) return true;

    const copyL = new Float32Array(left.length);
    const copyR = new Float32Array(right.length);
    copyL.set(left);
    copyR.set(right);

    this.port.postMessage(
      { type: "chunk", left: copyL, right: copyR },
      [copyL.buffer, copyR.buffer]
    );
    return true;
  }
}

registerProcessor("tuba-recorder-processor", TubaRecorderProcessor);

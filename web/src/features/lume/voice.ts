// One utterance per recording. A partial transcript never becomes a command.
export async function capture(
  signal: AbortSignal,
  ready: () => void,
  complete: (blob: Blob) => void,
  failed: () => void,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const close = () => stream.getTracks().forEach((t) => t.stop());
  if (signal.aborted) {
    close();
    return;
  }
  try {
    const recorder = new MediaRecorder(stream);
    const audio = new AudioContext(),
      analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(1024);
    let last = 0,
      started = performance.now(),
      frames = 0;
    const chunks: Blob[] = [];
    const stop = () => {
      clearInterval(loop);
      if (recorder.state !== "inactive") recorder.stop();
      close();
      void audio.close();
    };
    const loop = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((a, n) => a + n * n, 0) / data.length);
      const now = performance.now();
      if (rms > 0.016) {
        frames++;
        last = now;
      }
      if ((frames >= 3 && now - last > 1450) || now - started > 29000) stop();
    }, 65);
    signal.addEventListener("abort", stop, { once: true });
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      signal.removeEventListener("abort", stop);
      if (!signal.aborted) {
        if (frames >= 3)
          complete(new Blob(chunks, { type: recorder.mimeType }));
        else failed();
      }
    };
    recorder.onerror = () => {
      stop();
      failed();
    };
    recorder.start();
    ready();
    return stop;
  } catch (error) {
    close();
    throw error;
  }
}

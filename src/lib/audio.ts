export function wordErrorRate(reference: string, hypothesis: string) {
  const words = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const expected = words(reference);
  const actual = words(hypothesis);
  if (!expected.length) return null;
  let previous = Array.from({ length: actual.length + 1 }, (_, index) => index);
  for (let row = 1; row <= expected.length; row++) {
    const next = [row];
    for (let column = 1; column <= actual.length; column++) {
      next[column] = Math.min(previous[column]! + 1, next[column - 1]! + 1,
        previous[column - 1]! + (expected[row - 1] === actual[column - 1] ? 0 : 1));
    }
    previous = next;
  }
  return { errors: previous[actual.length]!, words: expected.length, rate: previous[actual.length]! / expected.length };
}

export function encodeWav(samples: Float32Array, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVE'); write(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, index) => {
    const clamped = Math.max(-1, Math.min(1, value));
    view.setInt16(44 + index * 2, Math.round(clamped * (clamped < 0 ? 32768 : 32767)), true);
  });
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function decodeClip(blob: Blob): Promise<Float32Array> {
  if (typeof AudioContext === 'undefined') throw new Error('This browser does not support audio processing. Try a current version of Edge or Chrome.');
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    if (buffer.duration > 30) throw new Error('Choose a clip no longer than 30 seconds.');
    if (buffer.duration < 0.3) throw new Error('The recording is too short. Record at least one sentence.');
    const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * 16000), 16000);
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    return new Float32Array((await offline.startRendering()).getChannelData(0));
  } finally { await context.close(); }
}

export function prepareAudio(samples: Float32Array, snrDb: number | null) {
  if (snrDb === null) return { clean: encodeWav(samples), noisy: null };
  const noise = new Float32Array(samples.length);
  let seed = 42;
  let signalEnergy = 0;
  let noiseEnergy = 0;
  for (let index = 0; index < samples.length; index++) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    noise[index] = (seed / 4294967296) * 2 - 1;
    signalEnergy += samples[index]! ** 2;
    noiseEnergy += noise[index]! ** 2;
  }
  if (signalEnergy < 0.000001) throw new Error('This recording is silent. Choose a clip containing speech.');
  const gain = Math.sqrt(signalEnergy / noiseEnergy) / (10 ** (snrDb / 20));
  let peak = 1;
  const mixed = samples.map((value, index) => {
    const sample = value + noise[index]! * gain;
    peak = Math.max(peak, Math.abs(sample));
    return sample;
  });
  // Equal attenuation preserves the speech level in both clips without clipping.
  return { clean: encodeWav(samples.map((value) => value / peak)), noisy: encodeWav(mixed.map((value) => value / peak)) };
}

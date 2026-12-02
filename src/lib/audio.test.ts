import { describe, expect, it } from 'vitest';
import { encodeWav, prepareAudio, wordErrorRate } from './audio';

describe('transcription comparison', () => {
  it('measures word edits instead of treating model confidence as accuracy', () => {
    expect(wordErrorRate('Hello, Copenhagen!', 'hello copenhagen')).toEqual({ errors: 0, words: 2, rate: 0 });
    expect(wordErrorRate('one two three', 'one four')).toEqual({ errors: 2, words: 3, rate: 2 / 3 });
    expect(wordErrorRate('', 'extra words')).toBeNull();
    expect(wordErrorRate('one', 'one two three')?.rate).toBe(2);
    expect(wordErrorRate('Velkommen til København', 'velkommen til københavn')?.rate).toBe(0);
  });

  it('encodes signed PCM and avoids wraparound at the limits', async () => {
    const wav = new DataView(await encodeWav(new Float32Array([-2, 0, 2])).arrayBuffer());
    expect(wav.getInt16(44, true)).toBe(-32768);
    expect(wav.getInt16(46, true)).toBe(0);
    expect(wav.getInt16(48, true)).toBe(32767);
    expect(wav.getUint32(24, true)).toBe(16000);
  });

  it('adds reproducible noise at the requested SNR while preserving equal speech levels', async () => {
    const input = Float32Array.from({ length: 16000 }, (_, index) => Math.sin(index / 10) * 0.9);
    const output = prepareAudio(input, 10);
    const repeat = prepareAudio(input, 10);
    const clean = new DataView(await output.clean.arrayBuffer());
    const noisy = new DataView(await output.noisy!.arrayBuffer());
    expect(await output.noisy!.arrayBuffer()).toEqual(await repeat.noisy!.arrayBuffer());
    let speechEnergy = 0;
    let noiseEnergy = 0;
    for (let offset = 44; offset < clean.byteLength; offset += 2) {
      const speech = clean.getInt16(offset, true);
      const mixed = noisy.getInt16(offset, true);
      speechEnergy += speech ** 2;
      noiseEnergy += (mixed - speech) ** 2;
      expect(Math.abs(mixed)).toBeLessThanOrEqual(32768);
    }
    expect(10 * Math.log10(speechEnergy / noiseEnergy)).toBeCloseTo(10, 1);
    expect(prepareAudio(input, null).noisy).toBeNull();
    expect(() => prepareAudio(new Float32Array(100), 0)).toThrow('silent');
  });
});

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, Volume2 } from 'lucide-react';
import { transcriptionOptionsSchema, type TranscriptionResult, type TranscriptionOptions } from '../../shared/contracts';
import { api } from '../lib/api';
import { decodeClip, prepareAudio, wordErrorRate } from '../lib/audio';
import { useRequest } from '../lib/hooks';
import { AudioPlayer } from '../components/AudioPlayer';
import { BehindResult, EmptyResult, ErrorNotice, Metrics, RequestState, RunButton } from '../components/DemoUi';
import { englishSample } from './VoiceDirector';

type Comparison = { clean: TranscriptionResult; noisy: TranscriptionResult | null; reference: string; snr: number | null; audio: { clean: Blob; noisy: Blob | null }; options: TranscriptionOptions; source: string };

function Transcript({ result, reference }: { result: TranscriptionResult; reference: string }) {
  const score = wordErrorRate(reference, result.text);
  return <><p className="transcript">{result.text || 'No speech was recognized in this clip.'}</p>
    {score && <div className="score"><strong>{(score.rate * 100).toFixed(1)}%</strong> word error rate <span>({score.errors} edits / {score.words} reference words)</span></div>}
    {result.phrases.length > 0 && <details><summary>Speaker segments & timing</summary>{result.phrases.map((phrase, index) => <p className="phrase" key={index}><span>{phrase.speaker === undefined ? 'Speech' : `Speaker ${phrase.speaker}`} {phrase.offsetMs === undefined ? '' : `/ ${(phrase.offsetMs / 1000).toFixed(1)} s`}</span>{phrase.text}</p>)}</details>}
    <Metrics model={result.model} latencyMs={result.latencyMs} />
  </>;
}

export function TranscriptionLab({ enabled, voiceEnabled }: { enabled: boolean; voiceEnabled: boolean }) {
  const [clip, setClip] = useState<Blob | null>(null);
  const [filename, setFilename] = useState('');
  const [reference, setReference] = useState('');
  const [snr, setSnr] = useState('10');
  const [style, setStyle] = useState<TranscriptionOptions['style']>('verbatim');
  const [diarize, setDiarize] = useState(false);
  const [keywords, setKeywords] = useState('Innovation Hub, Copenhagen, Microsoft Foundry');
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [consent, setConsent] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recordingTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);
  const request = useRequest<Comparison>();
  const sample = useRequest<Blob>();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recordingTimer.current) clearInterval(recordingTimer.current);
      if (recorder.current) { recorder.current.onstop = null; if (recorder.current.state !== 'inactive') recorder.current.stop(); }
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stop = () => { if (recorder.current?.state === 'recording') recorder.current.stop(); };
  const start = async () => {
    try {
      setStarting(true);
      setLocalError(null);
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Microphone recording requires a supported browser and HTTPS (or localhost). Upload a clip instead.');
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      const instance = new MediaRecorder(media);
      recorder.current = instance;
      const chunks: Blob[] = [];
      instance.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      instance.onstop = () => {
        media.getTracks().forEach((track) => track.stop());
        if (recordingTimer.current) clearInterval(recordingTimer.current);
        if (mounted.current) { setRecording(false); setClip(new Blob(chunks, { type: instance.mimeType })); setFilename('Your microphone recording'); setReference(''); request.reset(); }
      };
      instance.onerror = () => {
        instance.onstop = null;
        media.getTracks().forEach((track) => track.stop());
        if (recordingTimer.current) clearInterval(recordingTimer.current);
        if (mounted.current) { setRecording(false); setLocalError('Microphone recording failed. Try again or upload an audio clip.'); }
      };
      instance.start();
      setRecording(true);
      setSeconds(0);
      const started = Date.now();
      recordingTimer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 30 && instance.state === 'recording') instance.stop();
      }, 250);
    } catch (error) {
      stream.current?.getTracks().forEach((track) => track.stop());
      console.error('Recording failed:', error instanceof Error ? error.name : 'Unknown');
      setLocalError(error instanceof Error ? error.message : 'Microphone access failed.');
    } finally {
      if (mounted.current) setStarting(false);
    }
  };
  const busy = request.busy || sample.busy || recording || starting;

  return <div className="experience">
    <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      if (!clip) return;
      const options = transcriptionOptionsSchema.safeParse({ style, diarize, keywords: keywords.split(',').map((word) => word.trim()).filter(Boolean) });
      if (!options.success) { setLocalError('Use up to 20 keywords, with at most 80 characters per keyword.'); return; }
      setLocalError(null);
      void request.run(async (signal) => {
        const samples = await decodeClip(clip);
        signal.throwIfAborted();
        const selectedSnr = snr === 'none' ? null : Number(snr);
        const audio = prepareAudio(samples, selectedSnr);
        const clean = await api.transcribe(audio.clean, options.data, signal);
        const noisy = audio.noisy ? await api.transcribe(audio.noisy, options.data, signal) : null;
        return { clean, noisy, audio, reference, snr: selectedSnr, options: options.data, source: filename };
      });
    }}>
      <div className="section-heading"><span className="step-number">1</span><h2>Choose what MAI hears</h2></div>
      <label className="upload-button"><Upload size={20} /> Upload audio (30 seconds / 15 MB maximum)<input type="file" accept="audio/*,.wav,.mp3,.flac,.m4a,.webm" disabled={busy} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) {
          if (file.size > 15 * 1024 * 1024) setLocalError('Choose an audio file up to 15 MB.');
          else { setClip(file); setFilename(file.name); setReference(''); setLocalError(null); request.reset(); }
        }
        event.target.value = '';
      }} /></label>
      <p className="hint">Audio is decoded locally and converted to WAV before submission. Browser codec support varies.</p>
      <label className="checkbox"><input type="checkbox" checked={consent} disabled={recording || starting} onChange={(event) => setConsent(event.target.checked)} /> I will record only myself or people who have agreed to be recorded.</label>
      <div className="action-row"><button type="button" className={`button ${recording ? 'recording' : 'secondary'}`} disabled={!consent || request.busy || sample.busy || starting} onClick={() => recording ? stop() : void start()}>{recording ? <><Square size={18} /> Stop / {seconds}s</> : <><Mic size={18} /> {starting ? 'Waiting for microphone...' : 'Record up to 30 seconds'}</>}</button><button type="button" className="button secondary" disabled={!voiceEnabled || busy} onClick={() => void sample.run(async (signal) => (await api.voice({ text: englishSample, voice: 'en-US-Harper', style: 'neutral' }, signal)).audio, (audio) => {
        setClip(audio); setFilename('Live MAI voice sample'); setReference(englishSample); request.reset();
      })}><Volume2 size={18} /> Create a live voice sample</button></div>
      <p className="hint">The sample button makes one live Speech request; it needs the Voice Director configuration.</p>
      {clip && <div className="audio-preview"><p className="result-label">{filename}</p><AudioPlayer audio={clip} label="Selected input audio" /></div>}
      <div className="field-grid">
        <div><label htmlFor="noise-level">Background noise</label><select id="noise-level" value={snr} disabled={busy} onChange={(event) => setSnr(event.target.value)}><option value="none">None / one transcription</option><option value="20">Light / 20 dB SNR</option><option value="10">Moderate / 10 dB SNR</option><option value="0">Challenging / 0 dB SNR</option></select></div>
        <div><label htmlFor="transcript-style">Transcript style</label><select id="transcript-style" value={style} disabled={busy} onChange={(event) => setStyle(transcriptionOptionsSchema.shape.style.parse(event.target.value))}><option value="verbatim">Verbatim / preserve fillers</option><option value="clean">Clean / readable transcript</option></select></div>
      </div>
      <label className="checkbox"><input type="checkbox" checked={diarize} disabled={busy} onChange={(event) => setDiarize(event.target.checked)} /> Separate speakers</label>
      <label htmlFor="keywords">Vocabulary hints (comma-separated, up to 20)</label><input id="keywords" value={keywords} maxLength={1000} disabled={busy} onChange={(event) => setKeywords(event.target.value)} />
      <label htmlFor="reference-transcript">Optional human-verified reference transcript</label><textarea id="reference-transcript" value={reference} rows={3} maxLength={3000} disabled={busy} onChange={(event) => setReference(event.target.value)} placeholder="Paste exactly what was said to measure word error rate." />
      <p className="hint">{snr === 'none' ? 'Runs one transcription.' : 'Runs two live transcriptions: the original speech and the same speech mixed with deterministic white noise.'} Word error rate ignores case and punctuation; clean-mode edits can increase this score. It is not a model confidence score.</p>
      <ErrorNotice message={localError} />
      <RunButton busy={request.busy || sample.busy} disabled={!enabled || !clip || recording || starting}>Transcribe & compare</RunButton>
    </form>
    <BehindResult
      modelWork="MAI-Transcribe-2 recognizes speech, optionally returning speaker segments. It does not expose a reasoning narrative or call external tools."
      grounding={request.data ? [
        `Audio source: ${request.data.source}. Style: ${request.data.options.style}; speaker separation ${request.data.options.diarize ? 'on' : 'off'}.`,
        `Vocabulary hints: ${request.data.options.keywords.join(', ') || 'none'}. Hints guide recognition, not factual grounding.`,
        'The optional reference transcript is used only for local scoring. It is not sent to the model. No external knowledge base.',
      ] : ['Your selected audio and optional vocabulary hints.', 'The reference transcript is for local scoring only, not model input or external knowledge.']}
      application={request.data ? [
        'Browser audio tools decode the clip and prepare WAV audio.',
        request.data.noisy ? `Seeded white-noise mixing at ${request.data.snr} dB SNR, followed by two real transcription calls.` : 'One real transcription call without added noise.',
        request.data.reference.trim() ? 'Local edit-distance scoring compares each transcript with the supplied reference; word error rate is not model confidence.' : 'No reference supplied: word error rate is not calculated.',
      ] : ['Browser audio tools decode the clip, prepare WAV and optionally mix reproducible white noise.', 'Runs one transcription, or two for an original/noisy comparison.', 'Local word-error-rate scoring uses your optional reference; it is not model confidence.']}
    />
    <RequestState busy={request.busy} error={request.error} onCancel={request.reset} />
    <RequestState busy={sample.busy} error={sample.error} onCancel={sample.reset} />
    {request.data ? <section className="panel"><div className="section-heading"><span className="step-number">2</span><h2>Hear it. Read it. Compare it.</h2></div><div className="transcript-grid"><div><h3>Original speech</h3><AudioPlayer audio={request.data.audio.clean} label="Speech without added noise" /><Transcript result={request.data.clean} reference={request.data.reference} /></div>{request.data.noisy && request.data.audio.noisy && <div><h3>Added noise / {request.data.snr} dB SNR</h3><AudioPlayer audio={request.data.audio.noisy} label="Speech with added noise" /><Transcript result={request.data.noisy} reference={request.data.reference} /></div>}</div><p className="hint">An empty transcript is an observed result, not a successful recognition. This short demonstration is not a benchmark.</p></section> : !request.busy && <EmptyResult icon={<Mic size={38} strokeWidth={1.2} />} title="What can AI hear?">Try a Danish or English sentence. Then give the model a little background noise to work through.</EmptyResult>}
  </div>;
}

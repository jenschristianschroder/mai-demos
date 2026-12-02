import { useState } from 'react';
import { AudioLines, Bookmark, Trash2 } from 'lucide-react';
import { voiceRequestSchema, voices, type VoiceRequest } from '../../shared/contracts';
import { api } from '../lib/api';
import { useRequest } from '../lib/hooks';
import { AudioPlayer } from '../components/AudioPlayer';
import { BehindResult, EmptyResult, Metrics, RequestState, RunButton } from '../components/DemoUi';

export const englishSample = 'Welcome to the Innovation Hub Copenhagen. A small idea can become something extraordinary. Let us explore what we can create together.';
const samples: Record<string, string> = {
  'en-US': englishSample,
  'da-DK': 'Velkommen til Innovation Hub Copenhagen. En lille idé kan blive til noget helt særligt. Lad os udforske, hvad vi kan skabe sammen.',
  'de-DE': 'Willkommen im Innovation Hub Copenhagen. Aus einer kleinen Idee kann etwas Besonderes werden. Entdecken wir gemeinsam, was wir erschaffen können.',
};
type Take = { audio: Blob; latencyMs: number; voice: string; style: string; text: string };

export function VoiceDirector({ enabled, model }: { enabled: boolean; model: string }) {
  const [text, setText] = useState(englishSample);
  const [voice, setVoice] = useState<VoiceRequest['voice']>('en-US-Harper');
  const [style, setStyle] = useState<VoiceRequest['style']>('neutral');
  const [takes, setTakes] = useState<Take[]>([]);
  const request = useRequest<Take>();
  const selected = voices.find((entry) => entry.id === voice)!;
  return <div className="experience">
    <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const input = voiceRequestSchema.parse({ text, voice, style });
      void request.run(async (signal) => ({ ...await api.voice(input, signal), ...input }));
    }}>
      <div className="section-heading"><span className="step-number">1</span><h2>Give your words a voice</h2></div>
      <div className="field-grid">
        <div><label htmlFor="voice-name">Voice & language</label><select id="voice-name" value={voice} disabled={request.busy} onChange={(event) => {
          const next = voices.find((entry) => entry.id === event.target.value)!;
          setVoice(next.id); setStyle('neutral'); setText(samples[next.locale]!);
        }}>{voices.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></div>
        <div><label htmlFor="voice-style">Delivery</label><select id="voice-style" value={style} disabled={request.busy} onChange={(event) => setStyle(voiceRequestSchema.shape.style.parse(event.target.value))}>{selected.styles.map((entry) => <option key={entry} value={entry}>{entry === 'softvoice' ? 'Soft voice' : entry.charAt(0).toUpperCase() + entry.slice(1)}</option>)}</select></div>
      </div>
      <label htmlFor="voice-script">Your script</label><textarea id="voice-script" rows={5} value={text} maxLength={1000} required disabled={request.busy} onChange={(event) => setText(event.target.value)} />
      <div className="inline-meta"><span>{text.length} / 1000 characters</span><button className="text-button" type="button" disabled={request.busy} onClick={() => setText(samples[selected.locale]!)}>Load sample script</button></div>
      <p className="hint">Licensed preset voices only. No voice cloning. Switching languages loads a translated sample; custom text is not automatically translated.</p>
      <RunButton busy={request.busy} disabled={!enabled || !text.trim()}>Create a take</RunButton>
    </form>
    <BehindResult
      modelWork="MAI-Voice synthesizes your script using the selected preset voice and delivery. It is not a conversational agent: no model-selected tools, factual research or reasoning trace."
      grounding={request.data ? [`Script used: ${request.data.text}`, `Voice: ${request.data.voice} / delivery: ${request.data.style}`, 'Your script is the content source, not a fact-checked knowledge base.'] : ['Your script, preset voice, language and delivery style.', 'No external sources or retrieval.']}
      application={['The server escapes script text and builds SSML with the selected voice and style.', 'One live Speech synthesis request returns MP3 audio.', 'Playback and kept-take comparisons happen in the browser, not through model tool calls.']}
    />
    <RequestState busy={request.busy} error={request.error} onCancel={request.reset} />
    {request.data && <section className="panel">
      <div className="section-heading"><span className="step-number">2</span><h2>Hear the delivery</h2></div>
      <p className="result-label">{request.data.voice} / {request.data.style}</p>
      <AudioPlayer audio={request.data.audio} label="Latest generated voice take" />
      <button className="button secondary" type="button" disabled={takes.length >= 3} onClick={() => { setTakes((current) => [...current, request.data!]); request.reset(); }}><Bookmark size={18} /> Keep this take to compare ({takes.length}/3)</button>
      <Metrics model={model} latencyMs={request.data.latencyMs} />
    </section>}
    {takes.length > 0 && <section className="panel"><div className="section-heading"><h2>Compare your takes</h2><button className="text-button" type="button" onClick={() => setTakes([])}><Trash2 size={16} /> Clear takes</button></div><p className="hint">For a fair comparison, keep the same script and change only the delivery.</p><div className="takes-grid">{takes.map((take, index) => <div className="take" key={index}><span className="eyebrow">Take {index + 1}</span><h3>{take.style}</h3><p>{take.voice}</p><AudioPlayer audio={take.audio} label={`Saved take ${index + 1}`} /><details><summary>Script used</summary><p>{take.text}</p></details></div>)}</div></section>}
    {!request.data && !request.busy && takes.length === 0 && <EmptyResult icon={<AudioLines size={40} strokeWidth={1.2} />} title="The words are only the beginning">Create a take, keep it, then try another delivery to hear the difference.</EmptyResult>}
  </div>;
}

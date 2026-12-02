import { useRef, useState } from 'react';
import { ImagePlus, Upload, ArrowRight, Download, WandSparkles } from 'lucide-react';
import type { ImageResult, ImageRequest } from '../../shared/contracts';
import { api } from '../lib/api';
import { useRequest } from '../lib/hooks';
import { BehindResult, EmptyResult, ErrorNotice, Metrics, RequestState, RunButton } from '../components/DemoUi';

const concepts = [
  'A Scandinavian waterfront at golden hour, colourful townhouses, bicycles and calm reflections. Editorial architectural photography, no people, no text.',
  'A minimalist reusable water bottle in a Nordic design showroom. Soft daylight, natural materials and a clean product composition. No logos or text.',
  'A welcoming innovation space in Copenhagen with interactive exhibits, natural light and sustainable materials. Architectural visualization, no people.',
];
const edits = ['Change the scene to a snowy winter morning. Preserve the composition.', 'Use a warm evening setting. Preserve the main subject and layout.', 'Make the main product matte blue. Keep everything else unchanged.'];
type ImageRun = ImageResult & { input: { prompt: string; format: string; reference: string | null } };

async function fileBase64(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PNG or JPEG up to 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function sampleImage(path: string) {
  const image = new Image();
  image.src = path;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot prepare sample images.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1]!;
}

export function CreativeStudio({ enabled }: { enabled: boolean }) {
  const [prompt, setPrompt] = useState(concepts[0]!);
  const [reference, setReference] = useState<string | null>(null);
  const [referenceLabel, setReferenceLabel] = useState('');
  const [format, setFormat] = useState<ImageRequest['format']>('square');
  const [localError, setLocalError] = useState<string | null>(null);
  const loadSequence = useRef(0);
  const request = useRequest<ImageRun>();
  const referenceUrl = reference ? `data:${reference.startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${reference}` : null;
  const resultUrl = request.data ? `data:image/png;base64,${request.data.imageBase64}` : null;

  const load = async (work: () => Promise<string>, label: string) => {
    const sequence = ++loadSequence.current;
    try {
      setLocalError(null);
      const data = await work();
      if (sequence !== loadSequence.current) return;
      request.reset();
      setReference(data);
      setReferenceLabel(label);
      setPrompt(edits[0]!);
    } catch (error) {
      console.error('Image preparation failed:', error instanceof Error ? error.name : 'Unknown');
      if (sequence === loadSequence.current) setLocalError(error instanceof Error ? error.message : 'Could not load this image.');
    }
  };

  return <div className="experience">
    <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const input = { prompt, format, reference: reference ? referenceLabel : null };
      void request.run(async (signal) => ({
        ...await api.image({ prompt, format, ...(reference ? { imageBase64: reference } : {}) }, signal), input,
      }));
    }}>
      <div className="section-heading"><span className="step-number">1</span><h2>{reference ? 'Direct the next edit' : 'Start with an idea'}</h2></div>
      <div className="chip-row">{(reference ? edits : concepts).map((text, index) => <button type="button" className={`chip ${prompt === text ? 'selected' : ''}`} key={text} disabled={request.busy} onClick={() => setPrompt(text)}>{reference ? ['Winter', 'Evening', 'Change colour'][index] : ['Copenhagen', 'Product design', 'Innovation space'][index]}</button>)}</div>
      <label htmlFor="image-prompt">Your creative direction</label>
      <textarea id="image-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={1200} minLength={5} rows={4} required disabled={request.busy} />
      {!reference && <><label htmlFor="image-format">Format</label><select id="image-format" value={format} onChange={(event) => setFormat(event.target.value as ImageRequest['format'])} disabled={request.busy}><option value="square">Square / 1024 x 1024</option><option value="landscape">Landscape / 1536 x 1024</option><option value="portrait">Portrait / 1024 x 1536</option></select></>}
      <div className="input-divider"><span>or work with an existing image</span></div>
      <div className="chip-row">
        <button className="button secondary" type="button" disabled={request.busy} onClick={() => void load(() => sampleImage('/samples/harbour.svg'), 'Original harbour illustration')}><ImagePlus size={18} /> Harbour sample</button>
        <button className="button secondary" type="button" disabled={request.busy} onClick={() => void load(() => sampleImage('/samples/product.svg'), 'Original product illustration')}><ImagePlus size={18} /> Product sample</button>
      </div>
      <label className="upload-button"><Upload size={18} /> Upload your own PNG or JPEG<input type="file" accept="image/png,image/jpeg" disabled={request.busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void load(() => fileBase64(file), file.name); event.target.value = ''; }} /></label>
      {reference && <div className="inline-meta"><span>{referenceLabel}. Edits retain the input composition.</span><button className="text-button" type="button" disabled={request.busy} onClick={() => { loadSequence.current++; setReference(null); request.reset(); setPrompt(concepts[0]!); }}>Start fresh</button></div>}
      {referenceUrl && !resultUrl && <figure className="reference-preview"><img src={referenceUrl} alt="Selected reference for the next image edit" /><figcaption>Reference / {referenceLabel}</figcaption></figure>}
      <p className="hint">Use only images you have permission to share. Samples are original illustrations, not photographs.</p>
      <ErrorNotice message={localError} />
      <RunButton busy={request.busy} disabled={!enabled || prompt.trim().length < 5}>{reference ? 'Make the edit' : 'Generate an image'}</RunButton>
    </form>
    <BehindResult
      modelWork="MAI-Image-2.7 generates an image from your direction, or edits the supplied image. The image API does not expose a reasoning narrative or model-selected tool calls."
      grounding={request.data ? [
        `Direction used: ${request.data.input.prompt}`,
        request.data.input.reference ? `Visual reference used: ${request.data.input.reference}` : `No visual reference. Requested format: ${request.data.input.format}.`,
        'No web search or external knowledge base; an input image is a visual reference, not factual verification.',
      ] : ['Your prompt and, for editing, the selected image.', 'No web search or external knowledge base.']}
      application={['Samples are rasterized in your browser; uploaded inputs are checked for PNG/JPEG format and size.', 'One live image generation or editing request per run.', 'The returned image is displayed without automatic visual or factual verification.']}
    />
    <RequestState busy={request.busy} onCancel={request.reset} error={request.error} />
    {resultUrl && request.data ? <section className="panel">
      <div className="section-heading"><span className="step-number">2</span><h2>{reference ? 'See what changed' : 'Your idea, visualized'}</h2></div>
      <div className={referenceUrl ? 'image-comparison' : 'single-image'}>
        {referenceUrl && <figure><img src={referenceUrl} alt="Reference before the requested edit" /><figcaption>Before</figcaption></figure>}
        <figure><img src={resultUrl} alt="AI-generated result of your creative direction" /><figcaption>{reference ? 'After / AI-generated' : 'AI-generated image'}</figcaption></figure>
      </div>
      <div className="action-row"><button type="button" className="button secondary" onClick={() => { setReference(request.data!.imageBase64); setReferenceLabel('Previous MAI result'); request.reset(); setPrompt(edits[0]!); }}>Use for the next edit <ArrowRight size={18} /></button><a className="button secondary" href={resultUrl} download="mai-creative-studio.png"><Download size={18} /> Save image</a></div>
      <Metrics model={request.data.model} latencyMs={request.data.latencyMs} />
    </section> : !request.busy && <EmptyResult icon={<WandSparkles size={38} strokeWidth={1.2} />} title="A new perspective starts here">Generate an image or choose a sample to explore controlled editing.</EmptyResult>}
  </div>;
}

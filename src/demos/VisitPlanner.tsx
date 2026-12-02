import { useState } from 'react';
import { Check, Route, Clock3, Accessibility, Users, LoaderCircle, Wrench, AlertCircle } from 'lucide-react';
import { planRequestSchema, stations, topics, type PlanRequest, type PlanResult, type PlanStep } from '../../shared/contracts';
import { api } from '../lib/api';
import { useRequest } from '../lib/hooks';
import { BehindResult, EmptyResult, Metrics, RequestState, RunButton } from '../components/DemoUi';

function Itinerary({ plan, label }: { plan: PlanResult; label: string }) {
  return <div className="itinerary"><span className="eyebrow">{label}</span><h3 className="decision-heading">Model decision summary</h3><p>{plan.summary}</p><ol>{plan.stops.map((stop) => {
    const station = stations.find((entry) => entry.id === stop.stationId)!;
    return <li key={stop.stationId}><span className="time-range">{stop.startMinute}-{stop.startMinute + station.duration}<small>minutes</small></span><div><h3>{station.name}</h3><p><strong>Why this stop: </strong>{stop.reason}</p><span className="hint">Catalog [{station.id}] / {station.duration} min / up to {station.capacity} visitors{station.accessible ? ' / step-free' : ''}</span></div></li>;
  })}</ol><p className="hint">Independent application checks, not model self-certification:</p><div className="validation-checks">{plan.checks.map((check) => <span key={check}><Check size={16} />{check}</span>)}</div><Metrics model={plan.model} latencyMs={plan.latencyMs} /></div>;
}

export function VisitPlanner({ enabled }: { enabled: boolean }) {
  const [minutes, setMinutes] = useState(60);
  const [groupSize, setGroupSize] = useState(4);
  const [accessible, setAccessible] = useState(false);
  const [interests, setInterests] = useState<PlanRequest['interests']>(['Creativity', 'Agents']);
  const [closed, setClosed] = useState('');
  const [previous, setPrevious] = useState<PlanResult | null>(null);
  const [trace, setTrace] = useState<PlanStep[]>([]);
  const [grounding, setGrounding] = useState<PlanResult['grounding']>([]);
  const request = useRequest<PlanResult>();
  const reset = () => { request.reset(); setTrace([]); setGrounding([]); };
  return <div className="experience">
    <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const before = request.data;
      const input = planRequestSchema.parse({
        minutes, groupSize, accessible, interests,
        ...(closed ? { closedStation: closed } : {}),
        ...(before ? { previousStops: before.stops.map((stop) => stop.stationId) } : {}),
      });
      if (before) setPrevious(before);
      setTrace([]);
      setGrounding([]);
      void request.run((signal) => api.plan(input, signal, (event) => {
        if (signal.aborted) return;
        if (event.type === 'grounding') setGrounding(event.stations);
        else setTrace((current) => [...current.filter((step) => step.id !== event.step.id), event.step].sort((a, b) => a.id - b.id));
      }));
    }}>
      <div className="section-heading"><span className="step-number">1</span><h2>Make the visit yours</h2></div>
      <p className="hint">An illustrative station catalog, not the real Hub booking system. All durations and capacities are fictional.</p>
      <div className="field-grid"><div><label htmlFor="visit-time"><Clock3 size={16} /> Available time</label><select id="visit-time" value={minutes} disabled={request.busy} onChange={(event) => setMinutes(Number(event.target.value))}>{[30, 45, 60, 90].map((value) => <option key={value} value={value}>{value} minutes</option>)}</select></div><div><label htmlFor="group-size"><Users size={16} /> Visitors</label><select id="group-size" value={groupSize} disabled={request.busy} onChange={(event) => setGroupSize(Number(event.target.value))}>{[2, 4, 6, 8, 12, 16].map((value) => <option key={value} value={value}>{value} people</option>)}</select></div></div>
      <label>What would you like to explore?</label><div className="chip-row">{topics.map((topic) => <button type="button" key={topic} className={`chip ${interests.includes(topic) ? 'selected' : ''}`} aria-pressed={interests.includes(topic)} disabled={request.busy} onClick={() => setInterests((current) => current.includes(topic) ? current.filter((entry) => entry !== topic) : [...current, topic])}>{topic}</button>)}</div>
      <label className="checkbox"><input type="checkbox" checked={accessible} disabled={request.busy} onChange={(event) => setAccessible(event.target.checked)} /><Accessibility size={19} /> Step-free access at every stop</label>
      <label htmlFor="closed-station">Introduce a change: unavailable station</label><select id="closed-station" value={closed} disabled={request.busy} onChange={(event) => setClosed(event.target.value)}><option value="">All stations available</option>{stations.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}</select>
      <p className="hint">After the first plan, close a station or shorten the visit and replan. The app independently checks capacity, accessibility, timing and two-minute transfers.</p>
      <RunButton busy={request.busy} disabled={!enabled || !interests.length}>{request.data || previous ? 'Replan the visit' : 'Plan the visit'}</RunButton>
    </form>
    <BehindResult
      modelWork="MAI-Thinking-1 uses function calling to retrieve station facts and propose a schedule with short decision explanations. The application requires these tools; the model supplies the proposed itinerary."
      grounding={['Fictional local station catalog: duration, capacity, step-free access and topic.', 'Your time, group size, interests, accessibility needs and station closure.', 'No internet search, external knowledge base or live booking data.']}
      application={['get_station_catalog returns the source records to the model.', 'validate_visit_plan independently checks each proposed itinerary.', 'Rejected drafts are returned to the model for correction, up to three drafts.']}
    >
      <h3 className="decision-heading">Live execution</h3>
      {trace.length ? <ol className="activity-list" aria-label="Planning activity">{trace.map((step) => <li key={step.id} className={step.status === 'rejected' ? 'activity-rejected' : ''}>
        {step.status === 'running' && request.busy ? <LoaderCircle size={18} className="spin" /> : step.status === 'rejected' || step.status === 'running' ? <AlertCircle size={18} /> : step.kind === 'tool' ? <Wrench size={18} /> : <Check size={18} />}
        <div className="activity-content"><span className="eyebrow">{step.kind === 'model' ? 'Model request' : step.kind === 'tool' ? 'Actual function tool' : 'Application input'} / {step.status === 'running' && !request.busy ? 'Interrupted' : step.status}</span><h4>{step.title}</h4><p>{step.detail}</p>
          {step.input && <details><summary>Inspect tool input & output</summary><span className="eyebrow">Validated function arguments / public draft</span><pre className="code-block">{step.input}</pre>{step.output && <><span className="eyebrow">Application tool result</span><pre className="code-block">{step.output}</pre></>}</details>}
        </div>
        <span className="activity-time">{(step.elapsedMs / 1000).toFixed(1)} s</span>
      </li>)}</ol> : <p className="hint">Run a plan to see real model requests, tool calls and validation outcomes as they happen.</p>}
      <span className="sr-only" role="status">{trace.at(-1)?.title}{request.busy ? ' / in progress' : request.error ? ' / failed' : request.data ? ' / complete' : ''}</span>
      {grounding.length > 0 && <details open><summary>Knowledge used / {grounding.length} source records from get_station_catalog</summary>
        <div className="source-grid">{grounding.map((station) => <div className="source-record" key={station.id}><span className="eyebrow">[{station.id}] / {station.topic}</span><h4>{station.name}</h4><p>{station.duration} minutes / capacity {station.capacity}<br />{station.accessible ? 'Step-free' : 'Not step-free'}</p></div>)}</div>
        <p className="hint">These are the exact local records returned by the tool, not verified real-world station availability. The itinerary cites the source ID for every stop.</p>
      </details>}
    </BehindResult>
    <RequestState busy={request.busy} error={request.error} onCancel={reset} />
    {(request.data || previous) ? <section className="panel"><div className="section-heading"><span className="step-number">2</span><h2>A plan that respects the constraints</h2></div><div className={previous && request.data ? 'itinerary-grid' : ''}>{previous && <Itinerary plan={previous} label="Previous plan / previous constraints" />}{request.data && <Itinerary plan={request.data} label={previous ? 'Replanned visit' : 'Your visit'} />}</div></section> : !request.busy && <EmptyResult icon={<Route size={38} strokeWidth={1.2} />} title="Give your visit a direction">Choose your interests and constraints. The model proposes a schedule; the application checks it.</EmptyResult>}
  </div>;
}

import { useState } from 'react';
import { Check, Route, Clock3, Accessibility, Users } from 'lucide-react';
import { planRequestSchema, stations, topics, type PlanRequest, type PlanResult } from '../../shared/contracts';
import { api } from '../lib/api';
import { useRequest } from '../lib/hooks';
import { EmptyResult, Metrics, RequestState, RunButton } from '../components/DemoUi';

function Itinerary({ plan, label }: { plan: PlanResult; label: string }) {
  return <div className="itinerary"><span className="eyebrow">{label}</span><p>{plan.summary}</p><ol>{plan.stops.map((stop) => {
    const station = stations.find((entry) => entry.id === stop.stationId)!;
    return <li key={stop.stationId}><span className="time-range">{stop.startMinute}-{stop.startMinute + station.duration}<small>minutes</small></span><div><h3>{station.name}</h3><p>{stop.reason}</p><span className="hint">{station.duration} min / up to {station.capacity} visitors{station.accessible ? ' / step-free' : ''}</span></div></li>;
  })}</ol><div className="validation-checks">{plan.checks.map((check) => <span key={check}><Check size={16} />{check}</span>)}</div><Metrics model={plan.model} latencyMs={plan.latencyMs} /></div>;
}

export function VisitPlanner({ enabled }: { enabled: boolean }) {
  const [minutes, setMinutes] = useState(60);
  const [groupSize, setGroupSize] = useState(4);
  const [accessible, setAccessible] = useState(false);
  const [interests, setInterests] = useState<PlanRequest['interests']>(['Creativity', 'Agents']);
  const [closed, setClosed] = useState('');
  const [previous, setPrevious] = useState<PlanResult | null>(null);
  const request = useRequest<PlanResult>();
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
      void request.run((signal) => api.plan(input, signal));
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
    <RequestState busy={request.busy} error={request.error} onCancel={request.reset} />
    {(request.data || previous) ? <section className="panel"><div className="section-heading"><span className="step-number">2</span><h2>A plan that respects the constraints</h2></div><div className={previous && request.data ? 'itinerary-grid' : ''}>{previous && <Itinerary plan={previous} label="Previous plan / previous constraints" />}{request.data && <Itinerary plan={request.data} label={previous ? 'Replanned visit' : 'Your visit'} />}</div></section> : !request.busy && <EmptyResult icon={<Route size={38} strokeWidth={1.2} />} title="Give your visit a direction">Choose your interests and constraints. The model proposes a schedule; the application checks it.</EmptyResult>}
  </div>;
}

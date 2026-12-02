import { LoaderCircle, AlertCircle, ArrowRight, Check } from 'lucide-react';
import type { ReactNode } from 'react';

export function ErrorNotice({ message }: { message: string | null | undefined }) {
  return message ? <div className="notice error" role="alert"><AlertCircle size={20} /><span>{message}</span></div> : null;
}

export function RunButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return <button className="button primary" disabled={disabled || busy} type="submit">
    {busy ? <><LoaderCircle size={20} className="spin" /> Working with MAI...</> : <>{children}<ArrowRight size={20} /></>}
  </button>;
}

export function RequestState({ busy, onCancel, error }: { busy: boolean; onCancel: () => void; error: string | null }) {
  return <>
    {busy && <div className="notice" role="status"><LoaderCircle size={20} className="spin" /><span>Calling the live model. This can take a minute or two.</span><button type="button" className="text-button" onClick={onCancel}>Cancel</button></div>}
    <ErrorNotice message={error} />
  </>;
}

export function EmptyResult({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <div className="empty-result">{icon}<h3>{title}</h3><p>{children}</p><span className="eyebrow">Real model results. No simulated answers.</span></div>;
}

export function Metrics({ model, latencyMs }: { model: string; latencyMs: number }) {
  return <div className="metrics"><span><Check size={14} /> Live result</span><span>{model}</span><span>{(latencyMs / 1000).toFixed(1)} s</span></div>;
}

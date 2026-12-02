import { useState } from 'react';
import { Check, CodeXml, ShieldCheck, X } from 'lucide-react';
import { challenges, codeRequestSchema, type CodeRequest, type CodeResult } from '../../shared/contracts';
import { api } from '../lib/api';
import { useRequest } from '../lib/hooks';
import { EmptyResult, Metrics, RequestState, RunButton } from '../components/DemoUi';

function TestList({ results }: { results: CodeResult['before'] }) {
  return <ul className="test-list">{results.map((result) => <li key={result.name} className={result.passed ? 'test-pass' : 'test-fail'}>{result.passed ? <Check size={18} /> : <X size={18} />}<div><strong>{result.name}</strong><p>Expected {result.expected} / {result.error ?? `received ${result.actual ?? 'a non-finite or non-numeric result'}`}</p></div><span>{result.passed ? 'Pass' : 'Fail'}</span></li>)}</ul>;
}

export function FixTheBug({ enabled }: { enabled: boolean }) {
  const [id, setId] = useState<CodeRequest['challenge']>('basket');
  const request = useRequest<CodeResult>();
  const challenge = challenges.find((entry) => entry.id === id)!;
  return <div className="experience">
    <form className="panel" onSubmit={(event) => { event.preventDefault(); void request.run((signal) => api.code({ challenge: id }, signal)); }}>
      <div className="section-heading"><span className="step-number">1</span><h2>Find the small thing that went wrong</h2></div>
      <div className="chip-row">{challenges.map((entry) => <button type="button" key={entry.id} className={`chip ${entry.id === id ? 'selected' : ''}`} disabled={request.busy} onClick={() => { setId(codeRequestSchema.shape.challenge.parse(entry.id)); request.reset(); }}>{entry.name}</button>)}</div>
      <p>{challenge.description}</p><pre className="code-block"><code>{challenge.source}</code></pre>
      <details><summary>What the tests will check</summary><ul className="plain-list">{challenge.tests.map((test) => <li key={test.name}><strong>{test.name}</strong>: {JSON.stringify(test.input)} → {test.expected}</li>)}</ul></details>
      <div className="notice"><ShieldCheck size={22} /><p>Original and generated code run in disposable Linux containers with no network, no host mounts, a read-only filesystem and resource limits. Code is never run on the web server host.</p></div>
      <RunButton busy={request.busy} disabled={!enabled}>Ask MAI to fix & test</RunButton>
    </form>
    <RequestState busy={request.busy} error={request.error} onCancel={request.reset} />
    {request.data ? <section className="panel">
      <div className="section-heading"><span className="step-number">2</span><h2>{request.data.after.every((result) => result.passed) ? 'A fix with observable results' : 'A proposed fix that still needs work'}</h2></div>
      <p>{request.data.explanation}</p><div className="code-comparison"><div><h3>Before</h3><pre className="code-block"><code>{challenge.source}</code></pre><TestList results={request.data.before} /></div><div><h3>MAI&apos;s proposed fix</h3><pre className="code-block"><code>{request.data.source}</code></pre><TestList results={request.data.after} /></div></div>
      <p className="hint">Passing these focused tests is evidence for this example, not proof of correctness or security. No changes are made to any repository.</p>
      <Metrics model={request.data.model} latencyMs={request.data.latencyMs} />
    </section> : !request.busy && <EmptyResult icon={<CodeXml size={38} strokeWidth={1.2} />} title="Don’t just trust the fix. Test it.">Follow a tiny function from a failing test to a proposed repair and a fresh test run.</EmptyResult>}
  </div>;
}

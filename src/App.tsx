import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, RotateCcw, Home, Settings2, X } from 'lucide-react';
import { demoIdSchema, type Capabilities } from '../shared/contracts';
import { demos } from './catalog';
import { api } from './lib/api';
import { ErrorNotice } from './components/DemoUi';
import { CreativeStudio } from './demos/CreativeStudio';
import { VoiceDirector } from './demos/VoiceDirector';
import { TranscriptionLab } from './demos/TranscriptionLab';
import { VisitPlanner } from './demos/VisitPlanner';
import { FixTheBug } from './demos/FixTheBug';

function Landing({ capabilities }: { capabilities: Capabilities | null }) {
  return <main className="landing">
    <div className="hero-heading">
      <div className="eyebrow"><span className="small-rule" /> Microsoft AI models</div>
      <h1>Meet the models.<br /><span>Explore the possibilities.</span></h1>
      <p>Make something. Hear the difference. Change the plan.<br className="desktop-break" /> Discover what Microsoft AI can do, one experience at a time.</p>
    </div>
    <div className="demo-grid">
      {demos.map((demo) => <Link className="demo-card" key={demo.id} to={`/demo/${demo.id}`}>
        <div className="card-top"><demo.icon size={28} strokeWidth={1.4} /><span className="card-number">{demo.number}</span></div>
        <div className="eyebrow">{demo.category}</div>
        <h2>{demo.title}</h2><p>{demo.tagline}</p>
        <div className="card-bottom"><span className="model-name">{demo.model}</span><ArrowRight size={22} /></div>
        {capabilities && !capabilities.demos[demo.id].configured && <span className="setup-label">Explore the interface / setup needed for live runs</span>}
      </Link>)}
      <div className="collection-note"><span className="large-mai">MAI</span><h2>Built by Microsoft.<br />Experienced by you.</h2><p>Five ways to explore creativity, speech, reasoning and code.</p><span className="eyebrow">Powered by Microsoft Foundry</span></div>
    </div>
    <p className="privacy-note">Your inputs are sent to Azure only when you run a demo. This application does not persist visitor content. Reset or inactivity clears the current session.</p>
  </main>;
}

function DemoPage({ capabilities }: { capabilities: Capabilities | null }) {
  const { id } = useParams();
  const parsed = demoIdSchema.safeParse(id);
  if (!parsed.success) return <Navigate to="/" replace />;
  const demo = demos.find((entry) => entry.id === parsed.data)!;
  const capability = capabilities?.demos[demo.id];
  const enabled = capability?.configured ?? false;
  return <main className="demo-page">
    <Link className="back-link" to="/"><ArrowLeft size={18} /> All experiences</Link>
    <div className="demo-heading">
      <div className="demo-heading-icon"><demo.icon size={32} strokeWidth={1.4} /></div>
      <div><div className="eyebrow">{demo.category} <span className="separator">/</span> {demo.model}</div><h1>{demo.title}</h1></div>
      <span className="pill">{demo.status}</span>
    </div>
    <p className="demo-description">{demo.description}</p>
    {!enabled && <div className="notice setup"><Settings2 size={20} /><div><strong>{capabilities ? 'Live model setup needed' : 'Checking the server connection...'}</strong><p>{capability ? `Operator: configure ${capability.missing.join(', ')} in the server environment. You can explore the controls now; model results are never simulated.` : 'Model actions are unavailable until the server configuration can be checked.'}</p></div></div>}
    {demo.id === 'creative' && <CreativeStudio enabled={enabled} />}
    {demo.id === 'voice' && <VoiceDirector enabled={enabled} model={capability?.model ?? demo.model} />}
    {demo.id === 'transcribe' && <TranscriptionLab enabled={enabled} voiceEnabled={capabilities?.demos.voice.configured ?? false} />}
    {demo.id === 'planner' && <VisitPlanner enabled={enabled} />}
    {demo.id === 'code' && <FixTheBug enabled={enabled} />}
    <div className="takeaway"><span className="eyebrow">Where this could take you</span><p>{demo.takeaway}</p></div>
  </main>;
}

function Shell() {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const [warning, setWarning] = useState<{ path: string; seconds: number } | null>(null);
  const lastActivity = useRef(0);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    api.capabilities(controller.signal).then(setCapabilities).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        console.error('Capabilities unavailable:', error instanceof Error ? error.name : 'Unknown');
        setConnectionError('Cannot reach the demo server. Live model actions are disabled. Start the API server and reload this page.');
      }
    });
    return () => controller.abort();
  }, []);

  const reset = useCallback((home: boolean) => {
    lastActivity.current = Date.now();
    setWarning(null);
    setSession((value) => value + 1);
    if (home) navigate('/', { replace: true });
  }, [navigate]);

  useEffect(() => {
    lastActivity.current = Date.now();
  }, [location.pathname]);

  useEffect(() => {
    const activity = () => { lastActivity.current = Date.now(); setWarning(null); };
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((event) => window.addEventListener(event, activity, { passive: true }));
    const tick = setInterval(() => {
      if (location.pathname === '/') return;
      const left = Math.ceil((capabilities?.idleTimeoutSeconds ?? 120) - (Date.now() - lastActivity.current) / 1000);
      if (left <= 0) reset(true);
      else if (left <= 20) setWarning({ path: location.pathname, seconds: left });
    }, 1000);
    return () => {
      clearInterval(tick);
      events.forEach((event) => window.removeEventListener(event, activity));
    };
  }, [capabilities?.idleTimeoutSeconds, location.pathname, reset]);

  return <div className="app-shell">
    <header className="site-header">
      <Link to="/" className="brand" aria-label="Microsoft AI demos home"><img src="/microsoft.png" alt="Microsoft" /><span className="brand-divider" /><span>Innovation Hub <strong>Copenhagen</strong></span></Link>
      <nav aria-label="Session controls">
        {location.pathname !== '/' && <><button className="icon-button" aria-label="Reset this experience" onClick={() => reset(false)}><RotateCcw size={18} /><span>Reset</span></button><button className="icon-button" aria-label="Home / end this session" onClick={() => reset(true)}><Home size={18} /><span>Home</span></button></>}
        <span className="header-label">AI experiences</span>
      </nav>
    </header>
    {connectionError && <div className="connection-error"><ErrorNotice message={connectionError} /></div>}
    <Routes key={session}>
      <Route path="/" element={<Landing capabilities={capabilities} />} />
      <Route path="/demo/:id" element={<DemoPage capabilities={capabilities} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    {warning?.path === location.pathname && <div className="idle-warning" role="alert"><span>This session resets in {warning.seconds} seconds.</span><button className="button primary" onClick={() => { lastActivity.current = Date.now(); setWarning(null); }}>Keep exploring</button><button className="icon-button" aria-label="End session now" onClick={() => reset(true)}><X size={20} /></button></div>}
    <footer className="site-footer"><span>Microsoft Innovation Hub Copenhagen</span><span>Explore. Experiment. Imagine.</span></footer>
  </div>;
}

export default function App() {
  return <BrowserRouter><Shell /></BrowserRouter>;
}

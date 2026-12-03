import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAudit, getEvents, getHealth, getInfo, setMode, getScenarios, getState, postKill, postReset, postUnrevoke, runScenario, stepScenario, verifyAudit } from "./lib/api.js";
import { announce, deriveGaps, deriveTokens, pathFor } from "./lib/derive.js";
import { plural } from "./lib/format.js";
import AuditPanel from "./components/AuditPanel.jsx";
import BlastRadius from "./components/BlastRadius.jsx";
import Feed from "./components/Feed.jsx";
import Flow from "./components/Flow.jsx";
import GapTimeline from "./components/GapTimeline.jsx";
import Gauges from "./components/Gauges.jsx";
import KillPanel from "./components/KillPanel.jsx";
import { ModelBadge } from "./components/Badges.jsx";
import RunObs from "./components/RunObs.jsx";
import Story from "./components/Story.jsx";
import TalkTrack from "./components/TalkTrack.jsx";
import HelpPanel from "./components/HelpPanel.jsx";
import { HELP_SECTIONS } from "./helpContent";
import Tokens from "./components/Tokens.jsx";
import { applyFontSize } from "./top-menu/TopMenu";
import CompactTopMenu from "./components/CompactTopMenu.jsx";
import HelpFab from "./components/HelpFab.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import ReturnLink from "./return-link/ReturnLink.jsx";
import { readReturnContext } from "./return-link/returnTargets.js";
import { scenarioFor } from "./handoffMap.js";
import ModeModal from "./mode-modal/ModeModal.jsx";

// The Real-or-mock modal replaced the HOSTED SIMULATION banner (and says Mock on a local build too). Hosted is Mock only, so it is a Mock line, not a mode.
// Nothing shows (mode={null}) until /api/info (the mode) and the state call (hosted or local) have both answered: a hosted build must never open on the local line.
// Real is never available in a normal build (the server reports it only through a test seam), so its line says what stays true.
const MODE_LINES = {
  mock: "Everything here is a mock: a scripted agent, a stub token service and a mock gateway. No tenant, no real model, nothing leaves 127.0.0.1, and every number is invented.",
  hosted: "Hosted simulation: this is a mock on a shared demo host. No tenant, no real model and no real agent is involved, and every number is invented.",
  real: "Real is not available in this build: the lab is mock only by design and has no real server to call, so everything here is still a mock and every number is invented.",
};

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const initialTheme = () => {
  const t = safe(() => localStorage.getItem("ks-theme"), null);
  return ["auto", "light", "dark"].includes(t) ? t : "auto";
};
export const POLL_MS = 1500;
export const BASE_MS = 1400;
const SPEEDS = [["0.5", "0.5x"], ["1", "1x"], ["2", "2x"], ["4", "4x"]];
const EVENT_KEEP = 500;
const sleep = (n) => new Promise((r) => { setTimeout(r, n); });
const DESTINATIONS = [{ id: "run", label: "Run" }, { id: "diagram", label: "Diagram" }, { id: "talk", label: "Talk track" }];

function Navigation({ tab, onSelect }) {
  return <nav className="shell-bar__nav" aria-label="Agent Kill Switch views"><div role="tablist" aria-label="Agent Kill Switch views">
    {DESTINATIONS.map((destination) => <a key={destination.id} href={`#${destination.id}`}
      role="tab" aria-selected={tab === destination.id} aria-controls={`panel-${destination.id}`}
      tabIndex={tab === destination.id ? 0 : -1} onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); onSelect(destination.id);
      }} onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const current = DESTINATIONS.findIndex((d) => d.id === tab);
        const next = event.key === "Home" ? 0 : event.key === "End" ? DESTINATIONS.length - 1
          : (current + (event.key === "ArrowRight" ? 1 : -1) + DESTINATIONS.length) % DESTINATIONS.length;
        onSelect(DESTINATIONS[next].id);
        event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next]?.focus();
      }} aria-current={tab === destination.id ? "page" : undefined}>{destination.label}</a>)}
  </div></nav>;
}

export default function App() {
  // Opened from Customer Agent LAB: preselect the matching scenario (handoffMap.js), once, on load.
  const [handoffScenario] = useState(() => scenarioFor(readReturnContext(window.location.search)));
  const [theme, setTheme] = useState(initialTheme);
  const [health, setHealth] = useState(null);
  const [scenarios, setScenarios] = useState([]);
  const [scenarioId, setScenarioId] = useState("");
  const [snap, setSnap] = useState(null);
  const [events, setEvents] = useState([]);
  const [audit, setAudit] = useState({ entries: [], size: 0 });
  const [verify, setVerify] = useState(null);
  const [speed, setSpeed] = useState("1");
  const [simulating, setSimulating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [alertText, setAlertText] = useState("");
  const [error, setError] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [info, setInfo] = useState(null);
  const [reloadKey, setReloadKey] = useState(0); // bumped after a mode switch: the load effect below runs again
  const [intervened, setIntervened] = useState(false);
  const [override, setOverride] = useState(null);
  const [operator, setOperator] = useState("on-call-operator");
  const [reason, setReason] = useState("");
  const [inFlight, setInFlight] = useState("finish");
  const [resetBudget, setResetBudget] = useState(false);
  const [tab, setTab] = useState(() => {
    const candidate = window.location.hash.slice(1);
    return ["run", "diagram", "talk"].includes(candidate) ? candidate : "run";
  });
  const [shelfUrl, setShelfUrl] = useState(null);
  const [present, setPresent] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fontSize, setFontSize] = useState(() => ["S", "M", "L"].includes(safe(() => localStorage.getItem("ks-font"), "M")) ? safe(() => localStorage.getItem("ks-font"), "M") : "M");
  const [visualMode, setVisualMode] = useState(true);
  const cursor = useRef(0);
  const first = useRef(true);
  const simId = useRef(0);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    safe(() => localStorage.setItem("ks-theme", theme));
  }, [theme]);

  const setThemePersist = (t) => { setTheme(t); safe(() => localStorage.setItem("ks-theme", t)); };
  const getJsonShelf = () => fetch("/api/shelf", { headers: { Accept: "application/json" }, credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => setShelfUrl(data?.shelfUrl || null))
    .catch(() => setShelfUrl(null));
  const refresh = useCallback(async () => {
    try {
      const [s, ev, a] = await Promise.all([getState(), getEvents(cursor.current), getAudit()]);
      setSnap(s);
      setAudit({ entries: a.entries, size: a.size });
      cursor.current = ev.next;
      if (ev.events.length) {
        setEvents((old) => {
          const lastReset = ev.events.map((e) => e.type).lastIndexOf("reset");
          const merged = lastReset >= 0 ? ev.events.slice(lastReset) : [...old, ...ev.events];
          return merged.slice(-EVENT_KEEP);
        });
        if (!first.current) {
          const say = ev.events.map(announce).filter(Boolean);
          if (say.length) setAlertText(say.join(" "));
        }
      }
      first.current = false;
      setError("");
      return s;
    } catch (e) { setError(`Could not reach the server: ${e.message}`); return null; }
  }, []);

  useEffect(() => {
    getHealth().then(setHealth, () => setHealth({ unreachable: true }));
    getInfo().then(setInfo, () => setInfo(null));
    getScenarios().then((r) => { setScenarios(r.scenarios); setScenarioId((id) => id || (r.scenarios.some((s) => s.id === handoffScenario) ? handoffScenario : r.scenarios[0]?.id) || ""); }, (e) => setError(`Could not load scenarios: ${e.message}`));
    refresh();
    const poll = setInterval(refresh, POLL_MS);
    return () => { clearInterval(poll); simId.current += 1; };
  }, [refresh, reloadKey, handoffScenario]);

  const scenario = scenarios.find((s) => s.id === scenarioId) || null;
  const run = snap?.run || null;
  // Scenario time: it moves when the script moves (see server/src/clock.js), so there is nothing to extrapolate between polls.
  const nowMs = snap ? Date.parse(snap.now) : 0;
  const tokens = useMemo(() => deriveTokens(events), [events]);
  const gaps = useMemo(() => deriveGaps(events), [events]);
  const agents = snap?.agents || [];
  const global = snap?.global || { state: "armed", gapMs: null, leakedCalls: 0 };
  const config = snap?.gateway || { tokenValidation: "introspect", flagCheck: true, revocationSyncMs: 30000, tokenTtlMs: 60000 };
  const lastEntry = run?.transcript?.at(-1) || null;
  const path = override || pathFor(lastEntry);

  const stopped = global.state === "killed" || agents.some((a) => a.state === "tripped" || a.state === "killed");
  const refused = stopped && gaps.length > 0 && gaps[gaps.length - 1].firstDeniedAt !== null;
  const stage = stopped ? (refused ? 3 : 2) : 0;

  const counts = useMemo(() => ({
    agent: agents.reduce((n, a) => n + a.usage.calls + a.usage.denied, 0),
    tools: agents.reduce((n, a) => n + a.usage.calls, 0),
    revoke: agents.reduce((n, a) => n + a.usage.denied, 0),
    token: tokens.length,
    kill: agents.reduce((n, a) => n + a.trips, 0) + gaps.filter((g) => g.kind === "kill").length,
    audit: audit.size,
  }), [agents, tokens, gaps, audit.size]);

  const guard = async (fn) => {
    setBusy(true); setError("");
    try { return await fn(); } catch (e) { setError(e.message); return null; } finally { setBusy(false); }
  };

  const onRun = () => guard(async () => {
    simId.current += 1; setSimulating(false); setOverride(null); setIntervened(false);
    const r = await runScenario(scenarioId);
    await refresh();
    const ok = r.run.expectation?.ok;
    setStatus(`Ran "${scenario?.title}": ${plural(r.run.total, "step")}. ${ok ? "Reached the expected end state." : "End state differs from the script."}`);
  });

  const onStep = () => guard(async () => {
    simId.current += 1; setSimulating(false); setOverride(null);
    try {
      const r = await stepScenario(scenarioId);
      if (r.run.cursor === 1) setIntervened(false);
      await refresh();
      setStatus(`Step ${r.run.cursor} of ${r.run.total}${r.run.done ? " (finished)" : ""}.`);
    } catch (e) {
      if (e.code === "run_finished") setStatus("This run has finished. Press Run to play it again, or Reset.");
      else throw e;
    }
  });

  const onSimulate = async () => {
    if (simulating) { simId.current += 1; setSimulating(false); setStatus("Simulation paused."); return; }
    if (run && run.scenario === scenarioId && run.done && (snap?.operatorKills?.length ?? 0) > 0) {
      setStatus("An operator kill is in force. Unrevoke it (an audited action) or press Reset before simulating again.");
      return;
    }
    const my = ++simId.current;
    setSimulating(true); setOverride(null); setError("");
    try {
      if (run && run.scenario === scenarioId && run.done) { await postReset(); first.current = true; setVerify(null); setResetKey((k) => k + 1); }
      setIntervened(false);
      while (simId.current === my) {
        const r = await stepScenario(scenarioId);
        await refresh();
        setOverride(null);
        setStatus(`Simulating "${scenario?.title}": step ${r.run.cursor} of ${r.run.total}${r.run.done ? ", finished" : ""}.`);
        if (r.run.done) break;
        await sleep(BASE_MS / Number(speedRef.current));
      }
    } catch (e) { setError(e.message); }
    if (simId.current === my) setSimulating(false);
  };

  const onReset = () => guard(async () => {
    simId.current += 1; setSimulating(false);
    await postReset();
    first.current = true;
    setVerify(null); setOverride(null); setIntervened(false); setResetKey((k) => k + 1);
    await refresh();
    setStatus("Everything reset. The audit trail records the reset.");
  });

  const onKill = (target) => guard(async () => {
    await postKill({ ...target, operator: operator.trim() || "operator", reason: reason || undefined, inFlight });
    setIntervened(true);
    setOverride({ nodes: ["kill", "token", "revoke", "audit"], edges: ["e-kill-token", "e-kill-rev", "e-kill-audit"], bad: "kill" });
    await refresh();
    setStatus(`Kill sent for ${target.agentId || "all agents"}. The next call should be refused.`);
  });

  const onUnrevoke = (target) => guard(async () => {
    await postUnrevoke({ ...target, operator: operator.trim(), reason: reason || undefined, ...(target.scope === "agent" ? { resetBudget } : {}) });
    setIntervened(true);
    setOverride({ nodes: ["kill", "token", "audit"], edges: ["e-kill-token", "e-kill-audit"], bad: null });
    await refresh();
    setStatus(`Unrevoked ${target.agentId || "all agents"} by ${operator.trim()}. The agent needs a fresh token.`);
  });

  // Switch Mock/Real on the server, then load everything the page shows again. A refused switch keeps the old mode.
  const onSelectMode = (source) => guard(async () => {
    simId.current += 1; setSimulating(false);
    try { setInfo(await setMode(source)); setReloadKey((k) => k + 1); } catch (e) { getInfo().then(setInfo, () => {}); throw e; }
  });

  const onVerify = () => guard(async () => { setVerify(await verifyAudit()); });

  useEffect(() => { getJsonShelf(); }, []);
  useEffect(() => { applyFontSize(fontSize); safe(() => localStorage.setItem("ks-font", fontSize || "M")); }, [fontSize]);
  useEffect(() => {
    const onKey = (event) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"], .rn-backdrop, .fd-backdrop, dialog[open]') || event.ctrlKey || event.metaKey || event.altKey || event.target.matches("input, textarea, select, [contenteditable]")) return;
      if (event.key.toLowerCase() === "p") setPresent((value) => !value);
      if (event.key === "Escape") setPresent(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const selectTab = (next) => {
    if (!['run', 'diagram', 'talk'].includes(next)) return;
    setTab(next);
    try { window.history.replaceState(null, "", `#${next}`); } catch { /* local state is enough */ }
  };
  useEffect(() => {
    const onHash = () => selectTab(window.location.hash.slice(1));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const showTalk = tab === "talk";

  const caption = lastEntry
    ? `Last step: ${lastEntry.action === "call" ? `${lastEntry.agent} called ${lastEntry.tool}: ${lastEntry.allowed ? "allowed" : `refused at ${lastEntry.stage} (${lastEntry.reason})`}` : lastEntry.action}.`
    : "Run, Step or Simulate and the diagram follows each real step. Drag any box to rearrange.";

  const controls = (
    <section className="panel controls run-controls" aria-labelledby="ctl-h">
      <h2 id="ctl-h"><span className="step-num" data-n="1" aria-hidden="true"></span>Run it</h2>
      <div className="ctl-row">
        <label>Scenario
          <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} data-testid="scenario-select">
            {scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <button type="button" className="btn primary" onClick={onRun} disabled={busy || !scenarioId}>Run</button>
        <button type="button" className="btn" onClick={onStep} disabled={busy || !scenarioId}>Step</button>
        <button type="button" className="btn" onClick={onSimulate} disabled={!scenarioId} aria-pressed={simulating}>{simulating ? "Pause" : "Simulate"}</button>
        <label>Speed
          <select value={speed} onChange={(e) => setSpeed(e.target.value)}>
            {SPEEDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
      </div>
      <p className="hint">Run plays the whole script at once. Step does one action. Simulate steps for real at the chosen speed, so you can pull the kill switch part-way. Reset clears everything, including the diagram layout. A scenario will not start while an operator kill is in force: unrevoke it first, or Reset.</p>
      <p className="status" role="status" aria-live="polite" data-testid="run-status">{status}</p>
      {run && <p className="progress" data-testid="progress">Run {run.id}: step {run.cursor} of {run.total}{run.done ? ", finished" : ""}.</p>}
      {run?.done && run.expectation && (
        <details className="expect" open={!run.expectation.ok}>
          <summary data-testid="expect-summary">{run.expectation.ok ? "✓ Expected end state reached" : "▲ End state differs from the script"} ({run.expectation.checks.filter((c) => c.pass).length} of {run.expectation.checks.length} checks){intervened ? " - you intervened, so differences are expected" : ""}</summary>
          <ul>{run.expectation.checks.map((c, i) => <li key={i} className={c.pass ? "v-ok" : "v-bad"}>{c.pass ? "✓" : "✕"} {c.agent} {c.field}: expected {String(c.expected)}, got {String(c.actual)}</li>)}</ul>
        </details>
      )}
    </section>
  );

  return (
    <div className={`ak-app${present ? " ak-app--present" : ""}`}>
      <a className="skip" href="#main">Skip to content</a>
      <a className="skip skip-kill" href="#kill-h" onClick={() => selectTab("run")}>Skip to the kill switch</a>
      <ReturnLink app="agent-kill-switch" />
      <header className="shell-bar ak-topbar">
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">KS</span>
          <h1>Agent Kill Switch</h1>
          <span className="sr-only" data-testid="mode-badge">{info?.source === "real" ? "REAL" : "DEMO"}</span>
        </span>
        <CompactTopMenu
          mode={{ value: info?.source === "real" ? "real" : "mock", onChange: onSelectMode, realAvailable: info ? info.realAvailable === true : null, realHint: info && !info.realAvailable ? info.realReason : undefined }}
          theme={{ value: theme, onChange: setThemePersist }}
          fontSize={{ value: fontSize, onChange: setFontSize }}
          shelfUrl={shelfUrl || undefined}
          present={{ active: present, onToggle: () => setPresent((value) => !value), label: "Present" }}
          version={info?.version || null}
          onReset={onReset}
          talkTrack={{ active: showTalk, onToggle: () => selectTab(showTalk ? "run" : "talk") }}
          extra={<span className="shell-extras"><VerifyMark id="agent-kill-switch" /><ReturnLink app="agent-kill-switch" variant="header" /></span>}
        >
          <Navigation tab={tab} onSelect={selectTab} />
          <span className="seg src app-mode-sheet" role="group" aria-label="Mode">
            <button type="button" aria-pressed={info?.source !== "real"} onClick={() => onSelectMode("mock")}>Mock</button>
            <button type="button" aria-pressed={info?.source === "real"} aria-disabled={info?.realAvailable === false} title={info?.realAvailable === false ? info?.realReason : undefined} onClick={() => { if (info?.realAvailable !== false) onSelectMode("real"); }}>Real</button>
          </span>
          <ReturnLink app="agent-kill-switch" variant="header" className="tbtn app-return-sheet" />
        </CompactTopMenu>
      </header>

      <main id="main" tabIndex={-1} className="ak-main">
        <div className="run-hero"><p className="tag">Stop a runaway AI agent: caps trip, an operator revokes, the next call fails.</p></div>
        {error && <p className="notice" data-tone="error" role="alert">{error}</p>}
        {health?.unreachable && <p className="notice" data-tone="error" role="alert">The health endpoint did not answer.</p>}
        <div className="sr-only" role="alert" data-testid="stop-alert">{alertText}</div>
        {!present && tab !== "talk" && <Story stage={stage} scenario={scenario} />}
        {tab === "diagram" && <div className="diagram-run-controls">{controls}</div>}
        {tab === "talk" && <div className="talk-track-only" role="tabpanel" id="panel-talk" aria-label="Talk track"><TalkTrack /></div>}
        {tab === "run" && <div className="run-destination" role="tabpanel" id="panel-run" aria-label="Run">{controls}</div>}
        <div role={tab === "diagram" ? "tabpanel" : undefined} id="panel-diagram" aria-label={tab === "diagram" ? "Diagram" : undefined} hidden={tab === "talk"}><section className="panel Flow" aria-labelledby="flow-h">
          <h2 id="flow-h"><span className="step-num" data-n="2" aria-hidden="true"></span>Where each call goes</h2>
          <Flow path={path} counts={counts} theme={theme} resetKey={resetKey} caption={caption} visualMode={visualMode} onVisualModeChange={setVisualMode} />
        </section></div>
        {tab === "run" && agents.length > 0 && <div className="cols control-room-layout">
          <section className="panel" aria-labelledby="caps-h"><h2 id="caps-h"><span className="step-num" data-n="3" aria-hidden="true"></span>Caps</h2><Gauges agents={agents} /></section>
          <KillPanel num={4} agents={agents} global={global} operator={operator} setOperator={setOperator} reason={reason} setReason={setReason}
            inFlight={inFlight} setInFlight={setInFlight} resetBudget={resetBudget} setResetBudget={setResetBudget} busy={busy} onKill={onKill} onUnrevoke={onUnrevoke} />
          <Feed events={events} />
          <GapTimeline gap={gaps.at(-1) || null} tokens={tokens} config={config} nowMs={nowMs} />
          <Tokens tokens={tokens} nowMs={nowMs} ttlMs={config.tokenTtlMs} />
          <BlastRadius agents={agents} global={global} />
          <AuditPanel audit={audit} verify={verify} onVerify={onVerify} busy={busy} />
        </div>}
        {tab !== "talk" && <div className="panel"><RunObs run={run} tick={events.at(-1)?.seq ?? 0} source={info?.source === "real" ? "real" : "mock"} /></div>}

        <footer className="prov">
          <h2>What is real here, and what is not</h2>
          <p><ModelBadge /> Every number (windows, budgets, prices, token lifetimes, cooldowns) is invented for this demo. Prices are illustrative, not any vendor&apos;s.</p>
          <p>The kill, trip, unrevoke, auto-reset and per-call enforcement behaviour is reproduced from the AI-DEMO2 demo environment. <strong>How real PingOne products implement revoke and caps is as modelled in the demo environment, UNVERIFIED against product documentation.</strong> This app makes no claim about real product defaults, limits or latency. The repository&apos;s docs/safety.md lists what is sourced and what is invented.</p>
        </footer>
      </main>
      <HelpFab onClick={() => setHelpOpen(true)} />
      <HelpPanel isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/agent-kill-switch-LAB#readme" />
      <ModeModal mode={info && snap ? (info.source === "real" ? "real" : "mock") : null} lines={{ mock: snap?.hosted ? MODE_LINES.hosted : MODE_LINES.mock, real: MODE_LINES.real }} storageKey="ks-mode" />
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

// agent -> gateway [1 revocation check, 2 rate cap, 3 cost cap] -> tools, with the token service and the kill switch.
// The checks are drawn in the order the gateway runs them. Boxes are draggable with the mouse; they are not tab stops (the kill switch is the keyboard path that matters, and a skip link goes straight to it). The highlight follows the
// last real step of the run: it is not an animation of its own.
export const START = [
  { id: "token", position: { x: 0, y: 0 }, data: { title: "Token service", sub: "short-lived access tokens" } },
  { id: "kill", position: { x: 250, y: 0 }, data: { title: "Kill switch", sub: "armed / tripped / killed / reset" } },
  { id: "audit", position: { x: 500, y: 0 }, data: { title: "Audit trail", sub: "append-only, hash-chained" } },
  { id: "agent", position: { x: 0, y: 170 }, data: { title: "Agent", sub: "scripted, runaway-prone" } },
  { id: "revoke", position: { x: 250, y: 170 }, data: { title: "1 Revocation check", sub: "Gateway kill check + token, every call" } },
  { id: "rate", position: { x: 500, y: 170 }, data: { title: "2 Rate cap", sub: "sliding window" } },
  { id: "tools", position: { x: 250, y: 340 }, data: { title: "Tools", sub: "mock, in-process" } },
  { id: "cost", position: { x: 500, y: 340 }, data: { title: "3 Cost cap", sub: "token + money budget" } },
];
const E = (id, source, sourceHandle, target, targetHandle, label) => ({ id, source, sourceHandle, target, targetHandle, label });
export const EDGES = [
  E("e-token", "token", "b-s", "agent", "t-t", "short-lived token"),
  E("e-call", "agent", "r-s", "revoke", "l-t", "call + token"),
  E("e-rev-rate", "revoke", "r-s", "rate", "l-t", "passed"),
  E("e-rate-cost", "rate", "b-s", "cost", "t-t", "passed"),
  E("e-cost-tools", "cost", "l-s", "tools", "r-t", "allow"),
  E("e-kill-token", "kill", "l-s", "token", "r-t", "revoke"),
  E("e-kill-rev", "kill", "b-s", "revoke", "t-t", "state flag"),
  E("e-trip-rate", "rate", "t-s", "kill", "r-t", "trip"),
  E("e-trip-cost", "cost", "r-s", "kill", "r-t", "trip"),
  E("e-kill-audit", "kill", "t-s", "audit", "t-t", "record"),
];
const SIDES = { t: Position.Top, b: Position.Bottom, l: Position.Left, r: Position.Right };

function Box({ data }) {
  return (
    <div className={`fbox${data.selected ? " selected" : ""}${data.on ? " on" : ""}${data.dim ? " dim" : ""}${data.bad ? " bad" : ""}`} data-node={data.id}>
      {Object.entries(SIDES).flatMap(([k, pos]) => [
        <Handle key={`${k}s`} id={`${k}-s`} type="source" position={pos} />,
        <Handle key={`${k}t`} id={`${k}-t`} type="target" position={pos} />,
      ])}
      <strong>{data.title}</strong>
      <span>{data.sub}</span>
      {data.count !== undefined && <em>{data.count}</em>}
    </div>
  );
}
const nodeTypes = { box: Box };

function FlowCanvas({ path, counts = {}, theme, resetKey = 0, caption, visualMode = true, onVisualModeChange, textInspectorId = "node-inspector" }) {
  const [moved, setMoved] = useState(START);
  const [selectedId, setSelectedId] = useState("revoke");
  const reactFlow = useReactFlow();
  const graph = useRef(null);
  const fitGraph = useCallback(async () => {
    await reactFlow.fitView({ padding: 0.08 });
    // A CSS-hidden canvas has no measurable dimensions. Fit it after it becomes visible.
    if (!graph.current?.clientWidth) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (graph.current?.clientWidth) await reactFlow.fitView({ padding: 0.08 });
    }
  }, [reactFlow]);
  useEffect(() => { setMoved(START); void fitGraph(); }, [resetKey, fitGraph]);
  const onNodesChange = useCallback((c) => setMoved((n) => applyNodeChanges(c, n)), []);
  const active = path && (path.nodes.length > 0 || path.bad);

  const nodes = useMemo(() => moved.map((n) => ({
    ...n, type: "box",
    ariaLabel: `${n.data.title}: ${n.data.sub}${counts[n.id] !== undefined ? `, ${counts[n.id]}` : ""}.`,
    data: { ...n.data, id: n.id, count: counts[n.id], selected: n.id === selectedId, on: !!active && path.nodes.includes(n.id) && path.bad !== n.id, bad: !!active && path.bad === n.id, dim: !!active && !path.nodes.includes(n.id) },
  })), [moved, path, counts, active, selectedId]);
  const edges = useMemo(() => EDGES.map((e) => {
    const on = !!active && path.edges.includes(e.id);
    return { ...e, animated: on, className: on ? "edge-on" : "", markerEnd: { type: MarkerType.ArrowClosed }, type: "default" };
  }), [path, active]);

  const selected = nodes.find((n) => n.id === selectedId) || nodes.find((n) => n.id === "revoke");
  const check = { revoke: "First: the gateway checks the kill flag before rate and cost caps.", rate: "Second: the next call is refused when it would exceed the rate cap.", cost: "Third: the gateway compares the next call's cost with the budget." }[selectedId];
  const resetView = async () => {
    setMoved(START);
    await fitGraph();
  };
  // Refit when the measured canvas width changes. It stays mounted, so destination
  // navigation and node positions survive; the graph's initial fit still runs first.
  useEffect(() => {
    const canvas = graph.current;
    let previous = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (!width || previous === width) return;
      if (previous) void reactFlow.fitView({ padding: 0.08 });
      previous = width;
    });
    if (canvas) observer.observe(canvas);
    return () => observer.disconnect();
  }, [reactFlow]);
  return (
    <>
      <div className="diagram-toolbar" role="group" aria-label="Diagram view controls">
        <span className="seg" role="group" aria-label="Diagram presentation">
          <button type="button" aria-pressed={visualMode} onClick={() => onVisualModeChange(true)}>React Flow diagram</button>
          <button type="button" aria-pressed={!visualMode} onClick={() => onVisualModeChange(false)}>Text node inspector</button>
        </span>
        <button type="button" className="btn" onClick={resetView}>Reset view</button>
      </div>
      <div className="diagram-legend" aria-label="Diagram legend"><span><i className="legend-path" aria-hidden="true" />Latest allowed path</span><span><i className="legend-stop" aria-hidden="true" />Stopped here</span><span><i className="legend-rest" aria-hidden="true" />Not on this step</span></div>
      <div ref={graph} className="flow-wrap block-library-diagram" role="group" aria-label="Diagram: token service, kill switch, audit trail, agent, revocation check, rate cap, cost cap and tools. Boxes can be dragged.">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} colorMode={theme}
          fitView fitViewOptions={{ padding: 0.08 }} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} proOptions={{ hideAttribution: true }} minZoom={0.2}
          onNodeClick={(_, node) => setSelectedId(node.id)}>
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="diagram-inspector" aria-live="polite">
        <h3>Selected node</h3>
        <dl><div><dt>Node</dt><dd>{selected.data.title}</dd></div><div><dt>Purpose</dt><dd>{selected.data.sub}</dd></div><div><dt>Evidence from this step</dt><dd>{active ? selected.data.bad ? "Refused at this node." : selected.data.on ? "On the latest path." : "Not on the latest path." : "No step has run yet."}</dd></div>{counts[selectedId] !== undefined && <div><dt>Count</dt><dd>{counts[selectedId]}</dd></div>}{check && <div><dt>Gateway order</dt><dd>{check}</dd></div>}</dl>
        <label htmlFor="node-select">Inspect another node</label>
        <select id="node-select" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>{nodes.map((node) => <option value={node.id} key={node.id}>{node.data.title}</option>)}</select>
      </div>
      <section className={`diagram-text${!visualMode ? " diagram-text--visible" : ""}`} id={textInspectorId} aria-label="Text node inspector">
        <h3>All nodes in text</h3>
        <table aria-label="Node details"><caption>Node, purpose and the latest step's evidence</caption><thead><tr><th scope="col">Node</th><th scope="col">Purpose</th><th scope="col">Evidence</th></tr></thead><tbody>{nodes.map((node) => <tr key={node.id} className={node.id === selectedId ? "selected" : ""}><th scope="row"><button type="button" onClick={() => setSelectedId(node.id)}>{node.data.title}</button></th><td>{node.data.sub}</td><td>{active ? node.data.bad ? "Stopped here." : node.data.on ? "Latest path." : "Not on this step." : "Waiting for a run."}{counts[node.id] !== undefined ? ` Count: ${counts[node.id]}.` : ""}</td></tr>)}</tbody></table>
      </section>
      <p className="caption" data-testid="flow-caption">{caption}</p>
    </>
  );
}

export default function Flow(props) {
  return <ReactFlowProvider><FlowCanvas {...props} /></ReactFlowProvider>;
}

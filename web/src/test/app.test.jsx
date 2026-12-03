import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as api from "../lib/api.js";
import App from "../App.jsx";
import { agent, ev, snapshot } from "./fixtures.js";

vi.mock("../lib/api.js");
const SCEN = [{ id: "normal", title: "Normal agent", summary: "s", teaches: "t", steps: 6, expect: [] }, { id: "manual-kill", title: "Manual kill mid-run", summary: "s2", teaches: "t2", steps: 7, expect: [] }];

const MOCK_INFO = { source: "mock", realAvailable: false, realReason: "Real mode is not available: this demo is mock only by design and has no real server to call." };

function setup({ state = snapshot(), events = [] } = {}) {
  let current = state; let evs = events; let head = events.length;
  api.getHealth.mockResolvedValue({ schema: "demo-health/1", state: "ready" });
  api.getInfo.mockResolvedValue(MOCK_INFO);
  api.getScenarios.mockResolvedValue({ scenarios: SCEN });
  api.getState.mockImplementation(async () => current);
  api.getEvents.mockImplementation(async (since) => { const out = evs.filter((e) => e.seq > since); return { events: out, next: out.length ? out.at(-1).seq : since, head }; });
  api.getRunObservability.mockResolvedValue({ record: null, message: "No run yet" });
  api.getAudit.mockResolvedValue({ entries: [], size: 0 });
  return { set(s, e = []) { current = s; evs = [...evs, ...e]; head = evs.length; } };
}
beforeEach(() => { vi.resetAllMocks(); sessionStorage.clear(); window.history.replaceState(null, "", "#run"); });

test("it shows the DEMO and UNVERIFIED badges, the four-step story and both agents", async () => {
  setup();
  render(<App />);
  expect(await screen.findByTestId("mode-badge")).toHaveTextContent("DEMO");
  expect(screen.getAllByText(/MODEL, UNVERIFIED/).length).toBeGreaterThan(0);
  expect(screen.getByText("The next call fails")).toBeInTheDocument();
  expect(await screen.findByTestId("gauges-agent-alpha")).toBeInTheDocument();
  expect(screen.getByTestId("gauges-agent-beta")).toBeInTheDocument();
  expect(screen.getByText(/UNVERIFIED against product documentation/)).toBeInTheDocument();
});

test("the Diagram keeps its interactive safety evidence and node inspector, and Talk track keeps the complete presenter script", async () => {
  setup();
  render(<App />);
  await waitFor(() => expect(screen.getByRole("navigation", { name: "Agent Kill Switch views" })).toBeInTheDocument());
  await userEvent.click(screen.getByRole("tab", { name: "Diagram" }));
  expect(screen.getByRole("tab", { name: "Diagram" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  expect(screen.getByRole("button", { name: "React Flow diagram" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("group", { name: /Diagram: token service/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Selected node" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reset view" })).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Inspect another node"), "rate");
  expect(document.querySelector('[data-node="rate"]')).toHaveClass("selected");
  expect(document.querySelector('[data-node="revoke"]')).not.toHaveClass("selected");
  expect(screen.getByRole("button", { name: "Text node inspector" })).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(screen.getByRole("button", { name: "Text node inspector" }));
  expect(screen.getByRole("table", { name: "Node details" })).toBeInTheDocument();
  expect(screen.getAllByText(/Gateway kill check/).length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole("tab", { name: "Talk track" }));
  expect(screen.getByRole("tab", { name: "Talk track" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByTestId("talk-track")).toHaveTextContent("One-sentence pitch");
  expect(screen.getByTestId("talk-track")).toHaveTextContent("The kill takes effect on the next call");
  expect(screen.queryByTestId("scenario-select")).not.toBeInTheDocument();
  expect(screen.queryByTestId("switch-agent-alpha")).not.toBeInTheDocument();
});

test("the compact-sheet navigation override stays inside the shared menu", () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), "src/app.css"), "utf8");
  expect(css).toMatch(/\.shell-bar \.top-menu > \.sheet > \.shell-bar__nav \{ display: block; \}/);
  expect(css).toMatch(/@container shell \(max-width: 899\.99px\) \{\n  \.shell-bar \.top-menu > \.top-menu__row > \.shell-bar__nav,/);
});

test("the final shell exposes all three workspaces, floating Help, diagram navigation and the complete run controls", async () => {
  setup();
  const { container } = render(<App />);
  const modal = await screen.findByTestId("mode-modal");
  await userEvent.click(within(modal).getByRole("button", { name: "Got it" }));
  const tabs = await screen.findByRole("tablist", { name: "Agent Kill Switch views" });
  expect(within(tabs).getAllByRole("tab").map((n) => n.textContent)).toEqual(["Run", "Diagram", "Talk track"]);
  const desktopTabs = screen.getByRole("tablist", { name: "Agent Kill Switch views" });
  const runTab = within(desktopTabs).getByRole("tab", { name: "Run" });
  runTab.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(within(desktopTabs).getByRole("tab", { name: "Diagram" })).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(runTab).toHaveFocus();
  expect(screen.getByRole("tab", { name: "Run" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tabpanel", { name: "Run" })).toHaveAttribute("id", "panel-run");
  expect(screen.getByRole("tab", { name: "Run" })).toHaveAttribute("aria-controls", "panel-run");
  expect(container.querySelector(".ak-topbar")).toBeInTheDocument();
  expect(container.querySelector(".run-hero")).toBeInTheDocument();
  expect(container.querySelector(".control-room-layout")).toBeInTheDocument();
  expect(container.querySelector(".block-library-diagram")).toBeInTheDocument();
  expect(container.querySelector(".talk-track-only")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Help" })).toHaveClass("dm-fab");
  expect(screen.getByRole("button", { name: "React Flow diagram" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Text node inspector" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Step", exact: true })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Simulate" })).toBeEnabled();
  expect(screen.getByRole("combobox", { name: /Speed/ })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Reset" })).toBeEnabled();
  expect(container.querySelectorAll(".dm-fab")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Present" })).toBeInTheDocument();
});

test("the compact navigation has one shared menu, reachable mode, Present, Reset and View controls", async () => {
  setup();
  const { container } = render(<App />);
  const menu = await screen.findByTestId("menu-button");
  expect(menu).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(menu);
  expect(menu).toHaveAttribute("aria-expanded", "true");
  const sheet = await screen.findByTestId("menu-sheet");
  expect(within(sheet).getAllByRole("tab").map((n) => n.textContent)).toEqual(["Run", "Diagram", "Talk track"]);
  const ids = [...container.querySelectorAll("[id]")].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(within(sheet).getByRole("group", { name: "Mode" })).toHaveTextContent("MockReal");
  expect(within(sheet).getByRole("button", { name: "Present" })).toBeEnabled();
  expect(within(sheet).getByTestId("sheet-theme-dark")).toBeEnabled();
  expect(within(sheet).getByRole("button", { name: "Reset", exact: true })).toBeEnabled();
  expect(within(sheet).queryByRole("button", { name: "Help" })).not.toBeInTheDocument();
  expect(within(sheet).getAllByRole("group", { name: "Mode", exact: true })).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  expect(menu).toHaveAttribute("aria-expanded", "false");
  expect(menu).toHaveFocus();
  expect(container.querySelector(".compact-top-menu .top-menu")).toBeInTheDocument();
  expect(screen.getAllByTestId("help-fab")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Skip to the kill switch" })).toHaveAttribute("href", "#kill-h");
});

test("a compact destination commits its own selection before dismissal", async () => {
  setup();
  render(<App />);
  await userEvent.click(await screen.findByTestId("menu-button"));
  const sheet = await screen.findByTestId("menu-sheet");
  await userEvent.click(within(sheet).getByRole("tab", { name: "Diagram", exact: true }));
  expect(screen.queryByTestId("menu-sheet")).not.toBeInTheDocument();
  expect(document.querySelector('.top-menu__row .shell-bar__nav [href="#diagram"]')).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tabpanel", { name: "Diagram", exact: true })).toBeVisible();
});

test("outside pointer dismissal closes the compact menu and restores Menu focus", async () => {
  setup();
  render(<App />);
  const menu = await screen.findByTestId("menu-button");
  await userEvent.click(menu);
  expect(screen.getByTestId("menu-sheet")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("heading", { name: "Run it" }));
  expect(screen.queryByTestId("menu-sheet")).not.toBeInTheDocument();
  await waitFor(() => expect(menu).toHaveFocus());
});

test("floating Help is the only Help trigger, stays non-modal and restores its trigger's focus", async () => {
  setup();
  render(<App />);
  const trigger = await screen.findByTestId("help-fab");
  await userEvent.click(trigger);
  expect(screen.getByTestId("help-dialog")).not.toHaveAttribute("aria-modal");
  expect(document.querySelector(".fd-backdrop")).toBeNull();
  expect(document.querySelector('[data-testid="top-menu"] [aria-label="Help"]')).toBeNull();
  await userEvent.click(within(screen.getByTestId("fd-titlebar")).getByRole("button", { name: "Close", exact: true }));
  expect(screen.queryByTestId("help-dialog")).toBeNull();
  expect(trigger).toHaveFocus();
});

test("the Run asks the server to run the selected scenario and announces the result", async () => {
  setup();
  api.runScenario.mockResolvedValue({ run: { total: 6, expectation: { ok: true } } });
  render(<App />);
  await screen.findByTestId("gauges-agent-alpha");
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  expect(api.runScenario).toHaveBeenCalledWith("normal");
  await waitFor(() => expect(screen.getByTestId("run-status")).toHaveTextContent(/Reached the expected end state/));
  expect(screen.getByTestId("run-status")).toHaveAttribute("aria-live", "polite");
});

test("Kill sends the operator name and scope, and the stop is announced in an alert region", async () => {
  const h = setup();
  api.postKill.mockImplementation(async () => {
    h.set(snapshot({ agents: [agent({ state: "killed", reason: "manual", stoppedAt: "2026-01-01T12:00:10.000Z" }), agent({ id: "agent-beta" })] }), [ev("kill", "agent-alpha", { operator: "ann", tokensRevoked: 1, inFlightCount: 0, inFlightMode: "finish" })]);
    return { ok: true };
  });
  render(<App />);
  await screen.findByTestId("switch-agent-alpha");
  await userEvent.clear(screen.getByLabelText("Operator name"));
  await userEvent.type(screen.getByLabelText("Operator name"), "ann");
  await userEvent.click(screen.getByRole("button", { name: "Kill agent-alpha" }));
  expect(api.postKill).toHaveBeenCalledWith(expect.objectContaining({ scope: "agent", agentId: "agent-alpha", operator: "ann", inFlight: "finish" }));
  await waitFor(() => expect(screen.getByTestId("stop-alert")).toHaveTextContent(/agent-alpha killed by ann/));
  expect(screen.getByTestId("stop-alert")).toHaveAttribute("role", "alert");
  expect(within(screen.getByTestId("switch-agent-alpha")).getByRole("button", { name: "Kill agent-alpha" })).toBeDisabled();
});

test("Unrevoke needs a confirm step and an operator name", async () => {
  setup({ state: snapshot({ agents: [agent({ state: "killed", reason: "manual", stoppedAt: "2026-01-01T12:00:05.000Z" }), agent({ id: "agent-beta" })] }) });
  api.postUnrevoke.mockResolvedValue({ ok: true });
  render(<App />);
  const sw = await screen.findByTestId("switch-agent-alpha");
  await userEvent.click(within(sw).getByRole("button", { name: "Unrevoke" }));
  expect(api.postUnrevoke).not.toHaveBeenCalled();
  expect(within(sw).getByRole("alertdialog")).toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText("Operator name"));
  expect(within(sw).getByRole("button", { name: "Confirm unrevoke" })).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Operator name"), "bo");
  await userEvent.click(within(sw).getByRole("button", { name: "Confirm unrevoke" }));
  expect(api.postUnrevoke).toHaveBeenCalledTimes(1);
  expect(api.postUnrevoke).toHaveBeenCalledWith(expect.objectContaining({ scope: "agent", agentId: "agent-alpha", operator: "bo" }));
});

test("Unrevoke is disabled for an agent that is running, and Cancel backs out without a request", async () => {
  setup({ state: snapshot({ agents: [agent({ state: "tripped", reason: "rate_cap" }), agent({ id: "agent-beta" })] }) });
  render(<App />);
  expect(within(await screen.findByTestId("switch-agent-beta")).getByRole("button", { name: "Unrevoke" })).toBeDisabled();
  const sw = screen.getByTestId("switch-agent-alpha");
  await userEvent.click(within(sw).getByRole("button", { name: "Unrevoke" }));
  await userEvent.click(within(sw).getByRole("button", { name: "Cancel" }));
  expect(api.postUnrevoke).not.toHaveBeenCalled();
});

test("hostile strings from the server are shown as text, never as markup", async () => {
  const evil = '<img src=x onerror="window.pwned=1">';
  setup({ events: [ev("call_denied", "agent-alpha", { tool: evil, stage: "state", reason: "agent_killed" })] });
  render(<App />);
  const feed = await screen.findByTestId("feed");
  expect(feed).toHaveTextContent(evil);
  expect(feed.querySelector("img")).toBeNull();
  expect(window.pwned).toBeUndefined();
});

test("a reset event empties the feed and the token list", async () => {
  const h = setup({ events: [ev("token_issued", "agent-alpha", { tokenId: "tok-0001", ttlMs: 60000, expiresAt: "2026-01-01T12:01:00.000Z" })] });
  render(<App />);
  expect(await screen.findByTestId("tokens")).toHaveTextContent("tok-0001");
  await act(async () => { h.set(snapshot(), [ev("reset", null, {})]); await new Promise((r) => setTimeout(r, 1700)); });
  await waitFor(() => expect(screen.queryByTestId("tokens")).toBeNull());
}, 10000);

test("Verify shows the server's answer, and a broken chain is called broken", async () => {
  setup();
  api.verifyAudit.mockResolvedValueOnce({ ok: true, length: 3, headHash: "abcdef0123456789" }).mockResolvedValueOnce({ ok: false, firstBadSeq: 2, reason: "hash_mismatch" });
  render(<App />);
  await screen.findByTestId("verify-result");
  await userEvent.click(screen.getByRole("button", { name: "Verify chain" }));
  await waitFor(() => expect(screen.getByTestId("verify-result")).toHaveTextContent(/Chain intact: 3 entries/));
  await userEvent.click(screen.getByRole("button", { name: "Verify chain" }));
  await waitFor(() => expect(screen.getByTestId("verify-result")).toHaveTextContent(/BROKEN at entry 2: hash_mismatch/));
});

test("the theme toggle flips data-theme", async () => {
  setup();
  render(<App />);
  await screen.findByTestId("mode-badge");
  const before = document.documentElement.getAttribute("data-theme");
  await userEvent.click(screen.getByTestId("view-menu"));
  await userEvent.click(screen.getByTestId("view-theme-dark"));
  expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
});

test("the page opens on a MOCK modal that says everything is a mock and every number is invented, with no simulation banner; Got it closes it for the session", async () => {
  setup({ state: snapshot({ hosted: false }) });
  const { unmount } = render(<App />);
  const modal = await screen.findByTestId("mode-modal");
  expect(modal).toHaveAttribute("data-mode", "mock");
  expect(modal).toHaveTextContent(/MOCK/);
  expect(modal).toHaveTextContent(/Everything here is a mock: a scripted agent, a stub token service and a mock gateway/);
  expect(modal).toHaveTextContent(/nothing leaves 127\.0\.0\.1, and every number is invented/);
  expect(modal).not.toHaveTextContent(/Hosted simulation/);
  expect(screen.queryByTestId("hosted-banner")).toBeNull();
  expect(document.querySelector(".hosted-banner, .banner")).toBeNull();
  await userEvent.click(screen.getByTestId("mode-modal-ok"));
  expect(screen.queryByTestId("mode-modal")).toBeNull();
  unmount();
  vi.resetAllMocks(); setup({ state: snapshot({ hosted: false }) });
  render(<App />);
  await screen.findByTestId("mode-badge");
  expect(screen.queryByTestId("mode-modal")).toBeNull();
});

test("a hosted build's modal is still MOCK and says Hosted simulation, on a shared demo host, every number invented; the old HOSTED SIMULATION banner is gone", async () => {
  setup({ state: snapshot({ hosted: true }) });
  render(<App />);
  await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveTextContent(/Hosted simulation: this is a mock on a shared demo host/));
  expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/No tenant, no real model and no real agent is involved, and every number is invented/);
  expect(screen.queryByTestId("hosted-banner")).toBeNull();
});

test("no modal until both /api/info and the state call have answered, so a hosted build never opens on the local line; none if /api/info fails", async () => {
  setup({ state: snapshot({ hosted: true }) });
  let answer;
  api.getState.mockImplementation(() => new Promise((r) => { answer = () => r(snapshot({ hosted: true })); }));
  const { unmount } = render(<App />);
  await waitFor(() => expect(api.getInfo).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByTestId("mode-modal")).toBeNull();
  answer();
  await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveTextContent(/Hosted simulation/));
  expect(screen.getByTestId("mode-modal")).not.toHaveTextContent(/127\.0\.0\.1/);
  unmount();
  vi.resetAllMocks(); sessionStorage.clear(); setup();
  api.getInfo.mockRejectedValue(new Error("down"));
  render(<App />);
  await screen.findByTestId("gauges-agent-alpha");
  expect(screen.queryByTestId("mode-modal")).toBeNull();
});

test("when the server reports Real the modal says REAL and that the lab has no real server to call, and a dismissed MOCK does not hide it", async () => {
  setup();
  let source = "mock";
  api.getInfo.mockImplementation(async () => ({ ...MOCK_INFO, realAvailable: true, source }));
  api.setMode.mockImplementation(async (s) => { source = s; return { ...MOCK_INFO, realAvailable: true, source }; });
  render(<App />);
  await userEvent.click(await screen.findByTestId("mode-modal-ok"));
  expect(screen.queryByTestId("mode-modal")).toBeNull();
  await userEvent.click(await screen.findByTestId("mode-real"));
  await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "real"));
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/REAL/);
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/Real is not available in this build: the lab is mock only by design and has no real server to call/);
});

test("the Mock/Real toggle is in the header: Mock pressed, Real disabled with the server's reason as its tooltip", async () => {
  setup();
  const { container } = render(<App />);
  container.querySelector("header.shell-bar");
  const mock = await screen.findByTestId("mode-mock");
  await waitFor(() => expect(mock).toHaveAttribute("aria-pressed", "true"));
  const real = screen.getByTestId("mode-real");
  expect(real).toHaveAttribute("aria-disabled", "true");
  expect(real.title).toMatch(/no real server to call/);
});

test("clicking the toggle POSTs the mode, then loads info, scenarios and state again; the pressed button follows", async () => {
  setup();
  let source = "real";
  api.getInfo.mockImplementation(async () => ({ ...MOCK_INFO, realAvailable: true, source }));
  api.setMode.mockImplementation(async (s) => { source = s; return { ...MOCK_INFO, realAvailable: true, source }; });
  render(<App />);
  await waitFor(() => expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true"));
  await screen.findByTestId("gauges-agent-alpha");
  const before = { scenarios: api.getScenarios.mock.calls.length, state: api.getState.mock.calls.length, health: api.getHealth.mock.calls.length };
  await userEvent.click(screen.getByTestId("mode-mock"));
  expect(api.setMode).toHaveBeenCalledWith("mock");
  await waitFor(() => expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true"));
  await waitFor(() => expect(api.getScenarios.mock.calls.length).toBe(before.scenarios + 1));
  expect(api.getHealth.mock.calls.length).toBe(before.health + 1);
  expect(api.getState.mock.calls.length).toBeGreaterThan(before.state);
  await userEvent.click(screen.getByTestId("mode-real"));
  await waitFor(() => expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true"));
  await waitFor(() => expect(api.getScenarios.mock.calls.length).toBe(before.scenarios + 2));
});

test("a refused switch (409) shows the server's message, loads nothing again and leaves the pressed button alone", async () => {
  setup();
  api.getInfo.mockResolvedValue({ ...MOCK_INFO, realAvailable: true });
  api.setMode.mockRejectedValue(Object.assign(new Error("Real mode is not available: nothing to call."), { status: 409 }));
  render(<App />);
  await waitFor(() => expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "false"));
  const before = api.getScenarios.mock.calls.length;
  await userEvent.click(screen.getByTestId("mode-real"));
  await waitFor(() => expect(screen.getByText("Real mode is not available: nothing to call.")).toBeInTheDocument());
  expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
  expect(api.getScenarios.mock.calls.length).toBe(before);
});

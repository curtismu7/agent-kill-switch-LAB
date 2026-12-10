import React from "react";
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
beforeEach(() => { vi.resetAllMocks(); sessionStorage.clear(); });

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

test("Run asks the server to run the selected scenario and announces the result", async () => {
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

test("when the server reports Real the modal labels the configured ping calls, keeps old synthetic scenarios Mock and does not offer synthetic kills", async () => {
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
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/REAL configured/);
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/original synthetic scenarios remain MOCK/);
  expect(screen.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
  expect(screen.getByRole('heading', { name: /MOCK \(previous runs only\)/ })).toBeInTheDocument();
  expect(screen.queryByTestId("switch-agent-alpha")).toBeNull();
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
  expect(screen.queryByTestId("gauges-agent-alpha")).toBeNull();
  const before = { scenarios: api.getScenarios.mock.calls.length, state: api.getState.mock.calls.length, health: api.getHealth.mock.calls.length };
  await userEvent.click(screen.getByTestId("mode-mock"));
  expect(api.setMode).toHaveBeenCalledWith("mock");
  await waitFor(() => expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true"));
  await screen.findByTestId("gauges-agent-alpha");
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

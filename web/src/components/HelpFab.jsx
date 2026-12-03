import React from "react";

// Keep Help discoverable outside the compact navigation. The dialog and its
// content are unchanged; this is only the trigger's final-UI placement.
export default function HelpFab({ onClick }) {
  return (
    <button type="button" className="dm-fab" data-testid="help-fab" aria-label="Help" title="What this lab is, and what is simulated" onClick={onClick}>
      <svg className="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" width="1.25em" height="1.25em">
        <circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.7" /><path d="M12 17.2v.01" />
      </svg><span>Help</span>
    </button>
  );
}

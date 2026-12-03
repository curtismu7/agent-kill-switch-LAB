import { cloneElement, useEffect, useRef } from "react";
import TopMenu from "../top-menu/TopMenu";

// Keyboard behavior around the pinned TopMenu; its internal open state is not duplicated.
export default function CompactTopMenu(props) {
  const root = useRef(null);
  const nav = (() => {
    const { children, ...rest } = props;
    const destinations = (Array.isArray(children) ? children : [children]).filter(Boolean);
    const sheetChildren = destinations.map((child) => child?.props?.className === "app-mode-sheet"
      ? cloneElement(child, { "data-testid": "mode-seg" }) : child);
    return { ...rest, help: null, children: sheetChildren };
  })();
  const menu = () => root.current?.querySelector('[data-testid="menu-button"]');
  const sheet = () => root.current?.querySelector('[data-testid="menu-sheet"]');
  const dismiss = () => {
    if (sheet()) {
      menu()?.click();
      // Outside dismissal runs on click, after the browser's pointer focus change.
      menu()?.focus({ preventScroll: true });
    }
  };
  useEffect(() => {
    const key = (event) => {
      if (event.key !== "Escape" || !sheet()) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    const outside = (event) => { if (sheet() && !root.current?.contains(event.target)) dismiss(); };
    const restoreAfterAction = () => {
      const active = document.activeElement;
      if (sheet()?.contains(active) && active?.matches(".sheet__tools button")) requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"], .rn-backdrop')) menu()?.focus();
      });
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("click", outside, true);
    document.addEventListener("click", restoreAfterAction, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("click", outside, true);
      document.removeEventListener("click", restoreAfterAction, true);
    };
  }, []);
  return <span ref={root} className="compact-top-menu" onClick={(event) => {
    // Let the destination commit its selection before the menu removes this copy.
    if (!sheet()) return;
    const destination = event.target.closest('.sheet a[href^="#"], .sheet [role="tab"]');
    if (!destination) return;
    dismiss();
  }}><TopMenu {...nav} /></span>;
}

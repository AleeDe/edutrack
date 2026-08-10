"use client";

import { Eye, EyeOff } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";

/**
 * Banking-style masking for money figures. Amounts render as dots until the
 * admin reveals them with the eye toggle.
 *
 * The choice is remembered in sessionStorage rather than localStorage, so
 * closing the browser re-hides everything — the safer default for a shared
 * office machine.
 */

const STORAGE_KEY = "edutrack:reveal-amounts";

const SensitiveContext = createContext<{
  revealed: boolean;
  toggle: () => void;
}>({ revealed: false, toggle: () => {} });

export function SensitiveProvider({ children }: { children: ReactNode }) {
  // Always starts hidden so the server and first client render agree; the
  // stored preference is applied after mount.
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem(STORAGE_KEY) === "1") setRevealed(true);
  }, []);

  const toggle = useCallback(() => {
    setRevealed((previous) => {
      const next = !previous;
      sessionStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  return (
    <SensitiveContext.Provider value={{ revealed, toggle }}>
      {children}
    </SensitiveContext.Provider>
  );
}

/** The eye button that reveals or re-hides every masked value on the page. */
export function SensitiveToggle() {
  const { revealed, toggle } = useContext(SensitiveContext);

  return (
    <Button
      variant="outline"
      size="icon"
      onClick={toggle}
      aria-pressed={revealed}
      title={revealed ? "Hide amounts" : "Show amounts"}
    >
      {revealed ? (
        <EyeOff className="h-4 w-4" />
      ) : (
        <Eye className="h-4 w-4" />
      )}
      <span className="sr-only">
        {revealed ? "Hide amounts" : "Show amounts"}
      </span>
    </Button>
  );
}

/**
 * Blurs a whole block — used for charts, where the shape stays legible but the
 * axis figures and tooltips must not be readable while amounts are hidden.
 */
export function SensitiveBlock({ children }: { children: ReactNode }) {
  const { revealed } = useContext(SensitiveContext);

  return (
    <div
      className={
        revealed
          ? undefined
          : "pointer-events-none select-none blur-sm transition-[filter]"
      }
      aria-hidden={!revealed}
    >
      {children}
    </div>
  );
}

/**
 * Wraps a figure that should be masked. The value is still rendered on the
 * server — this hides it from over-the-shoulder view, not from the network.
 */
export function Sensitive({ children }: { children: ReactNode }) {
  const { revealed } = useContext(SensitiveContext);

  if (revealed) return <>{children}</>;

  return (
    <span
      // Keeps the real figure out of the accessibility tree while hidden.
      aria-label="Hidden"
      className="select-none tracking-widest"
    >
      ••••••
    </span>
  );
}

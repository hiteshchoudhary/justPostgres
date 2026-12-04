import { NavLink, Outlet, useMatch } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AccountMenu from "./AccountMenu.js";
import ThemeToggle from "./ThemeToggle.js";
import { Wordmark } from "./ui.js";
import { api, type AdminSummary } from "../lib/api.js";

const NAV = [
  { to: "/projects", label: "Projects" },
  { to: "/jobs", label: "Jobs" },
  { to: "/health", label: "Health" },
  { to: "/instance", label: "Instance" },
];

export const STATUS_COLOR = {
  ok: "bg-ok",
  degraded: "bg-warn",
  down: "bg-danger",
  unknown: "bg-content-subtle",
} as const;

const STATUS_WORD = {
  ok: "Healthy",
  degraded: "Degraded",
  down: "Down",
  unknown: "Connecting",
} as const;

export type HealthStatus = keyof typeof STATUS_COLOR;

/** The context every page under this layout can read with useOutletContext. */
export interface LayoutContext {
  admin: AdminSummary | null;
}

/**
 * Instance health as a dot and one word. The dot carries the state; a problem
 * also pulses, so it is noticed from the corner of the eye.
 */
export function HealthPill({ status }: { status: HealthStatus }) {
  return (
    <NavLink
      to="/health"
      title={`Instance health: ${STATUS_WORD[status].toLowerCase()}`}
      className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-content-muted transition-colors hover:bg-control hover:text-content"
    >
      <span className="relative flex h-2 w-2" aria-hidden>
        {status !== "ok" ? (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${STATUS_COLOR[status]}`}
          />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${STATUS_COLOR[status]}`} />
      </span>
      <span className="hidden sm:inline">{STATUS_WORD[status]}</span>
    </NavLink>
  );
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: api.health,
    refetchInterval: 10_000,
  });
}

/**
 * Instance-level chrome: a top bar over a centred page.
 *
 * A project's pages opt out of it: they bring their own sidebar, because eight
 * sections do not fit a tab row, and the sidebar is where the project switcher
 * lives. Those routes render bare and ProjectShell draws the frame.
 */
export default function Layout({ admin }: { admin: AdminSummary | null }) {
  const inProject = useMatch("/projects/:id/*");
  const { data: health } = useHealth();
  const context: LayoutContext = { admin };

  if (inProject) return <Outlet context={context} />;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-surface-overlay/90 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-7xl items-center gap-6 px-4 sm:px-8">
          <NavLink to="/projects" className="flex items-center" aria-label="justpostgres">
            <Wordmark />
          </NavLink>

          <nav className="scroll-thin flex min-w-0 items-center gap-1 overflow-x-auto">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `shrink-0 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                    isActive
                      ? "bg-control font-medium text-content"
                      : "text-content-muted hover:text-content"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <HealthPill status={health?.status ?? "unknown"} />
            <ThemeToggle />
            {admin ? <AccountMenu admin={admin} /> : null}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-8">
        <Outlet context={context} />
      </main>

      <footer className="mx-auto flex w-full max-w-7xl gap-4 px-4 pb-8 text-xs text-content-subtle sm:px-8">
        <span className="mono">justpostgres {health?.version ?? ""}</span>
        {health ? <span>Up {Math.floor(health.uptimeSeconds / 3600)}h</span> : null}
      </footer>
    </div>
  );
}

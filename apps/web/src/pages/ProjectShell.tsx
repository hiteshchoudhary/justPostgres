import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AccountMenu from "../components/AccountMenu.js";
import ThemeToggle from "../components/ThemeToggle.js";
import { HealthPill, STATUS_COLOR, useHealth, type LayoutContext } from "../components/Layout.js";
import { Badge, Card, Loading, Wordmark, formatBytes, projectStateTone } from "../components/ui.js";
import { api, ApiError } from "../lib/api.js";

/** Stroke icons at 16px, drawn on a 24px grid. */
const ICONS: Record<string, ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  data: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M9 10v10" />
    </>
  ),
  sql: <path d="m8 9-4 3 4 3M16 9l4 3-4 3M13 6l-2 12" />,
  backups: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  branches: (
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="9" r="2" />
      <path d="M6 7v10M18 11c0 4-6 3-12 6" />
    </>
  ),
  api: <path d="M4 6h16M4 12h10M4 18h6" />,
  extensions: (
    <>
      <path d="M12 2v6M12 16v6M2 12h6M16 12h6" />
      <circle cx="12" cy="12" r="4" />
    </>
  ),
  upgrade: <path d="M12 19V5M5 12l7-7 7 7" />,
};

const SECTIONS: Array<{ label: string | null; items: Array<{ to: string; label: string; icon: string; end?: boolean }> }> = [
  {
    label: null,
    items: [
      { to: "", label: "Overview", icon: "overview", end: true },
      { to: "/data", label: "Table editor", icon: "data" },
      { to: "/sql", label: "SQL editor", icon: "sql" },
    ],
  },
  {
    label: "Safety",
    items: [
      { to: "/backups", label: "Backups & recovery", icon: "backups" },
      { to: "/branches", label: "Branches", icon: "branches" },
    ],
  },
  {
    label: "Build",
    items: [
      { to: "/api", label: "REST API", icon: "api" },
      { to: "/extensions", label: "Extensions", icon: "extensions" },
      { to: "/upgrade", label: "Postgres version", icon: "upgrade" },
    ],
  },
];

function Icon({ name, className = "" }: { name: string; className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 ${className}`}
    >
      {ICONS[name]}
    </svg>
  );
}

/**
 * The current project, and a way to every other one without going back to the
 * list. Click-away and Escape close it, as with the account menu.
 */
function ProjectSwitcher({ currentId, name, projectRef, state }: {
  currentId: string;
  name: string;
  projectRef: string;
  state: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const { data } = useQuery({ queryKey: ["projects"], queryFn: api.listProjects, enabled: open });

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const dot = state === "running" ? "bg-ok" : state === "failed" ? "bg-danger" : "bg-content-subtle";

  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-xl bg-control px-3 py-2.5 text-left transition-colors hover:bg-control-hover"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{name}</span>
          <span className="mono mt-0.5 block truncate text-[11px] text-content-subtle">{projectRef}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-content-subtle" aria-hidden>
          <path d="m7 9 5-5 5 5M7 15l5 5 5-5" />
        </svg>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-border bg-surface-raised p-1 shadow-overlay"
        >
          {(data?.projects ?? []).map((p) => (
            <Link
              key={p.id}
              role="menuitem"
              to={`/projects/${p.id}`}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-control ${
                p.id === currentId ? "bg-control" : ""
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  p.state === "running" ? "bg-ok" : p.state === "failed" ? "bg-danger" : "bg-content-subtle"
                }`}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="mono text-[11px] text-content-subtle">{p.ref}</span>
            </Link>
          ))}
          <Link
            role="menuitem"
            to="/projects"
            className="mt-1 block rounded-lg border-t border-border px-2.5 py-2 text-sm text-content-muted transition-colors hover:bg-control hover:text-content"
          >
            All projects
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The frame for every page of a project: a sidebar with the project switcher
 * and its sections, and the project's name and state above the page.
 *
 * On a narrow screen the sidebar stacks on top and its sections scroll
 * sideways, rather than pushing the page off screen.
 */
export default function ProjectShell() {
  const { id = "" } = useParams();
  const { admin } = useOutletContext<LayoutContext>();
  const { data: health } = useHealth();

  const { data, isLoading, error } = useQuery({
    queryKey: ["project", id],
    queryFn: () => api.getProject(id),
    refetchInterval: 5000,
  });

  const project = data?.project;
  const status = health?.status ?? "unknown";

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-5 border-b border-border bg-surface-overlay px-3.5 py-4 lg:sticky lg:top-0 lg:h-screen lg:w-62 lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-1.5">
          <Link to="/projects" aria-label="All projects">
            <Wordmark />
          </Link>
          <div className="lg:hidden">
            <HealthPill status={status} />
          </div>
        </div>

        {project ? (
          <ProjectSwitcher currentId={id} name={project.name} projectRef={project.ref} state={project.state} />
        ) : (
          <div className="h-[58px] animate-pulse rounded-xl bg-control" />
        )}

        <nav className="scroll-thin -mx-1 flex gap-0.5 overflow-x-auto px-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {SECTIONS.map((section) => (
            <div key={section.label ?? "main"} className="flex shrink-0 gap-0.5 lg:flex-col">
              {section.label ? (
                <div className="hidden px-2.5 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-content-subtle lg:block">
                  {section.label}
                </div>
              ) : null}
              {section.items.map((item) => (
                <NavLink
                  key={item.label}
                  to={`/projects/${id}${item.to}`}
                  end={item.end ?? false}
                  className={({ isActive }) =>
                    `group flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                      isActive
                        ? "bg-control font-medium text-content"
                        : "text-content-muted hover:bg-control/60 hover:text-content"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon name={item.icon} className={isActive ? "text-accent" : ""} />
                      {item.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="mt-auto hidden flex-col gap-1 border-t border-border pt-3 lg:flex">
          <NavLink to="/jobs" className="rounded-lg px-2.5 py-1.5 text-[13px] text-content-muted hover:bg-control/60 hover:text-content">
            Jobs
          </NavLink>
          <NavLink to="/instance" className="rounded-lg px-2.5 py-1.5 text-[13px] text-content-muted hover:bg-control/60 hover:text-content">
            Instance settings
          </NavLink>
          <div className="mt-2 flex items-center gap-1">
            <div className="min-w-0 flex-1">{admin ? <AccountMenu admin={admin} placement="up" showEmail /> : null}</div>
            <ThemeToggle />
          </div>
          <Link to="/health" className="flex items-center gap-2 px-2.5 pt-1 text-[11px] text-content-subtle hover:text-content">
            <span className={`h-1.5 w-1.5 rounded-full ${STATUS_COLOR[status]}`} aria-hidden />
            <span className="mono">v{health?.version ?? "…"}</span>
          </Link>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-8 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-[1120px]">
          {isLoading ? (
            <Loading rows={2} />
          ) : error || !project ? (
            <Card className="px-6 py-14 text-center text-sm text-danger">
              {error instanceof ApiError ? error.message : "Could not load this project."}
            </Card>
          ) : (
            <>
              <div className="mb-7 flex flex-wrap items-center gap-x-3.5 gap-y-2">
                <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{project.name}</h1>
                <Badge tone={projectStateTone(project.state)} dot pulse={project.state === "creating" || project.state === "upgrading" || project.state === "deleting"}>
                  {project.state}
                </Badge>
                <span className="text-[13px] text-content-subtle">
                  Postgres {project.pgMajor} · {formatBytes(project.memoryBytes)} ·{" "}
                  {(project.nanoCpus / 1e9).toFixed(1)} CPU
                </span>
              </div>
              <Outlet context={{ project }} />
            </>
          )}
        </div>
      </main>
    </div>
  );
}

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { PG_MAJOR_VERSIONS, type PgMajorVersion, type Project } from "@justpostgres/shared";
import { api, ApiError } from "../lib/api.js";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  formatBytes,
  projectStateTone,
  relativeTime,
} from "../components/ui.js";

function CreateProjectModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [pgMajor, setPgMajor] = useState<PgMajorVersion>(17);
  const [memoryMb, setMemoryMb] = useState(512);
  const [cpus, setCpus] = useState(1);

  const create = useMutation({
    mutationFn: () => api.createProject({ name, pgMajor, memoryMb, cpus }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      onClose();
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <Modal
      title="New project"
      description="A dedicated Postgres container with its own volume and superuser."
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Input
          label="Name"
          required
          autoFocus
          maxLength={64}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="my-app"
        />

        <Select
          label="Postgres version"
          value={pgMajor}
          onChange={(e) => setPgMajor(Number(e.target.value) as PgMajorVersion)}
          hint="Pinned for the life of the project. Changing it later is an explicit upgrade."
        >
          {PG_MAJOR_VERSIONS.map((v) => (
            <option key={v} value={v}>
              Postgres {v}
            </option>
          ))}
        </Select>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Memory (MB)"
            type="number"
            min={128}
            max={65536}
            step={128}
            value={memoryMb}
            onChange={(e) => setMemoryMb(Number(e.target.value))}
          />
          <Input
            label="CPUs"
            type="number"
            min={0.1}
            max={32}
            step={0.1}
            value={cpus}
            onChange={(e) => setCpus(Number(e.target.value))}
          />
        </div>
        <p className="text-xs text-content-subtle">
          Hard limits. One project cannot starve the host or its neighbours.
        </p>

        {create.error ? (
          <p className="rounded-md bg-danger/10 px-3 py-2 text-xs text-danger">
            {create.error instanceof ApiError ? create.error.message : "Could not create project."}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={name.trim().length === 0}>
            {create.isPending ? "Creating…" : "Create project"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** States that are still moving, so the badge animates rather than sitting still. */
const TRANSIENT = new Set(["creating", "deleting", "upgrading"]);

/**
 * The connection string, masked, straight on the card — the thing most visits
 * to this page are for. Shares its cache entry with the project's own page.
 */
function ConnectionPreview({ projectId }: { projectId: string }) {
  const { data } = useQuery({
    queryKey: ["connection", projectId, false],
    queryFn: () => api.connection(projectId, false),
    staleTime: 60_000,
  });
  const url = data?.connection.endpoints[0]?.maskedUrl;
  return (
    <div className="mono truncate rounded-[10px] border border-border bg-surface px-3 py-2.5 text-xs text-content-muted">
      {url ?? "\u00a0"}
    </div>
  );
}

function StatusLine({ project }: { project: Project }) {
  if (project.state === "running") return <ConnectionPreview projectId={project.id} />;

  if (project.state === "failed") {
    return (
      // The clamp sits on an inner element: on the padded box itself, the
      // padding leaves half of the third line showing below the cut.
      <div
        className="rounded-[10px] border border-danger/25 bg-danger/6 px-3 py-2.5 text-[13px] leading-relaxed text-danger"
        title={project.lastError ?? undefined}
      >
        <p className="line-clamp-2">{project.lastError ?? "Provisioning failed. Open the project for details."}</p>
      </div>
    );
  }

  const message = {
    creating: "Provisioning — Postgres is starting and backups are being set up.",
    stopped: "Stopped. Data and backups are kept.",
    deleting: "Being deleted.",
    upgrading: "Upgrading to a new Postgres version.",
  }[project.state];

  return (
    <div className="rounded-[10px] border border-dashed border-border-strong px-3 py-2.5 text-[13px] text-content-muted">
      {message}
    </div>
  );
}

function ProjectCard({ project }: { project: Project }) {
  return (
    /*
     * The whole card is the link target, via an overlay anchor rather than
     * wrapping everything in one — so the card's text stays selectable.
     */
    <div
      className={`group relative flex min-w-0 flex-col gap-4 rounded-[14px] border bg-surface-raised p-5 shadow-card transition-colors hover:border-border-strong ${
        project.state === "failed" ? "border-danger/30" : "border-border"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link
            to={`/projects/${project.id}`}
            className="block truncate text-base font-semibold tracking-[-0.01em] after:absolute after:inset-0 after:rounded-[14px] after:content-['']"
          >
            {project.name}
          </Link>
          <div className="mono mt-0.5 text-xs text-content-subtle">{project.ref}</div>
        </div>
        <Badge tone={projectStateTone(project.state)} dot pulse={TRANSIENT.has(project.state)}>
          {project.state}
        </Badge>
      </div>

      <StatusLine project={project} />

      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-content-subtle">
        <span>Postgres {project.pgMajor}</span>
        <span>
          {formatBytes(project.memoryBytes)} · {(project.nanoCpus / 1e9).toFixed(1)} CPU
        </span>
        {project.parentProjectId ? <span>Branch</span> : null}
        <span className="ml-auto">Created {relativeTime(project.createdAt)}</span>
      </div>
    </div>
  );
}

const HOLDS_RESOURCES = new Set(["running", "creating", "upgrading"]);

/** Four numbers across the top, from the list itself — nothing extra to fetch. */
function Summary({ projects }: { projects: Project[] }) {
  const running = projects.filter((p) => p.state === "running").length;
  const attention = projects.filter((p) => p.state === "failed").length;
  // What the host has promised away: everything with a container that runs or
  // is about to. Stopped and failed projects hold no memory.
  const holding = projects.filter((p) => HOLDS_RESOURCES.has(p.state));
  const memory = holding.reduce((sum, p) => sum + p.memoryBytes, 0);
  const cpus = holding.reduce((sum, p) => sum + p.nanoCpus / 1e9, 0);

  const tiles: Array<{ label: string; value: string; unit?: string; tone?: string }> = [
    { label: "Running", value: String(running), unit: `of ${projects.length}` },
    { label: "Memory reserved", value: formatBytes(memory) },
    { label: "CPU reserved", value: cpus.toFixed(1), unit: cpus === 1 ? "core" : "cores" },
    {
      label: "Needs attention",
      value: String(attention),
      tone: attention > 0 ? "text-danger" : undefined,
    },
  ];

  return (
    <div className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-border bg-border lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="bg-surface-raised px-5 py-4">
          <div className="text-xs font-medium text-content-subtle">{t.label}</div>
          <div className={`mt-2 text-2xl font-semibold tracking-[-0.02em] ${t.tone ?? ""}`}>
            {t.value}
            {t.unit ? <span className="ml-1.5 text-[15px] font-medium text-content-subtle">{t.unit}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ProjectsPage() {
  const [creating, setCreating] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["projects"],
    queryFn: api.listProjects,
    // Provisioning takes tens of seconds; poll so the state badge moves from
    // creating to running without the user reloading.
    refetchInterval: 3000,
  });

  const projects = data?.projects ?? [];

  return (
    <>
      <PageHeader
        title="Projects"
        description="Each project is its own Postgres, with backups and point-in-time recovery."
        actions={
          <Button onClick={() => setCreating(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
            New project
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="h-[168px] animate-pulse rounded-[14px] border border-border bg-surface-raised" />
          ))}
        </div>
      ) : error ? (
        <Card className="px-6 py-14 text-center text-sm text-danger">
          {error instanceof ApiError ? error.message : "Could not load projects."}
        </Card>
      ) : projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Create one and you get a Postgres connection string in about a minute — the first project on a version has to pull the image."
          hint={<Button onClick={() => setCreating(true)}>New project</Button>}
        />
      ) : (
        <>
          <Summary projects={projects} />
          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        </>
      )}

      {creating ? <CreateProjectModal onClose={() => setCreating(false)} /> : null}
    </>
  );
}

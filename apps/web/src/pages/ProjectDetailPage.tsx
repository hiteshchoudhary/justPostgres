import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { ConnectionEndpoint, ProjectAction } from "@justpostgres/shared";
import { api, ApiError } from "../lib/api.js";
import { Button, Card, CopyButton, FIELD, Loading, Modal, ProgressBar, relativeTime } from "../components/ui.js";
import ProjectMetricsCard from "../components/ProjectMetricsCard.js";

function DeleteModal({
  projectName,
  onClose,
  onConfirm,
  pending,
}: {
  projectName: string;
  onClose: () => void;
  onConfirm: () => void;
  pending: boolean;
}) {
  const [typed, setTyped] = useState("");
  const matches = typed === projectName;

  return (
    <Modal
      title="Delete project"
      description="The container, its volumes and every byte in this database are removed, along with its local backups. This cannot be undone."
      onClose={onClose}
    >
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-content-muted">
          Type <span className="mono text-content">{projectName}</span> to confirm
        </span>
        <input
          autoFocus
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className={`mono ${FIELD}`}
        />
      </label>

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" disabled={!matches || pending} onClick={onConfirm}>
          {pending ? "Deleting…" : "Delete permanently"}
        </Button>
      </div>
    </Modal>
  );
}

function EndpointPanel({
  endpoint,
  revealed,
}: {
  endpoint: ConnectionEndpoint;
  revealed: boolean;
}) {
  const shown = revealed ? (endpoint.url ?? "") : endpoint.maskedUrl;

  return (
    <div>
      <p className="mb-3 text-[13px] text-content-muted">{endpoint.description}</p>

      <div className="flex items-center gap-2">
        <pre className="mono scroll-thin min-w-0 flex-1 overflow-x-auto rounded-[10px] border border-border bg-surface px-3.5 py-3 text-[13px] text-content">
          {shown}
        </pre>
        {revealed && endpoint.url ? <CopyButton value={endpoint.url} label="Copy" primary /> : null}
      </div>

      {revealed && endpoint.psql ? (
        <div className="mt-2 flex items-center gap-2">
          <pre className="mono scroll-thin min-w-0 flex-1 overflow-x-auto rounded-[10px] border border-border bg-surface px-3.5 py-3 text-[13px] text-content-muted">
            {endpoint.psql}
          </pre>
          <CopyButton value={endpoint.psql} />
        </div>
      ) : null}

      {endpoint.caveat ? (
        <p className="mt-3 rounded-[10px] bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn">{endpoint.caveat}</p>
      ) : null}

      <dl className="mt-4 flex flex-wrap gap-x-7 gap-y-2 text-[13px]">
        {[
          ["Host", endpoint.host],
          ["Port", String(endpoint.port)],
          ["User", endpoint.user],
          ["Database", endpoint.database],
        ].map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="text-content-subtle">{label}</dt>
            <dd className="mono break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ConnectionCard({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const [selected, setSelected] = useState(0);

  const { data, error } = useQuery({
    queryKey: ["connection", projectId, revealed],
    queryFn: () => api.connection(projectId, revealed),
    enabled: !disabled,
    // The revealed form holds a live superuser password; keep it out of the
    // cache once the component is gone.
    gcTime: revealed ? 0 : 5 * 60_000,
  });

  if (disabled) {
    return (
      <Card className="px-5 py-8 text-center text-sm text-content-muted">
        Connection strings appear once the project is running.
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="px-4 py-8 text-center text-sm text-danger">
        {error instanceof ApiError ? error.message : "Could not load connection details."}
      </Card>
    );
  }

  const endpoints = data?.connection.endpoints ?? [];
  const active = endpoints[Math.min(selected, endpoints.length - 1)];

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Connect</h2>
        {/* A segmented control, not three loose buttons — these are one choice
            with three options, and the old styling made the unselected ones
            look like separate actions. */}
        <div role="tablist" className="inline-flex rounded-[10px] bg-control p-[3px]">
          {endpoints.map((endpoint, index) => (
            <button
              key={endpoint.kind}
              onClick={() => setSelected(index)}
              role="tab"
              aria-selected={index === selected}
              className={`h-7 rounded-[7px] px-3 text-[13px] transition-colors ${
                index === selected
                  ? "bg-control-hover font-medium text-content"
                  : "text-content-muted hover:text-content"
              }`}
            >
              {endpoint.label}
            </button>
          ))}
        </div>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setRevealed((v) => !v)}>
          {revealed ? "Hide password" : "Reveal password"}
        </Button>
      </div>

      {active ? <EndpointPanel endpoint={active} revealed={revealed} /> : (
        <p className="text-sm text-content-muted">Loading…</p>
      )}
    </Card>
  );
}

function formatPoint(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Point-in-time recovery, drawn as what it is: a span of time, from the oldest
 * backup that can still restore to the newest point WAL reaches, with each
 * backup marked along it. Hidden until the project has backups to speak of.
 */
function RecoveryWindowCard({ projectId }: { projectId: string }) {
  const { data } = useQuery({
    queryKey: ["backups", projectId],
    queryFn: () => api.backups(projectId),
    refetchInterval: 30_000,
  });
  const status = data?.status;
  if (!status?.enabled) return null;

  const win = status.window;
  const header = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Recovery window</h2>
      {win?.earliest && win.latest ? (
        <span className="text-[13px] text-content-muted">
          Restore to any moment since {formatPoint(win.earliest)}
        </span>
      ) : null}
      <Link
        to={`/projects/${projectId}/backups`}
        className="ml-auto text-[13px] font-medium text-accent hover:text-accent-hover"
      >
        Restore to a point in time →
      </Link>
    </div>
  );

  if (!win || win.empty || !win.earliest || !win.latest) {
    return (
      <Card className="mb-4 p-5">
        {header}
        <p className="mt-3 text-[13px] text-content-muted">
          {status.awaitingFirstBackup
            ? "The first backup has not run yet. Once it has, you can restore to any second after it."
            : "No backup can restore this cluster yet."}
        </p>
      </Card>
    );
  }

  const span = Math.max(1, win.latest - win.earliest);
  const currentDb = status.stanzaInfo?.currentDbId ?? null;
  const marks = (status.stanzaInfo?.backups ?? [])
    .filter((b) => currentDb === null || b.dbId === currentDb)
    .map((b) => ({ ...b, at: (b.finishedAt - win.earliest!) / span }))
    .filter((b) => b.at >= -0.001 && b.at <= 1.001);
  const healthy = status.archivingHealthy !== false;

  return (
    <Card className="mb-4 p-5">
      {header}
      <div className="relative mt-5 h-6" aria-hidden>
        <div className="absolute inset-x-0 top-2.5 h-1.5 rounded-full bg-accent/30" />
        {marks.map((b) => (
          <div
            key={b.label}
            title={`${b.type} backup · ${formatPoint(b.finishedAt)}`}
            className={`absolute top-1 w-[3px] rounded-full ${b.type === "full" ? "h-4.5 bg-accent" : "h-3.5 translate-y-0.5 bg-content-muted"}`}
            style={{ left: `calc(${Math.min(1, Math.max(0, b.at)) * 100}% - 1.5px)` }}
          />
        ))}
        <div
          className={`absolute top-1 right-0 h-3.5 w-3.5 rounded-full ${healthy ? "bg-ok shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-ok)_20%,transparent)]" : "bg-warn"}`}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-xs text-content-subtle">
        <span>{formatPoint(win.earliest)}</span>
        <span>
          {win.backupCount} backup{win.backupCount === 1 ? "" : "s"}
          {win.strandedByUpgrade > 0 ? ` · ${win.strandedByUpgrade} from an older Postgres version` : ""}
        </span>
        <span className={healthy ? "text-ok" : "text-warn"}>
          {healthy
            ? status.archivingCheckedAt
              ? `Now · WAL archiving healthy, checked ${relativeTime(status.archivingCheckedAt)}`
              : "Now"
            : `Up to ${formatPoint(win.latest)} · WAL archiving is failing`}
        </span>
      </div>
    </Card>
  );
}

export default function ProjectDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["project", id],
    queryFn: () => api.getProject(id),
    refetchInterval: 3000,
  });

  const { data: jobs } = useQuery({
    queryKey: ["project-jobs", id],
    queryFn: () => api.jobsForProject(id),
    refetchInterval: 2000,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["project", id] });
    void queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const action = useMutation({
    mutationFn: (a: ProjectAction) => api.projectAction(id, a),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: () => api.deleteProject(id),
    onSuccess: () => {
      invalidate();
      navigate("/projects");
    },
  });

  if (isLoading) {
    return <Loading rows={3} />;
  }

  if (error || !data) {
    return (
      <Card className="px-6 py-14 text-center text-sm text-danger">
        {error instanceof ApiError ? error.message : "Could not load this project."}
      </Card>
    );
  }

  const { project, runtime } = data;
  const busy = project.state === "creating" || project.state === "deleting";
  // A queued job counts only once it is due: the next scheduled backup sits in
  // the queue a day ahead, and is not something happening now.
  const activeJob = jobs?.jobs.find(
    (j) => j.state === "running" || (j.state === "queued" && j.runAt <= Date.now()),
  );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-content-subtle">
          {runtime ? <span>Container {runtime.containerExists ? runtime.status : "missing"}</span> : null}
          <span>Created {relativeTime(project.createdAt)}</span>
        </div>

        <div className="flex gap-2">
          {project.state === "running" ? (
            <Button variant="secondary" loading={action.isPending} onClick={() => action.mutate("stop")}>
              Stop
            </Button>
          ) : null}
          {project.state === "stopped" || project.state === "failed" ? (
            <Button variant="secondary" loading={action.isPending} onClick={() => action.mutate("start")}>
              Start
            </Button>
          ) : null}
          {project.state === "running" ? (
            <Button variant="secondary" loading={action.isPending} onClick={() => action.mutate("restart")}>
              Restart
            </Button>
          ) : null}
          <Button variant="danger" disabled={busy} onClick={() => setConfirmingDelete(true)}>
            Delete
          </Button>
        </div>
      </div>

      {project.lastError ? (
        <div className="mb-4 rounded-[14px] border border-danger/30 bg-danger/6 p-4">
          <div className="text-[13px] font-semibold text-danger">Last error</div>
          <p className="mono mt-1.5 text-xs leading-relaxed whitespace-pre-wrap text-content-muted">{project.lastError}</p>
        </div>
      ) : null}

      {activeJob ? (
        <Card className="mb-4 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">{activeJob.type}</span>
            <span className="text-xs text-content-muted">
              {activeJob.progress?.message ?? activeJob.state}
            </span>
          </div>
          <ProgressBar percent={activeJob.progress?.percent ?? 0} />
        </Card>
      ) : null}

      {action.error ? (
        <Card className="mb-4 border-danger/40 px-4 py-3 text-xs text-danger">
          {action.error instanceof ApiError ? action.error.message : "Action failed."}
        </Card>
      ) : null}

      <div className="mb-4">
        <ConnectionCard projectId={id} disabled={project.state !== "running"} />
      </div>

      {project.state === "running" ? <RecoveryWindowCard projectId={id} /> : null}

      <ProjectMetricsCard projectId={id} running={project.state === "running"} />

      {confirmingDelete ? (
        <DeleteModal
          projectName={project.name}
          pending={remove.isPending}
          onClose={() => setConfirmingDelete(false)}
          onConfirm={() => remove.mutate()}
        />
      ) : null}
    </>
  );
}

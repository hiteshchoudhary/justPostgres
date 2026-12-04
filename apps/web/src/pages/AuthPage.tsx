import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api.js";
import { Button, CopyButton, Input, Wordmark } from "../components/ui.js";

const MIN_PASSWORD_LENGTH = 12;

/**
 * First-run setup and sign-in, in one component because they are the same form
 * with a different verb. Which one renders is decided by the server's auth
 * status, never by the client.
 */
export default function AuthPage({ setupRequired }: { setupRequired: boolean }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () =>
      setupRequired ? api.setup(email, password, setupToken) : api.login(email, password),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auth"] }),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);

    if (setupRequired) {
      if (!setupToken.trim()) {
        setLocalError("The setup token is required. It was printed to the control plane's log.");
        return;
      }
      if (password.length < MIN_PASSWORD_LENGTH) {
        setLocalError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
      if (password !== confirm) {
        setLocalError("Passwords do not match.");
        return;
      }
    }
    submit.mutate();
  };

  const serverError =
    submit.error instanceof ApiError ? submit.error.message : submit.error ? "Something went wrong." : null;
  const error = localError ?? serverError;

  // Plain HTTP to anything but this machine: the password is about to cross
  // the network in the clear, and the person typing it should know.
  const insecure =
    typeof window !== "undefined" &&
    window.location.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <section className="flex flex-col border-b border-border bg-surface-overlay px-6 py-8 sm:px-12 lg:w-1/2 lg:border-r lg:border-b-0 lg:px-16 lg:py-14">
        <Wordmark size={30} />

        <div className="mt-10 max-w-md lg:my-auto">
          <h1 className="text-3xl font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[40px]">
            Real Postgres, on a server you own.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-content-muted">
            {setupRequired
              ? "Every project is its own database, with backups, point-in-time recovery, branches and a REST API. Claim this instance once, with the token it printed when it started."
              : "Every project is its own database, with backups, point-in-time recovery, branches and a REST API. Your data never leaves this machine."}
          </p>

          {setupRequired ? (
            <ol className="mt-9 space-y-4">
              <Step n={1} title="Open a shell on the server">
                Not the container terminal in your hosting panel: that one has no <span className="mono">docker</span>.
              </Step>
              <Step n={2} title="Print the setup token">
                <div className="mt-2 flex items-center gap-2 rounded-[10px] border border-border bg-surface px-3 py-2">
                  <code className="mono min-w-0 flex-1 truncate text-xs text-content">{TOKEN_COMMAND}</code>
                  <CopyButton value={TOKEN_COMMAND} />
                </div>
              </Step>
              <Step n={3} title="Paste it here and choose a password" />
            </ol>
          ) : null}
        </div>

        <p className="mt-10 hidden text-xs text-content-subtle lg:block">
          {setupRequired ? "This instance has no administrator yet." : "Self-hosted · open source"}
        </p>
      </section>

      <section className="flex flex-1 items-center justify-center px-6 py-12 sm:px-12">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4">
          <div className="mb-2">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em]">
              {setupRequired ? "Create the administrator" : "Sign in"}
            </h2>
            <p className="mt-1.5 text-sm text-content-muted">
              {setupRequired
                ? "There is no password reset — this account is the only way in."
                : "Use the administrator account for this instance."}
            </p>
          </div>

          {setupRequired ? (
            <Input
              label="Setup token"
              required
              autoFocus
              value={setupToken}
              onChange={(e) => setSetupToken(e.target.value)}
              placeholder="jp_setup_…"
              className="mono"
            />
          ) : null}

          <Input
            label="Email"
            type="email"
            required
            autoFocus={!setupRequired}
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          <Input
            label="Password"
            type="password"
            required
            autoComplete={setupRequired ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={setupRequired ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
          />

          {setupRequired ? (
            <Input
              label="Confirm password"
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-[10px] bg-danger/10 px-3 py-2.5 text-[13px] leading-relaxed text-danger"
            >
              {error}
            </p>
          ) : null}

          <Button type="submit" loading={submit.isPending} className="h-11! w-full text-[15px]">
            {submit.isPending ? "Working…" : setupRequired ? "Claim this instance" : "Sign in"}
          </Button>

          {insecure ? (
            <div className="flex gap-2.5 rounded-[10px] bg-warn/8 px-3.5 py-3 text-[13px] leading-relaxed text-warn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="mt-0.5 shrink-0" aria-hidden>
                <path d="M12 3 2 20h20L12 3z" />
                <path d="M12 10v4M12 17h.01" />
              </svg>
              <span>
                This page is on plain HTTP, so your password crosses the network unencrypted. Put HTTPS in
                front before signing in from another network.
              </span>
            </div>
          ) : null}
        </form>
      </section>
    </div>
  );
}

const TOKEN_COMMAND = "docker logs $(docker ps -qf name=control-plane) 2>&1 | grep jp_setup";

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-control text-xs font-semibold text-accent">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        {children ? <div className="mt-0.5 text-[13px] leading-relaxed text-content-subtle">{children}</div> : null}
      </div>
    </li>
  );
}

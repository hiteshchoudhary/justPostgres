import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import type { Config } from "../config.js";
import type { Logger } from "../logger.js";
import { DockerodeDriver } from "./dockerode-driver.js";
import type { ContainerSpec } from "./driver.js";

const spec: ContainerSpec = {
  name: "jp-df-test",
  image: "postgres",
  env: {},
  labels: {},
  volumes: { "jp-disk-probe": "/probe" },
  memoryBytes: 64 * 1024 * 1024,
  nanoCpus: 5e8,
};

/** A driver talking to a stub Docker API that records how containers are removed. */
async function stubDocker(t: TestContext, startStatus = 204) {
  const removals: URLSearchParams[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://docker");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (req.method === "DELETE") {
      removals.push(url.searchParams);
      res.writeHead(204).end();
    } else if (url.pathname.endsWith("/create")) {
      json(201, { Id: "c1", Warnings: [] });
    } else if (url.pathname.endsWith("/start")) {
      if (startStatus === 204) res.writeHead(204).end();
      else json(startStatus, { message: "cannot start" });
    } else if (url.pathname.endsWith("/wait")) {
      json(200, { StatusCode: 0 });
    } else {
      res.writeHead(200).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  const { port } = server.address() as AddressInfo;
  const config = { docker: { host: `http://127.0.0.1:${port}` } } as Config;
  const logger = { debug() {} } as unknown as Logger;
  return { driver: new DockerodeDriver(config, logger), removals };
}

test("a run-to-completion container takes its anonymous volumes with it", async (t) => {
  const { driver, removals } = await stubDocker(t);
  // The timeout timer outlives the run, so a short one lets the test process exit.
  const outcome = await driver.runToCompletion(spec, { timeoutMs: 1_000 });

  assert.equal(outcome.exitCode, 0);
  assert.deepEqual(removals.map((q) => q.get("v")), ["true"]);
});

test("its anonymous volumes are removed even when it fails to start", async (t) => {
  const { driver, removals } = await stubDocker(t, 500);

  await assert.rejects(driver.runToCompletion(spec));
  assert.deepEqual(removals.map((q) => q.get("v")), ["true"]);
});

test("removing any other container leaves its volumes alone", async (t) => {
  const { driver, removals } = await stubDocker(t);
  await driver.removeContainer("c1", { force: true });

  assert.equal(removals.length, 1);
  assert.notEqual(removals[0]!.get("v"), "true");
});

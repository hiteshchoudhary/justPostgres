import assert from "node:assert/strict";
import { test } from "node:test";
import type { ObjectStorageInput } from "@justpostgres/shared";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import type { DockerDriver } from "../docker/driver.js";
import type { Logger } from "../logger.js";
import { explain, ObjectStorageService } from "./object-storage.js";

const r2 = {
  bucket: "backups",
  region: "auto",
  endpoint: "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
};

/** The shape pgBackRest prints when an S3 request fails. */
function failure(status: string, opts: { body?: string; headers?: string[] } = {}): string {
  return [
    `2026-12-19 09:45:18.110 P00  ERROR: [039]: HTTP request failed with ${status}:`,
    "                                    *** Path/Query ***:",
    "                                    HEAD /backups/host-1",
    "                                    *** Request Headers ***:",
    "                                    authorization: <redacted>",
    "                                    x-amz-content-sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "                                    *** Response Headers ***:",
    ...(opts.headers ?? ["                                    cf-ray: a6c579401c0c4e2b-KTM"]),
    "                                    server: cloudflare",
    ...(opts.body ? ["                                    *** Response Content ***:", opts.body] : []),
  ].join("\n");
}

test("a bare 401 is a key pair the endpoint does not accept", () => {
  const detail = explain(failure("401 (Unauthorized)"), r2);
  assert.match(detail, /did not accept these credentials/);
  assert.match(detail, /same token/);
  assert.doesNotMatch(detail, /No bucket/);
});

test("a 401 is not called a missing bucket when a header happens to contain 404", () => {
  const logs = failure("401 (Unauthorized)", {
    headers: ["                                    cf-ray: a6c5404e2b1c4e2b-KTM"],
  });
  assert.match(explain(logs, r2), /did not accept these credentials/);
});

test("a 404 with NoSuchBucket is a missing bucket, with the R2 jurisdiction hint", () => {
  const body = "<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist.</Message></Error>";
  const detail = explain(failure("404 (Not Found)", { body }), r2);
  assert.match(detail, /No bucket named backups/);
  assert.match(detail, /jurisdiction/);
});

test("no jurisdiction hint outside R2", () => {
  const detail = explain(failure("404 (Not Found)"), { bucket: "b", region: "us-east-1" });
  assert.match(detail, /No bucket named b/);
  assert.doesNotMatch(detail, /jurisdiction/);
});

test("SignatureDoesNotMatch in the body is a signature problem", () => {
  const body = "<Error><Code>SignatureDoesNotMatch</Code></Error>";
  assert.match(explain(failure("403 (Forbidden)", { body }), r2), /request signature/);
});

test("a 403 without a signature error is missing permission", () => {
  const body = "<Error><Code>AccessDenied</Code></Error>";
  assert.match(explain(failure("403 (Forbidden)", { body }), r2), /not allowed to read backups/);
});

test("the content-sha256 header alone does not look like a signature error", () => {
  assert.doesNotMatch(explain(failure("401 (Unauthorized)"), r2), /signature/);
});

test("TLS failures are still recognised", () => {
  const logs =
    "2026-12-19 09:45:00.921 P00  ERROR: [095]: unable to verify certificate presented by 'x:443': [20] unable to get local issuer certificate";
  assert.match(explain(logs, r2), /TLS certificate was rejected/);
});

test("anything else shows pgBackRest's own error line", () => {
  const logs = "2026-12-19 09:45:00.921 P00  ERROR: [055]: unable to load info file";
  assert.equal(explain(logs, r2), "pgBackRest could not use this repository: [055]: unable to load info file");
});

// --- The probe image -------------------------------------------------------

/** A database with no stored settings: test() only reads it. */
const emptyDb = {
  select: () => ({ from: () => ({ where: () => ({ get: () => undefined }) }) }),
} as unknown as Db;
const quiet = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;
const config = { masterKey: Buffer.alloc(32) } as unknown as Config;
const input: ObjectStorageInput = {
  provider: "r2",
  bucket: "backups",
  accountId: "0123456789abcdef0123456789abcdef",
  accessKeyId: "id",
  secretAccessKey: "secret",
};

function fakeDocker(opts: { present: boolean; pullFails?: boolean }) {
  const calls: string[] = [];
  const docker = {
    imageExists: async (image: string) => {
      calls.push(`exists ${image}`);
      return opts.present;
    },
    pullImage: async (image: string) => {
      calls.push(`pull ${image}`);
      if (opts.pullFails) throw new Error("manifest unknown");
    },
    runToCompletion: async () => {
      calls.push("run");
      return { exitCode: 0, logs: "" };
    },
  } as unknown as DockerDriver;
  return { docker, calls };
}

test("the probe image is pulled when this host does not have it", async () => {
  const { docker, calls } = fakeDocker({ present: false });
  const service = new ObjectStorageService(emptyDb, config, docker, quiet, "pg:17");
  const result = await service.test(input);
  assert.deepEqual(calls, ["exists pg:17", "pull pg:17", "run"]);
  assert.equal(result.ok, true);
});

test("a present probe image is not pulled again", async () => {
  const { docker, calls } = fakeDocker({ present: true });
  const service = new ObjectStorageService(emptyDb, config, docker, quiet, "pg:17");
  await service.test(input);
  assert.deepEqual(calls, ["exists pg:17", "run"]);
});

test("an image that cannot be pulled is reported as that, not as a missing bucket", async () => {
  const { docker, calls } = fakeDocker({ present: false, pullFails: true });
  const service = new ObjectStorageService(emptyDb, config, docker, quiet, "pg:17");
  const result = await service.test(input);
  assert.equal(result.ok, false);
  assert.match(result.detail, /pg:17, which is not on this host and could not be pulled \(manifest unknown\)/);
  assert.doesNotMatch(result.detail, /No bucket/);
  assert.ok(!calls.includes("run"));
});

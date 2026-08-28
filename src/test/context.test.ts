import assert from "node:assert/strict";
import test from "node:test";
import {
  requireWriteAccess,
  parsePolarionUrl,
  requireWriteConfirmation,
  resolveDocumentLocation,
  resolvePolarionContext
} from "../context.js";
import type { PolarionConfig } from "../types.js";

const config: PolarionConfig = {
  baseUrl: "https://polarion.example/polarion",
  projectId: "DEFAULT_PROJECT",
  defaultDocumentLocation: "Design/Default SWR",
  authMode: "password",
  timeoutMs: 5000
};

test("parsePolarionUrl extracts project and document context", () => {
  const context = parsePolarionUrl(
    config,
    "https://polarion.example/polarion/#/project/PROJECT_B/wiki/Design/Software%20Requirement%20Specification"
  );
  assert.equal(context.projectId, "PROJECT_B");
  assert.equal(context.documentLocation, "Design/Software Requirement Specification");
});

test("resolvePolarionContext rejects host and project mismatches", () => {
  assert.throws(
    () => parsePolarionUrl(config, "https://evil.example/polarion/#/project/P/wiki/Design/SWR"),
    /must belong/
  );
  assert.throws(
    () =>
      resolvePolarionContext(config, {
        projectId: "PROJECT_A",
        polarionUrl: "https://polarion.example/polarion/#/project/PROJECT_B/wiki/Design/SWR"
      }),
    /does not match/
  );
});

test("write context and confirmations must be explicit and exact", () => {
  assert.throws(() => resolvePolarionContext(config, { requireExplicit: true }), /requires/);
  assert.doesNotThrow(() => requireWriteConfirmation("DELETE:P:WI-1", "DELETE:P:WI-1"));
  assert.throws(
    () => requireWriteConfirmation("DELETE:P:WI-2", "DELETE:P:WI-1"),
    /mismatch/
  );
});

test("non-default document context requires a location", () => {
  const context = resolvePolarionContext(config, { projectId: "PROJECT_B" });
  assert.throws(() => resolveDocumentLocation(config, context), /required/);
  assert.equal(resolveDocumentLocation(config, context, "Design/B"), "Design/B");
});

test("writes are available by default and optional policy settings can restrict them", () => {
  assert.doesNotThrow(() => requireWriteAccess(config, "DEFAULT_PROJECT"));

  assert.throws(
    () => requireWriteAccess({ ...config, writeEnabled: false }, "DEFAULT_PROJECT"),
    /disabled/
  );

  const guardedConfig: PolarionConfig = {
    ...config,
    writeEnabled: true,
    writeProjectIds: ["SANDBOX"],
    writeDocumentLocations: ["Scratch/Disposable"]
  };
  assert.throws(() => requireWriteAccess(guardedConfig, "SANDBOX"), /no provable document location/);
  assert.doesNotThrow(() =>
    requireWriteAccess(guardedConfig, "SANDBOX", "Scratch/Disposable")
  );
  assert.throws(() => requireWriteAccess(guardedConfig, "DEFAULT_PROJECT"), /allowlist/);
  assert.throws(
    () => requireWriteAccess(guardedConfig, "SANDBOX", "Design/Formal SWR"),
    /document allowlist/
  );

  assert.doesNotThrow(() =>
    requireWriteAccess({ ...config, writeProjectIds: [], writeDocumentLocations: [] }, "ANY_PROJECT", "Any/Document")
  );
});

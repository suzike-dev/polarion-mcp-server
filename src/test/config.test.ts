import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../config.js";

test("normal configuration enables write capabilities unless an administrator explicitly disables them", () => {
  const savedBaseUrl = process.env.POLARION_BASE_URL;
  const savedWritesEnabled = process.env.POLARION_WRITES_ENABLED;
  try {
    process.env.POLARION_BASE_URL = "https://polarion.example/polarion";
    delete process.env.POLARION_WRITES_ENABLED;
    assert.equal(loadConfig().writeEnabled, true);

    process.env.POLARION_WRITES_ENABLED = "false";
    assert.equal(loadConfig().writeEnabled, false);
  } finally {
    if (savedBaseUrl === undefined) delete process.env.POLARION_BASE_URL;
    else process.env.POLARION_BASE_URL = savedBaseUrl;
    if (savedWritesEnabled === undefined) delete process.env.POLARION_WRITES_ENABLED;
    else process.env.POLARION_WRITES_ENABLED = savedWritesEnabled;
  }
});

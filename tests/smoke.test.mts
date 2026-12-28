import assert from "node:assert/strict";
import { describe, it } from "node:test";

describe("test runner smoke", () => {
  it("runs under single-process node:test with clean env restoration", (t) => {
    const prev = process.env.SMOKE_TEST_VAR;
    t.after(() => {
      if (prev === undefined) {
        delete process.env.SMOKE_TEST_VAR;
      } else {
        process.env.SMOKE_TEST_VAR = prev;
      }
    });
    process.env.SMOKE_TEST_VAR = "ok";
    assert.equal(process.env.SMOKE_TEST_VAR, "ok");
  });
});

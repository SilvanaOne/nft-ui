import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type TimelineGroupDated,
  addTimelineGroup,
  updateTimelineItem,
} from "../src/components/timeline/timeline-state.ts";

describe("timeline group status resolution (B1 & B5)", () => {
  it("marks a finished launch group as success even when non-required privateKeysSaved is warning (B1)", () => {
    let items: TimelineGroupDated[] = addTimelineGroup({
      items: [],
      item: {
        groupId: "deploy",
        status: "waiting",
        title: "Launching collection Demo",
        successTitle: "Collection Demo launched",
        errorTitle: "Failed to launch collection Demo",
        requiredForSuccess: [
          "txPrepared",
          "txSigned",
          "txProved",
          "minted",
        ],
        lines: [
          { lineId: "txPrepared", content: "Built", status: "success" },
          {
            lineId: "privateKeysSaved",
            content: "Continued without downloading key backup",
            status: "warning",
          },
          { lineId: "txSigned", content: "Signed", status: "success" },
          { lineId: "txProved", content: "Proved", status: "success" },
          { lineId: "txSent 1", content: "Sent 1", status: "success" },
          { lineId: "txIncluded 1", content: "Included 1", status: "waiting" },
        ],
      },
    });

    // While txIncluded 1 is still waiting, group stays waiting (even though privateKeysSaved is warning)
    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "txIncluded 1",
        content: "Waiting for inclusion",
        status: "waiting",
      },
    });
    assert.equal(items[0]?.status, "waiting");

    // Once all items are included and minted is emitted, all requiredForSuccess lines are success -> group is success,
    // while privateKeysSaved line itself stays warning (works for both single-item and multi-item batches)
    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "txIncluded 1",
        content: "Included in block",
        status: "success",
      },
    });
    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "minted",
        content: "Transaction confirmed on Mina.",
        status: "success",
      },
    });
    assert.equal(items[0]?.status, "success");
    const keysLine = items[0]?.lines.find(
      (line) => line.lineId === "privateKeysSaved"
    );
    assert.equal(keysLine?.status, "warning");

    // B5: Adding a waiting contractStateVerified line transitions the group back to waiting until finished
    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "contractStateVerified",
        content: "Verifying the contract state on-chain...",
        status: "waiting",
      },
    });
    assert.equal(items[0]?.status, "waiting");

    // When verification succeeds (or warns on indexing lag), group resolves back to success
    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "contractStateVerified",
        content: "Contract state is verified",
        status: "success",
      },
    });
    assert.equal(items[0]?.status, "success");

    // H4: replaceWaitingLines settles stale waiting lines when an unexpected warning occurs
    let interrupted = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "contractStateVerified",
        content: "Verifying...",
        status: "waiting",
      },
    });
    assert.equal(interrupted[0]?.status, "waiting");
    interrupted = updateTimelineItem({
      items: interrupted,
      groupId: "deploy",
      update: {
        lineId: "txProved",
        content: "The response was lost.",
        status: "warning",
      },
      replaceWaitingLines: true,
    });
    assert.equal(interrupted[0]?.status, "warning");
  });

  it("keeps group on warning when a required line warns or no requiredForSuccess is configured", () => {
    let items: TimelineGroupDated[] = addTimelineGroup({
      items: [],
      item: {
        groupId: "deploy",
        status: "waiting",
        title: "Launching",
        requiredForSuccess: ["txPrepared", "txSigned", "txProved", "txSent", "txIncluded"],
        lines: [
          { lineId: "txPrepared", content: "Built", status: "success" },
          { lineId: "txSigned", content: "Signed", status: "success" },
          { lineId: "txProved", content: "Proved", status: "success" },
        ],
      },
    });

    items = updateTimelineItem({
      items,
      groupId: "deploy",
      update: {
        lineId: "txSent",
        content: "The network refused the transaction: Invalid_nonce",
        status: "warning",
      },
    });
    assert.equal(items[0]?.status, "warning");

    // Group without requiredForSuccess stays on warning when any line is warning
    let plain: TimelineGroupDated[] = addTimelineGroup({
      items: [],
      item: {
        groupId: "error",
        status: "waiting",
        title: "Check status",
        lines: [],
      },
    });
    plain = updateTimelineItem({
      items: plain,
      groupId: "error",
      update: {
        lineId: "catch",
        content: "Unknown outcome",
        status: "warning",
      },
    });
    assert.equal(plain[0]?.status, "warning");
  });
});

import type { ReactNode } from "react";

export type TimelineItemStatus = "success" | "error" | "waiting" | "warning";

export type TimelineGroupStatus = TimelineItemStatus | "completed";

export type IsErrorFunction = () => boolean;
export type GetMintStatisticsFunction = () => {
  [key in "success" | "error" | "waiting"]: number;
};

export interface TimeLineItem {
  lineId: string;
  content: ReactNode;
  status: TimelineItemStatus;
}

export interface TimelineGroup {
  groupId: string;
  status: TimelineGroupStatus;
  title: string;
  errorTitle?: string;
  successTitle?: string;
  requiredForSuccess?: string[];
  keepOnTop?: boolean;
  lines: TimeLineItem[];
}

export interface TimelineGroupDated extends TimelineGroup {
  time: number;
}

export function addTimelineGroup(params: {
  item: TimelineGroup;
  items: TimelineGroupDated[];
}): TimelineGroupDated[] {
  const { item, items } = params;
  return [
    ...items,
    {
      ...item,
      lines: [...item.lines],
      time: Date.now(),
    },
  ];
}

export function updateTimelineGroup(params: {
  items: TimelineGroupDated[];
  groupId: string;
  update: Partial<TimelineGroup>;
}): TimelineGroupDated[] {
  const { items, groupId, update } = params;
  return items.map((item) =>
    item.groupId === groupId
      ? {
          ...item,
          ...update,
          lines: update.lines ? [...update.lines] : item.lines,
        }
      : item
  );
}

export function updateTimelineItem(params: {
  items: TimelineGroupDated[];
  groupId: string;
  update: TimeLineItem;
  replaceWaitingLines?: boolean;
}): TimelineGroupDated[] {
  const { items, groupId, update, replaceWaitingLines = false } = params;
  return items.map((item) => {
    if (item.groupId !== groupId) return item;

    const baseLines = replaceWaitingLines
      ? item.lines.filter(
          (line) => line.lineId === update.lineId || line.status !== "waiting"
        )
      : item.lines;

    const index = baseLines.findIndex(
      (line) => line.lineId === update.lineId
    );
    const nextLines =
      index === -1
        ? [...baseLines, update]
        : baseLines.map((line, i) => (i === index ? update : line));

    const hasError = nextLines.some((line) => line.status === "error");
    const hasWaiting = nextLines.some((line) => line.status === "waiting");
    const hasWarning = nextLines.some((line) => line.status === "warning");

    let nextStatus: TimelineGroupStatus;
    if (hasError) {
      nextStatus = "error";
    } else if (hasWaiting) {
      nextStatus = "waiting";
    } else if (item.requiredForSuccess && item.requiredForSuccess.length > 0) {
      const allRequiredSuccess = item.requiredForSuccess.every(
        (requiredLineId) => {
          const line = nextLines.find((l) => l.lineId === requiredLineId);
          return Boolean(line && line.status === "success");
        }
      );
      if (allRequiredSuccess) {
        nextStatus = "success";
      } else if (hasWarning) {
        nextStatus = "warning";
      } else {
        nextStatus = "waiting";
      }
    } else {
      nextStatus = hasWarning ? "warning" : "success";
    }

    return {
      ...item,
      lines: nextLines,
      status: nextStatus,
    };
  });
}

export function deleteTimelineGroup(params: {
  items: TimelineGroupDated[];
  groupId: string;
}): TimelineGroupDated[] {
  const { items, groupId } = params;
  return items.filter((item) => item.groupId !== groupId);
}

"use client";

import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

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
}): TimelineGroupDated[] {
  const { items, groupId, update } = params;
  return items.map((item) => {
    if (item.groupId !== groupId) return item;

    const index = item.lines.findIndex(
      (line) => line.lineId === update.lineId
    );
    const nextLines =
      index === -1
        ? [...item.lines, update]
        : item.lines.map((line, i) => (i === index ? update : line));

    let nextStatus: TimelineGroupStatus = nextLines.some(
      (line) => line.status === "error"
    )
      ? "error"
      : nextLines.some((line) => line.status === "warning")
        ? "warning"
        : nextLines.some((line) => line.status === "waiting")
          ? "waiting"
          : "success";

    if (nextStatus === "success" && item.requiredForSuccess) {
      const allRequiredSuccess = item.requiredForSuccess.every(
        (requiredLineId) => {
          const line = nextLines.find((l) => l.lineId === requiredLineId);
          return Boolean(line && line.status === "success");
        }
      );
      if (!allRequiredSuccess) {
        nextStatus = "waiting";
      }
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

export interface TimeLineProps {
  items: TimelineGroupDated[];
  dark?: boolean;
  headingLevel?: "h2" | "h3";
  className?: string;
  onClose?: () => void;
}

const STATUS_META: Record<
  TimelineGroupStatus,
  {
    label: string;
    cardBorder: string;
    badgeClass: string;
    icon: ReactNode;
  }
> = {
  waiting: {
    label: "In progress",
    cardBorder: "border-blue-200 dark:border-blue-800/70",
    badgeClass:
      "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200",
    icon: (
      <Loader2
        aria-hidden="true"
        className="h-5 w-5 animate-spin text-blue-600 motion-reduce:animate-none dark:text-blue-300"
      />
    ),
  },
  warning: {
    label: "Check status",
    cardBorder: "border-amber-300 dark:border-amber-700",
    badgeClass:
      "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    icon: (
      <AlertCircle
        aria-hidden="true"
        className="h-5 w-5 text-amber-600 dark:text-amber-300"
      />
    ),
  },
  success: {
    label: "Completed",
    cardBorder: "border-emerald-200 dark:border-emerald-800/70",
    badgeClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200",
    icon: (
      <CheckCircle2
        aria-hidden="true"
        className="h-5 w-5 text-emerald-600 dark:text-emerald-300"
      />
    ),
  },
  completed: {
    label: "Completed",
    cardBorder: "border-emerald-200 dark:border-emerald-800/70",
    badgeClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200",
    icon: (
      <CheckSquare
        aria-hidden="true"
        className="h-5 w-5 text-emerald-600 dark:text-emerald-300"
      />
    ),
  },
  error: {
    label: "Error",
    cardBorder: "border-red-300 dark:border-red-800",
    badgeClass: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-200",
    icon: (
      <XCircle
        aria-hidden="true"
        className="h-5 w-5 text-red-600 dark:text-red-300"
      />
    ),
  },
};

function formatTime(time: number, currentTime: number): string {
  if (time > currentTime) return "0:00";
  const timePassed = Math.floor((currentTime - time) / 1000);
  const minutes = Math.floor(timePassed / 60);
  const seconds = timePassed % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function TimeLine({
  items,
  dark,
  headingLevel = "h2",
  className,
  onClose,
}: TimeLineProps) {
  const Heading = headingLevel;
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  const hasWaiting = items.some((item) => item.status === "waiting");

  useEffect(() => {
    if (!hasWaiting) return;
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [hasWaiting]);

  const sortedItems = useMemo(() => {
    if (!items || items.length === 0) return [];
    return [...items].reverse().sort((a, b) => {
      if (a.keepOnTop && !b.keepOnTop) return -1;
      if (!a.keepOnTop && b.keepOnTop) return 1;
      if (a.status === "waiting" && b.status !== "waiting") return -1;
      if (a.status !== "waiting" && b.status === "waiting") return 1;
      return b.time - a.time;
    });
  }, [items]);

  function timelineItemsList(lines: TimeLineItem[]): ReactNode {
    if (lines.length === 0) return null;
    if (lines.length === 1) {
      const first = lines[0];
      if (!first) return null;
      return (
        <span
          className={
            first.status === "error"
              ? "font-medium text-red-700 dark:text-red-300"
              : first.status === "warning"
                ? "font-medium text-amber-800 dark:text-amber-200"
                : undefined
          }
        >
          {first.content}
        </span>
      );
    }
    return (
      <ul className="list-disc space-y-1.5 pl-5">
        {lines.map((line) => (
          <li
            key={line.lineId}
            className={
              line.status === "error"
                ? "font-medium text-red-700 dark:text-red-300"
                : line.status === "warning"
                  ? "font-medium text-amber-800 dark:text-amber-200"
                  : undefined
            }
          >
            {line.content}
          </li>
        ))}
      </ul>
    );
  }

  function groupTitle(group: TimelineGroup): ReactNode {
    if (group.status === "error") return group.errorTitle ?? group.title;
    if (group.status === "success") return group.successTitle ?? group.title;
    return group.title;
  }

  return (
    <div className={className ? `space-y-4 ${className}` : "space-y-4"}>
      {onClose && (
        <div className="flex justify-end">
          <button
            type="button"
            aria-label="Close transaction timeline"
            className="inline-flex items-center justify-center rounded-lg border border-jacarta-100 p-2 text-jacarta-600 transition-colors hover:border-accent hover:bg-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-jacarta-600 dark:text-jacarta-200"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {sortedItems.map((elm) => {
        const meta = STATUS_META[elm.status];
        return (
          <div
            key={elm.groupId}
            className={`relative flex flex-col gap-3 rounded-2.5xl border bg-white p-4 sm:flex-row sm:items-start sm:justify-between ${
              meta.cardBorder
            } ${dark === true ? "dark:bg-jacarta-900" : "dark:bg-jacarta-800"}`}
          >
            <div className="min-w-0 flex-1" aria-live="polite">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Heading className="font-display text-base font-semibold text-jacarta-700 dark:text-white">
                  {groupTitle(elm)}
                </Heading>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                >
                  {meta.label}
                </span>
              </div>
              <div className="break-words text-sm text-jacarta-600 dark:text-jacarta-200">
                {timelineItemsList(elm.lines)}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
              <div className="rounded-full p-1">{meta.icon}</div>
              {elm.status === "waiting" && (
                <span
                  aria-hidden="true"
                  className="block text-xs tabular-nums text-jacarta-500 dark:text-jacarta-300"
                >
                  {formatTime(elm.time, currentTime)}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

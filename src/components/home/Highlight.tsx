import type React from "react";

interface HighlightProps {
  text: string;
  query?: string;
}

const Highlight: React.FC<HighlightProps> = ({ text, query = "" }) => {
  const trimmed = query.trim();
  if (!trimmed || !text) {
    return <>{text}</>;
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const segments: Array<{ key: string; value: string; match: boolean }> = [];

  let cursor = 0;
  while (cursor < text.length) {
    const matchIndex = lowerText.indexOf(lowerQuery, cursor);
    if (matchIndex === -1) {
      segments.push({
        key: `t-${cursor}`,
        value: text.slice(cursor),
        match: false,
      });
      break;
    }
    if (matchIndex > cursor) {
      segments.push({
        key: `t-${cursor}`,
        value: text.slice(cursor, matchIndex),
        match: false,
      });
    }
    const end = matchIndex + trimmed.length;
    segments.push({
      key: `m-${matchIndex}`,
      value: text.slice(matchIndex, end),
      match: true,
    });
    cursor = end;
  }

  return (
    <>
      {segments.map((seg) =>
        seg.match ? (
          <mark
            key={seg.key}
            className="rounded-xs bg-highlightBg px-0.5 text-highlightText"
          >
            {seg.value}
          </mark>
        ) : (
          <span key={seg.key}>{seg.value}</span>
        )
      )}
    </>
  );
};

export default Highlight;

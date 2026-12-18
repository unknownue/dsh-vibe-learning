import React from "react";

/** Sidebar panel glyph: a lightbulb over a sketched diagram line, in currentColor. */
export function SidebarIcon(props: { size?: number; active?: boolean }): React.ReactElement {
  const size = props.size ?? 16;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ display: "block" }}>
      <path
        d="M8 1.9a3.6 3.6 0 0 0-2.1 6.5c.4.3.6.7.6 1.1v.6h3v-.6c0-.4.2-.8.6-1.1A3.6 3.6 0 0 0 8 1.9Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M6.6 11.6h2.8M7.1 13.4h1.8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M13.1 3.2 14 2.4M13.9 6.4h1.2M2.9 3.2 2 2.4M2.1 6.4H.9" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

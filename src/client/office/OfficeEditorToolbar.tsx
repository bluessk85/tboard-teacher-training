import type { ReactNode } from "react";
import "./officeToolbar.css";

/** Compact title and file actions only. Format-specific ribbons remain in their editor. */
export function OfficeEditorToolbar({ back, kind, name, ready, status, actions, connection }: {
  back: ReactNode; kind: string; name: string; ready: boolean; status: string;
  actions: ReactNode; connection?: ReactNode;
}) {
  return <header className="office-editor-titlebar" role="group" aria-label="오피스 도구막대">
    {back}
    <div className="office-editor-document" title={name}>
      <span className="office-editor-kind" aria-hidden="true">{kind}</span>
      <strong>{name}</strong>
      <span className={`office-editor-indicator ${ready ? "ready" : ""}`} role="img" title={status} aria-label={status} />
    </div>
    <div className="office-editor-actions">{actions}</div>
    {connection}
  </header>;
}

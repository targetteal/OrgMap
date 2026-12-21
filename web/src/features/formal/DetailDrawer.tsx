import { X } from "lucide-react";
import type { ReactNode } from "react";
import "./formal.css";

export function DetailDrawer({
  headingId,
  panelId,
  title,
  kicker,
  closeLabel,
  onClose,
  action,
  children,
}: {
  headingId: string;
  panelId?: string;
  title: string;
  kicker?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      className="formal-drawer formal-detail-drawer"
      id={panelId}
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !event.currentTarget.querySelector(":popover-open")) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="formal-detail-header">
        <div>
          {kicker && <div className="formal-detail-kicker">{kicker}</div>}
          <h2 id={headingId} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <div className="formal-detail-actions">
          {action}
          <button
            className="formal-detail-icon"
            type="button"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="formal-detail-body">{children}</div>
    </aside>
  );
}

import { BookOpen, Hash, PanelsTopLeft } from "lucide-react";

// This surface can be shown before any grant exists. Keep its geometry
// independent of the number of rooms, messages, members and records.
export function WorkspaceSurface({
  area,
  detail = false,
}: {
  area: "chat" | "pages" | "boards" | "workspace";
  detail?: boolean;
}) {
  return (
    <div
      className="continuity-surface"
      data-area={area}
      data-detail={detail || undefined}
      aria-hidden="true"
    >
      {area !== "workspace" && (
        <div className="continuity-list">
          <div>
            <i />
          </div>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i}>
              {area === "chat" ? (
                <Hash />
              ) : area === "pages" ? (
                <BookOpen />
              ) : (
                <PanelsTopLeft />
              )}
              <i />
            </div>
          ))}
        </div>
      )}
      <div className="continuity-panel">
        <div className="continuity-heading">
          {area === "chat" && <Hash />}
          <i />
        </div>
        <div className="continuity-rows">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i}>
              <i />
              <i />
            </div>
          ))}
        </div>
        {area === "chat" && <div className="privacy-compose" />}
      </div>
    </div>
  );
}

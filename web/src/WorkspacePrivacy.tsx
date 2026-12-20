import { Bell, BookOpen, Hash, Mail, MessagesSquare, PanelsTopLeft, Search } from "lucide-react";
import { OrgMapBrand } from "./OrgMapBrand";

// Static, inert geometry only. Never mirror titles, avatars, messages, DOM
// snapshots or any other tenant content while the viewer is unknown.
export function WorkspacePrivacy() {
  return (
    <div className="workspace-privacy" aria-hidden="true">
      <div className="privacy-rail"><OrgMapBrand variant="symbol" /></div>
      <div className="privacy-bar">
        <MessagesSquare /><i /><BookOpen /><i /><PanelsTopLeft /><i />
        <Search /><Bell /><i />
      </div>
      <div className="privacy-body">
        <div className="privacy-list">
          <div><i /></div>
          <div><Mail /><i /></div>
          <div><Hash /><i /></div>
          <div><Hash /><i /></div>
        </div>
        <div className="privacy-conversation">
          <div><Hash /><i /></div>
          <div className="privacy-compose" />
        </div>
      </div>
    </div>
  );
}

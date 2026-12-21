import { Bell, BookOpen, MessagesSquare, PanelsTopLeft, Search } from "lucide-react";
import { OrgMapBrand } from "./OrgMapBrand";
import { WorkspaceSurface } from "./WorkspaceSurface";

export function WorkspacePrivacy() {
  return (
    <div className="workspace-privacy" aria-hidden="true">
      <div className="privacy-rail"><OrgMapBrand variant="symbol" /></div>
      <div className="privacy-bar">
        <MessagesSquare /><i /><BookOpen /><i /><PanelsTopLeft /><i />
        <Search /><Bell /><i />
      </div>
      <div className="privacy-body">
        <WorkspaceSurface area="workspace" />
        <WorkspaceSurface area="chat" />
      </div>
    </div>
  );
}

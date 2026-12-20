import { ArrowUpRight, Circle, CircleCheck, type LucideIcon } from "lucide-react";
import { Button } from "../../ui";

type Props = {
  name: string;
  description: string;
  Icon: LucideIcon;
  active: boolean;
  canManage: boolean;
  busy: boolean;
  onChange: () => void;
  onOpen: () => void;
  language: "pt" | "en";
};

export function ToolCard({ name, description, Icon, active, canManage, busy, onChange, onOpen, language }: Props) {
  const pt = language === "pt";
  const action = active ? (pt ? "Desativar" : "Disable") : (pt ? "Ativar" : "Enable");
  const StatusIcon = active ? CircleCheck : Circle;
  return <article className="admin-tool-card" data-active={active}>
    <div className="admin-tool-card-top">
      <span className="admin-feature-icon"><Icon size={23} aria-hidden="true" /></span>
      <span className="admin-tool-status"><StatusIcon size={14} aria-hidden="true" />{active ? (pt ? "Ativo" : "Enabled") : (pt ? "Inativo" : "Disabled")}</span>
    </div>
    <h3>{name}</h3>
    <p>{description}</p>
    <div className="admin-tool-actions">
      {active && <Button onClick={onOpen} ariaLabel={(pt ? "Abrir " : "Open ") + name}>{pt ? "Abrir" : "Open"} <ArrowUpRight size={14} aria-hidden="true" /></Button>}
      {canManage && <Button disabled={busy} className={active ? "admin-tool-change" : "primary"} onClick={onChange} ariaLabel={action + " " + name}>{action}</Button>}
    </div>
  </article>;
}

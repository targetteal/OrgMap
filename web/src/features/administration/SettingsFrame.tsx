import { ChevronDown, ChevronRight, House, Search, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { findSettings, settingsAreas } from "./settings-catalog";
import { organizationSection, settingsHome } from "./settings-navigation";
import "./settings-frame.css";
import "./admin-interiors.css";

function selectedPath(context: FeatureContext) {
  const path = context.path.split(/[?#]/, 1)[0].replace(/\/$/, "");
  if (path === "/administration/settings") {
    const section = organizationSection(context.path, context.hash);
    return path + (section === "organization" ? "" : "#" + section);
  }
  if (path === "/structure/advanced") {
    const hash = (context.hash || "#role-templates").replace(/^#/, "");
    return path + "#" + (["fields", "indicators", "history"].includes(hash) ? hash : "role-templates");
  }
  if (path === "/settings/governance-model") {
    return path + (["#essential", "#circle-options"].includes(context.hash ?? "") ? context.hash : "");
  }
  if (path === "/interoperability" || path.startsWith("/interoperability/")) return "/interoperability#connections";
  if (path === "/assistant") return "/assistant#instructions";
  return path;
}

export function SettingsFrame({ context, children }: { context: FeatureContext; children?: ReactNode }) {
  const { locale } = useLocalization();
  const language = locale === "pt-BR" ? 0 : 1;
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [overviewArea, setOverviewArea] = useState<string>();
  const mobile = useRef<HTMLDetailsElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLUListElement>(null);
  const active = selectedPath(context);
  const owner = context.bootstrap.membership.orgRole === "OWNER";
  const areas = settingsAreas.map(area => ({ ...area, pages: area.pages.filter(page => !page.owner || owner) }));
  const area = areas.find(item => item.pages.some(page => page.path === active));
  const expandedArea = expanded ?? area?.id;
  const results = findSettings(search, areas, language);
  const overview = language ? "Overview" : "Visão geral";
  const navLabel = language ? "Organization settings" : "Configurações da organização";
  const searchLabel = language ? "Search settings" : "Buscar configuração";

  useEffect(() => {
    if (mobile.current) mobile.current.open = false;
    setSearch("");
    setExpanded(undefined);
    setOverviewArea(undefined);
  }, [active, context.organizationId, context.path]);

  function go(event: MouseEvent<HTMLAnchorElement>, target: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (target === active && target === context.path + (context.hash ?? "")) {
      setSearch("");
      if (mobile.current) mobile.current.open = false;
      return;
    }
    context.navigate(target);
  }

  function anchor(path: string, content: ReactNode, className?: string, trackCurrent = true) {
    return <a href={path} className={className} aria-current={trackCurrent && active === path ? "page" : undefined}
      onClick={event => go(event, path)}>{content}</a>;
  }

  function menu(prefix: string) {
    return <>
      {anchor(settingsHome, <><House size={17} /><span>{overview}</span></>, "settings-main-link")}
      {areas.map(group => (
        <div key={group.id} className="settings-area">
          <button type="button" className={"settings-main-link" + (area?.id === group.id ? " current-area" : "")}
            aria-expanded={expandedArea === group.id} aria-controls={prefix + group.id}
            onClick={() => setExpanded(expandedArea === group.id ? "" : group.id)}>
            <group.Icon size={17} aria-hidden="true" /><span>{group.title[language]}</span>
            {expandedArea === group.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          <ul className="settings-subnav" id={prefix + group.id} hidden={expandedArea !== group.id}>
            {group.pages.map(page => <li key={page.path}>{anchor(page.path, page.title[language])}</li>)}
          </ul>
        </div>
      ))}
      {anchor("/account/general", <><UserRound size={17} /><span>{language ? "My account" : "Minha conta"}</span></>, "settings-main-link settings-account-link")}
    </>;
  }

  return <div className="settings-frame"><div className="settings-frame-wrap"><div className="settings-frame-layout">
    <nav className="settings-frame-nav" aria-label={navLabel}>{menu("settings-desktop-")}</nav>
    <details ref={mobile} className="settings-mobile-menu">
      <summary><span>{area?.pages.find(page => page.path === active)?.title[language] ?? overview}</span><ChevronDown size={17} /></summary>
      <nav aria-label={navLabel}>{menu("settings-mobile-")}</nav>
    </details>
    <div className="settings-frame-content">
      <form className="settings-search" role="search" onSubmit={event => {
        event.preventDefault();
        if (results.length === 1) context.navigate(results[0].page.path);
        if (results.length > 1) resultList.current?.querySelector("a")?.focus();
      }} onKeyDown={event => {
        if (event.key === "Escape" && search) {
          event.preventDefault();
          setSearch("");
          searchInput.current?.focus();
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const links = Array.from(resultList.current?.querySelectorAll("a") ?? []);
        if (!links.length) return;
        event.preventDefault();
        const current = links.findIndex(link => link === document.activeElement);
        const index = event.key === "ArrowDown" ? Math.min(current + 1, links.length - 1)
          : current === -1 ? links.length - 1 : current - 1;
        const focusTarget = index < 0 ? searchInput.current : links[index];
        focusTarget?.focus();
      }}>
        <label><Search size={17} aria-hidden="true" /><input ref={searchInput} type="search" aria-label={searchLabel}
          placeholder={searchLabel} value={search} onChange={event => setSearch(event.target.value)} /></label>
        {search.trim() && <div className="settings-search-results">
          {results.length ? <ul ref={resultList}>{results.map(({ area: group, page }) =>
            <li key={page.path}>{anchor(page.path, <><strong>{page.title[language]}</strong><small>{group.title[language]}</small></>)}</li>)}</ul>
            : <p role="status">{language ? "No settings found." : "Nenhuma configuração encontrada."}</p>}
        </div>}
      </form>
      {active === settingsHome ? <div className="settings-overview">
        <header><h1>{navLabel}</h1><p>{context.bootstrap.organization.name}</p></header>
        <div className="settings-area-grid">{areas.map(group => <section key={group.id} className="settings-overview-card">
          <header><span className="settings-overview-icon"><group.Icon size={19} /></span><div>
            <h2>{group.pages.length <= 3 ? group.title[language] :
              <button type="button" className="settings-overview-toggle" aria-expanded={overviewArea === group.id}
                onClick={() => setOverviewArea(overviewArea === group.id ? undefined : group.id)}>{group.title[language]}
                {overviewArea === group.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>}</h2><p>{group.description[language]}</p>
          </div></header>
          <ul>{(overviewArea === group.id ? group.pages : group.pages.slice(0, 3)).map(page => <li key={page.path}>{anchor(page.path, page.title[language])}</li>)}</ul>
        </section>)}</div>
      </div> : children}
    </div>
  </div></div></div>;
}

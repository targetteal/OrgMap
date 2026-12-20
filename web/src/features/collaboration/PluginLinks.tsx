import { shellTranslator } from "../../shell-messages";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MessagesSquare, BookOpen, PanelsTopLeft, Blocks, ClipboardCheck } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { Button } from "../../ui";
import { ids, paths, pluginNames, pluginOf } from "./metadata";
import { service, type Catalog } from "./model";
import { resourceLocations } from "./RoomVisits";
import { channelLocations, channelReturn } from "./channelReturn";

const icons = { chat: MessagesSquare, pages: BookOpen, boards: PanelsTopLeft };
export function PluginLinks({
  context: c,
  close,
}: {
  context: FeatureContext;
  close: () => void;
}) {
  const lastResource = useRef<Partial<Record<"pages" | "boards", string>>>({});
  const lastChannel = useRef<string | undefined>(undefined);
  const [active, set] = useState<Catalog["enabled"]>();
  const [deliberation, setDeliberation] = useState(false);
  const chatEnabled = active?.includes("chat");
  useLayoutEffect(() => {
    lastChannel.current = undefined;
    lastResource.current = {};
  }, [
    c.organizationId,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
    c.session.account.id,
  ]);
  useLayoutEffect(() => {
    if (chatEnabled === false) lastChannel.current = undefined;
    if (pluginOf(c.path) !== "chat" || chatEnabled === false) return;
    lastChannel.current = channelReturn(c.path);
  }, [c.path, chatEnabled]);
  useLayoutEffect(() => {
    if (pluginOf(c.path) !== "chat" || chatEnabled === false) return;
    channelLocations.set(c, (path) => {
      lastChannel.current = path ? channelReturn(path) : undefined;
    });
    return () => {
      channelLocations.delete(c);
    };
  }, [c, chatEnabled]);
  useLayoutEffect(() => {
    const plugin = pluginOf(c.path);
    if (!plugin || plugin === "chat") return;
    resourceLocations.set(c, (path) => {
      lastResource.current[plugin] = path;
    });
    return () => {
      resourceLocations.delete(c);
    };
  }, [c]);
  useLayoutEffect(() => {
    if (!active) return;
    for (const plugin of ["boards", "pages"] as const)
      if (!active.includes(plugin)) delete lastResource.current[plugin];
  }, [active]);
  useEffect(() => {
    let pending: AbortController | undefined;
    const load = () => {
      if (document.hidden) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void service(c)
        .get<Pick<Catalog, "enabled">>("/plugins", controller.signal)
        .then(
          (x) => {
            if (!controller.signal.aborted) set(x.enabled);
          },
          () => {
            if (!controller.signal.aborted) set([]);
          },
        );
      void c
        .api<{ enabled: boolean }>(
          "/organizations/" + c.organizationId + "/deliberations/plugins",
          { signal: controller.signal },
        )
        .then(
          (result) => {
            if (!controller.signal.aborted) setDeliberation(result.data.enabled);
          },
          () => {
            if (!controller.signal.aborted) setDeliberation(false);
          },
        );
    };
    load();
    window.addEventListener("orgmap:plugins", load);
    window.addEventListener("focus", load);
    const timer = setInterval(load, 30000);
    return () => {
      pending?.abort();
      clearInterval(timer);
      window.removeEventListener("orgmap:plugins", load);
      window.removeEventListener("focus", load);
    };
  }, [c.organizationId, c.bootstrap.membership.id]);
  function link(path: string, label: string, Icon: typeof Blocks) {
    const current =
      c.path.split(/[?#]/)[0] === path || c.path.startsWith(path + "/");
    return (
      <Button
        key={path}
        className={"nav-item " + (current ? "selected" : "")}
        title={label}
        ariaCurrent={current ? "page" : undefined}
        onClick={() => {
          const plugin = pluginOf(path);
          const resume =
            plugin === "chat"
              ? lastChannel.current
              : plugin && lastResource.current[plugin];
          c.navigate(current ? path : (resume ?? path));
          close();
        }}
      >
        <Icon size={18} />
        <span>{label}</span>
      </Button>
    );
  }
  if (!active) return null;
  return (
    <>
      {ids
        .filter((k) => active.includes(k))
        .map((k) => link(paths[k], pluginNames[k], icons[k]))}
      {deliberation && link("/deliberations", shellTranslator(c.accountPreferences?.locale ?? "pt-BR")("deliberations"), ClipboardCheck)}
      {!active.length &&
        !deliberation &&
        c.bootstrap.membership.orgRole === "OWNER" &&
        link("/plugins", "Ativar plugins", Blocks)}
    </>
  );
}
export { CircleSpaces } from "./CircleSpaces";

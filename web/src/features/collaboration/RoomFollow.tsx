import { useEffect, useState } from "react";
import { BellPlus, BellRing } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { platformTranslator } from "../platform/messages";
import { notificationLocale } from "../platform/notification-presentation";

export function RoomFollow({ c, id }: { c: FeatureContext; id: string }) {
  const path =
    "/organizations/" +
    c.organizationId +
    "/platform/resources/collaboration-room/" +
    id;
  const [state, set] = useState<{
    enabled: boolean;
    locale: string;
    busy: boolean;
  }>();
  useEffect(() => {
    const req = new AbortController();
    void c
      .api<{
        following: boolean;
        actions: { follow: boolean };
        locale: string;
      }>(path + "/capabilities", { signal: req.signal })
      .then(({ data }) => {
        if (!req.signal.aborted && data.actions.follow)
          set({ enabled: data.following, locale: data.locale, busy: false });
      })
      .catch(() => {
        if (!req.signal.aborted) set(undefined);
      });
    return () => req.abort();
  }, [c.api, path]);
  if (!state) return null;
  const t = platformTranslator(notificationLocale(state.locale, "pt-BR"));
  const label = t(
    state.enabled ? "notificationUnfollow" : "notificationFollow",
  );
  const Icon = state.enabled ? BellRing : BellPlus;
  async function toggle() {
    if (!state || state.busy) return;
    set({ ...state, busy: true });
    try {
      const { data } = await c.api<{ enabled: boolean }>(path + "/follow", {
        method: "POST",
        body: { enabled: !state.enabled },
      });
      set({ ...state, busy: false, enabled: data.enabled });
      c.notify(t("notificationFollowSaved"));
    } catch {
      set({ ...state, busy: false });
      c.notify(t("notificationFailed"));
    }
  }
  return (
    <button
      aria-label={label}
      title={label}
      type="button"
      aria-pressed={state.enabled}
      disabled={state.busy}
      onClick={() => void toggle()}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}

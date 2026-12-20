import { useEffect, useState, type ComponentType } from "react";

// React.lazy can suspend again on a fulfilled dynamic import. Start loading
// alongside the room and render as soon as both reads finish, without showing
// a Suspense fallback for an editor that is already in memory.
export function roomEditor<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
) {
  let loaded: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  function preload() {
    pending ??= load().then(
      (component) => (loaded = component),
      (error) => {
        pending = undefined;
        throw error;
      },
    );
    return pending;
  }
  function Editor(props: Props) {
    const [Component, setComponent] = useState(() => loaded);
    const [failed, fail] = useState<{ error: unknown }>();
    useEffect(() => {
      if (Component) return;
      let active = true;
      void preload().then(
        (editor) => {
          if (active) setComponent(() => editor);
        },
        (error) => {
          if (active) fail({ error });
        },
      );
      return () => {
        active = false;
      };
    }, [Component]);
    if (failed) throw failed.error;
    return Component ? (
      <Component {...props} />
    ) : (
      <p role="status">Abrindo espaço…</p>
    );
  }
  return { Editor, preload };
}

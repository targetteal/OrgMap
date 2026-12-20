import type { FeatureComponent, FeatureDefinition } from "../feature-contract";
import { feature as collaborationPluginSettings } from "./collaboration/Settings";
import { DeliberationPluginCard } from "./deliberation/PluginCard";

const CollaborationSettings = collaborationPluginSettings.Component!;

/** `/plugins` hosts one card block per plugin domain; collaboration owns the first three. */
export const PluginsPage: FeatureComponent = ({ context }) => (
  <>
    <CollaborationSettings context={context} />
    <DeliberationPluginCard context={context} />
  </>
);

export const feature: FeatureDefinition = {
  id: "plugins",
  module: "platform",
  matches: (path) => path === "/plugins",
  label: "Plugins",
  Component: PluginsPage,
};

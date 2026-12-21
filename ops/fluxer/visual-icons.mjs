// Only replace glyphs in the embedded controls. Leave standalone Fluxer,
// custom emoji, logos, role indicators, shortcut handling and tooltips intact.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const controls = {
  "app/components/layout": [
    "ChannelItem", "ChannelListContent", "FavoritesChannelListContent", "GenericChannelItem",
    "GuildHeader", "MobileBottomNav", "UserArea", "VoiceParticipantItem", "VoiceStateIcons",
  ],
  "app/components/floating": ["UserAreaPopout", "UserAreaAccountSwitchMenu"],
  "guild/components/popouts": ["GuildHeaderPopout"],
  "channel/components": [
    "ChannelHeader", "LexicalChannelTextareaContent", "MemberListItem", "MessageActionBottomSheet",
    "VoiceMessageRecorder", "message_search_bar/MessageSearchBar",
    "channel_header_components/CallButtons", "channel_header_components/ChannelNotificationSettingsButton",
    "channel_header_components/ChannelPinsButton", "channel_header_components/UpdaterIcon",
    "textarea/MobileTextareaPlusBottomSheet", "textarea/TextareaButtons",
    "textarea/TextareaContextMenu", "textarea/TextareaPlusMenu",
  ],
  "threads/components": ["ThreadSidePanel", "ThreadHeaderButtons"],
  "voice/components": [
    "VoiceCallCornerControls", "VoiceControlBar", "voice_connection_status/AudioProcessingButton",
    "voice_connection_status/EndpointCopyBadge", "voice_connection_status/LocalParticipantControls",
    "voice_connection_status/VoiceConnectionStatusInner", "voice_connection_status/VoiceDetailsPopout",
  ],
};

const glyphs = {
  CaretDown: "ChevronDown", CaretUp: "ChevronUp", ChatTeardrop: "MessageSquare",
  Gear: "Settings", Plus: "Plus", UserPlus: "UserPlus", Users: "Users", DotsThree: "Ellipsis",
  Bell: "Bell", BellSlash: "BellOff", House: "House", Shield: "Shield",
  Microphone: "Mic", MicrophoneSlash: "MicOff", SpeakerHigh: "Volume2", SpeakerSlash: "VolumeX",
  Desktop: "Monitor", DeviceMobile: "Smartphone", VideoCamera: "Video", VideoCameraSlash: "VideoOff",
  ArrowLineUp: "ArrowUpToLine", EyeSlash: "EyeOff", List: "Menu", MagnifyingGlass: "Search",
  Pencil: "Pencil", Phone: "Phone", PhoneX: "PhoneOff", Star: "Star", PushPin: "Pin",
  ArrowClockwise: "RefreshCw", ArrowCounterClockwise: "Undo2", DownloadSimple: "Download",
  X: "X", ChartBarHorizontal: "ChartBar", Gift: "Gift", Paperclip: "Paperclip", UploadSimple: "Upload",
  ImageSquare: "Image", PaperPlaneRight: "Send", Smiley: "Smile", Sticker: "Sticker",
  ClipboardText: "ClipboardList", Copy: "Copy", Scissors: "Scissors", Selection: "SquareDashed",
  DoorOpen: "DoorOpen", FolderPlus: "FolderPlus", PlusCircle: "CirclePlus", SignOut: "LogOut",
  Trash: "Trash2", UserCircle: "CircleUser", ArrowSquareOut: "ExternalLink", MonitorArrowUp: "ScreenShare",
  Waveform: "AudioLines", LockSimple: "Lock", LockSimpleOpen: "LockOpen", Camera: "Camera",
  CameraSlash: "CameraOff", MonitorPlay: "MonitorPlay", ChartLine: "ChartLine",
  IdentificationBadge: "Contact", Info: "Info", UsersThree: "Users", Check: "Check",
  Crown: "Crown", ArrowsOutSimple: "Maximize2",
};

export function patchVisualIcons(root) {
  const src = new URL("fluxer_app/src/", root);
  const lucide = createRequire(import.meta.url)("lucide-react");
  const iconFile = new URL("orgmap-icons.tsx", src);
  const source = readFileSync(iconFile, "utf8");
  // The pinned Lucide build already generates this licensed, dependency-free
  // module. Reuse its renderer and add only the missing paths.
  const table = /^(const icons:.*?=)(\{.*\});$/m;
  const match = source.match(table);
  if (!match) throw Error("ORGMAP_ICON_TABLE_MISSING");
  const nodes = JSON.parse(match[2]);
  for (const key of new Set(["Mail", ...Object.values(glyphs)])) {
    nodes[key] ??= lucide[key]?.render?.({}, null)?.props?.iconNode;
    if (!nodes[key]?.length) throw Error("ORGMAP_ICONS_EXTRACTION_FAILED:" + key);
  }
  writeFileSync(iconFile, source
    .replace(table, () => match[1] + JSON.stringify(nodes) + ";")
    .replace('strokeWidth="1.8"', 'strokeWidth="1.7" data-orgmap-glyph={name}'));

  const names = new Set();
  for (const [folder, files] of Object.entries(controls)) {
    for (const name of files) {
      const path = new URL("features/" + folder + "/" + name + ".tsx", src);
      const input = readFileSync(path, "utf8");
      const output = input.replace(
        /import\s*\{([^{}]+)\}\s*from '(@phosphor-icons\/react|@app\/orgmap-control-icons)'/g,
        (statement, items, module) => {
          // Preserve the original insertion marker of the sidebar adapter.
          if (items.includes("as AddSpaceIcon")) return statement;
          for (const item of items.split(",")) {
            const key = item.trim().split(/\s+as\s+/)[0];
            if (key) names.add(key);
          }
          return statement.replace(module, "@app/orgmap-control-icons");
        },
      );
      if (input !== output) writeFileSync(path, output);
    }
  }

  // Named imports keep the existing tree shaking and preserve specialized
  // symbols (for example the GIF mark) when no equivalent exists.
  const mapped = [], native = [], declarations = [];
  for (const name of [...names].sort()) {
    const key = glyphs[name.replace(/Icon$/, "")];
    if (!key) native.push(name);
    else {
      mapped.push(name + " as Original" + name);
      declarations.push("export const " + name + " = embedded ? mare." + key + " : Original" + name + ";");
    }
  }
  writeFileSync(new URL("orgmap-control-icons.ts", src), [
    "import {mare} from '@app/orgmap-icons';",
    "import {" + mapped.join(", ") + "} from '@phosphor-icons/react';",
    "export {" + native.join(", ") + "} from '@phosphor-icons/react';",
    "const embedded = typeof window !== 'undefined' && window.parent !== window;",
    ...declarations, "",
  ].join("\n"));
}

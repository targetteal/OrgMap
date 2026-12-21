export const governanceComposer = "fluxer_app/src/features/channel/components/LexicalChannelTextareaContent.tsx";
const menuRoot = "fluxer_app/src/features/channel/components/textarea/";
export const governanceMenus = [
  [menuRoot + "TextareaPlusMenu.tsx", addDesktopAction],
  [menuRoot + "MobileTextareaPlusBottomSheet.tsx", addMobileAction],
];

function integrate(raw, anchor, replacement) {
  if (raw.includes(replacement)) return raw;
  if (raw.split(anchor).length !== 2)
    throw Error("Revise o ponto de integração do menu Fluxer: " + anchor);
  return raw.replace(anchor, () => replacement);
}

export function addDeliberationMenu(raw) {
  const commandImport = "import {orgMapGovernanceCommand} from '@app/orgmap-embedded';";
  raw = integrate(raw, commandImport,
    "import {orgMapDeliberationAction, orgMapGovernanceCommand} from '@app/orgmap-embedded';");
  for (const menu of ["TextareaPlusMenu", "MobileTextareaPlusBottomSheet"]) {
    const anchor = "<" + menu + "\n";
    raw = integrate(raw, anchor, anchor +
      "\t\t\t\t\t\t\tonCreateDeliberation={draftChannelId == null ? orgMapDeliberationAction(channel) : undefined}\n");
  }
  return integrate(raw, "channel.id,\n\t\t\t\thandleFileButtonClick,\n\t\t\t\thandlePlusMenuBackdropMouseDown,",
    "channel,\n\t\t\t\tdraftChannelId,\n\t\t\t\thandleFileButtonClick,\n\t\t\t\thandlePlusMenuBackdropMouseDown,");
}

function addActionProp(raw) {
  const prop = "\tonCreatePoll?: () => void;";
  raw = integrate(raw, prop, prop + "\n\tonCreateDeliberation?: {label: string; onClick: () => void};");
  return integrate(raw, "\n\t\tonCreatePoll,\n", "\n\t\tonCreatePoll,\n\t\tonCreateDeliberation,\n");
}

function addDesktopAction(raw) {
  const anchor = "\t\t\t\t{onCreatePoll && (";
  return integrate(addActionProp(raw), anchor, `				{onCreateDeliberation && (
					<MenuItem
						icon={<ChartBarHorizontalIcon weight="bold" />}
						onClick={onCreateDeliberation.onClick}
						hint="/deliberacao"
						data-flx="orgmap.create-deliberation"
					>
						{onCreateDeliberation.label}
					</MenuItem>
				)}
` + anchor);
}

function addMobileAction(raw) {
  const anchor = "\t\t\tif (onCreatePoll) {";
  raw = integrate(addActionProp(raw), anchor, `			if (onCreateDeliberation) {
				items.push({
					icon: <ChartBarHorizontalIcon weight="bold" />,
					label: onCreateDeliberation.label,
					onClick: () => {
						onClose();
						onCreateDeliberation.onClick();
					},
				});
			}
` + anchor);
  return integrate(raw, "[canSendGift, giftChannelId, onClose, onCreatePoll,",
    "[canSendGift, giftChannelId, onClose, onCreateDeliberation, onCreatePoll,");
}

export function addGovernanceCommands(raw) {
  const anchor = "const handleSubmit = useCallback(() => {";
  const deps = "[canSubmit, channel, hasAttachments, onSubmit]);";
  const guard = "if (!hasAttachments && !isEditingMessageOnMobile && orgMapGovernanceCommand(value, channel, referencedMessage?.id))";
  const action = guard + " { handleRef.current?.clear(); setValue(''); clearSegments(); return; }";
  if (raw.includes(action)) return raw;
  if (raw.includes(guard + " return;")) {
    return raw.replace(guard + " return;", action)
      .replace("[canSubmit, channel, hasAttachments, isEditingMessageOnMobile", "[canSubmit, channel, clearSegments, hasAttachments, isEditingMessageOnMobile");
  }
  if (raw.split(anchor).length !== 2 || raw.split(deps).length !== 2)
    throw Error("Revise o compositor Fluxer antes de integrar os comandos");
  const firstImport = "import Accessibility from";
  if (raw.split(firstImport).length !== 2) throw Error("Revise os imports do compositor Fluxer");
  return raw.replace(firstImport, "import {orgMapGovernanceCommand} from '@app/orgmap-embedded';\n" + firstImport)
      .replace(anchor, anchor + "\n\t\t\t" + action)
      .replace(deps, "[canSubmit, channel, clearSegments, hasAttachments, isEditingMessageOnMobile, onSubmit, referencedMessage?.id, value]);");
}

export const governanceComposer = "fluxer_app/src/features/channel/components/LexicalChannelTextareaContent.tsx";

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

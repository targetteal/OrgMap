// Keep Fluxer's category, type permissions and private access step in the
// originating modal. Only the details step is rendered by the OrgMap shell.
export function patchSpaceDialog(amend, modal) {
  const marker = 'return (\n\t\t<Modal.Root size="small" centered data-flx="channel.channel-create-modal.modal-root">';
  amend(modal, marker, `const [fallback, setFallback] = useState(false);
  useEffect(() => {
    if (!embedded || fallback || step !== 'details' || window.name !== 'orgmap-guild-' + guildId) return;
    const request = crypto.randomUUID();
    const allowed = getChannelTypeOptions(i18n, {
      forums: ThreadGuilds.isActive(guildId), stages: StageChannels.isGuildEnabled(guildId),
    }).map(option => option.value);
    const timer = window.setTimeout(() => setFallback(true), 1800);
    const receive = (event: MessageEvent) => {
      const data = fromOrgMap(event, window.parent, shell);
      if (data?.type !== 'orgmap:space-dialog' || data.request !== request) return;
      window.clearTimeout(timer);
      if (data.action === 'cancel') { ModalCommands.pop(); return; }
      if (data.action !== 'submit' || !data.space || createStartedRef.current) return;
      const {name, type, url, isPrivate} = data.space;
      const reply = (ok: boolean) => toOrgMap({type:'orgmap:space-result',requestId:data.requestId!,ok},shell);
      if (!data.requestId || !allowed.includes(type) || !name.trim() || name.length > 100 ||
          (type === ChannelTypes.GUILD_LINK && (!url || !/^https?:[/][/]/i.test(url)))) {
        reply(false);
        return;
      }
      const values = {name,type:String(type),url:type === ChannelTypes.GUILD_LINK ? url! : null};
      form.reset(values);
      if (isPrivate && type !== ChannelTypes.GUILD_LINK) {
        setIsPrivate(true);
        setStep('access');
        reply(true);
        return;
      }
      createStartedRef.current = true;
      void createChannel(guildId,values,parentId).then(() => reply(true), () => {
        createStartedRef.current = false;
        reply(false);
      });
    };
    window.addEventListener('message', receive);
    toOrgMap({type:'orgmap:open-space-modal',guildId,request,allowed,
      ageNote:ageNote ?? undefined,category:parent?.name ?? undefined,
      name:form.getValues('name') || '',channelType:Number(form.getValues('type') || 0) as 0 | 2 | 5 | 13 | 15 | 16 | 998,isPrivate},shell);
    return () => {window.clearTimeout(timer);window.removeEventListener('message',receive);};
  }, [embedded, fallback, step, guildId, parentId, shell, form, isPrivate]);
  if (embedded && !fallback && step === 'details' && window.name === 'orgmap-guild-' + guildId) return null;
  ` + marker);
}

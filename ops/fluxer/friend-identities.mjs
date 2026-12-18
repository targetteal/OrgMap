export const friendSelector = "fluxer_app/src/features/app/components/shared/FriendSelector.tsx";
export const friendSelectorStyle = "fluxer_app/src/features/app/components/shared/FriendSelector.module.css";

export function showFriendHandles(source) {
  if (source.includes("styles.friendHandle")) return source;
  const rows = /(<span className=\{styles\.friendName\} data-flx="app\.friend-selector\.friend-name(?:--2)?">\s*\{NicknameUtils\.getNickname\(user, null\)\}\s*<\/span>)/g;
  if ([...source.matchAll(rows)].length !== 2)
    throw Error("Revise os resultados do seletor de pessoas Fluxer");
  return source.replace(rows, (row) => `<span className={styles.friendIdentity}>${row}
    {NicknameUtils.getNickname(user, null) !== user.username && (
      <span className={styles.friendHandle}>@{user.username}</span>
    )}
  </span>`);
}

export function styleFriendHandles(source) {
  if (source.includes(".friendIdentity {")) return source;
  return source + `\n.friendIdentity {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.friendHandle {
  color: var(--text-tertiary);
  font-size: 12px;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
`;
}

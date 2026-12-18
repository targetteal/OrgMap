// One synthetic QA organization. No writes to OrgMap. Only revoke a verified binding.
export async function reconcile({
  binding,
  members,
  getProfile,
  removeFromGuild,
}) {
  if (
    !binding?.accountId ||
    !binding.memberId ||
    !binding.subject ||
    !binding.guild ||
    !binding.organizationId
  )
    throw new Error("Invalid binding");
  const directory = await members(binding.organizationId);
  if (
    directory.organizationId !== binding.organizationId ||
    !directory.complete
  )
    throw new Error("Incomplete membership evidence");
  const match = directory.items.find((m) => m.id === binding.memberId);
  if (
    match?.accountId === binding.accountId &&
    match.status === "ACTIVE" &&
    match.memberType === "MEMBER"
  )
    return "active";
  if ((await getProfile()).id !== binding.subject)
    throw new Error("Fluxer account mismatch");
  await removeFromGuild(binding.guild, binding.subject);
  return "removed";
}

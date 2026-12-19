// Accept credentials and application metadata, never transport, proxy or signing headers.
export type WebhookHeader = { name: string; value: string };
export const maxWebhookHeaders = 6;
export function webhookHeaderError(headers: unknown): string | null {
  if (!Array.isArray(headers) || headers.length > maxWebhookHeaders)
    return "Use até seis cabeçalhos.";
  const seen = new Set<string>();
  for (const header of headers) {
    if (
      !header ||
      typeof header.name !== "string" ||
      typeof header.value !== "string" ||
      Object.keys(header).length !== 2
    )
      return "Cabeçalho inválido.";
    const key = header.name.toLowerCase();
    if (
      key.length > 64 ||
      !/^(authorization|api-key|x-[a-z0-9][a-z0-9-]*)$/.test(key) ||
      /^x-(orgmap|forwarded|real-ip|original|rewrite|http-method|proxy|host|method-override)(-|$)/.test(
        key,
      )
    )
      return "Use Authorization, Api-Key ou um cabeçalho X- personalizado. Cabeçalhos de transporte e assinatura são reservados.";
    if (seen.has(key)) return "Não repita o nome do cabeçalho.";
    seen.add(key);
    if (
      !/^[\x20-\x7e]{1,2048}$/.test(header.value) ||
      header.value.trim() !== header.value
    )
      return "Use um valor de até 2.048 caracteres ASCII, sem espaços nas extremidades nem quebras de linha.";
  }
  return null;
}

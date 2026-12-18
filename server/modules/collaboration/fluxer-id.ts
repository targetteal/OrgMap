export const snowflake = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[1-9]\d{15,19}$/.test(id) &&
  BigInt(id) <= 18446744073709551615n;

export const fluxerLinkId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

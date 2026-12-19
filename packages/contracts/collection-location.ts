export function validLocation(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^-?\d{1,2}(?:\.\d{1,6})?,-?\d{1,3}(?:\.\d{1,6})?$/.test(value)
  )
    return false;
  const [lat, lon] = value.split(",").map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

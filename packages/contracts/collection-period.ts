// Civil dates, independent of local time zone. One value prevents torn intervals on merge.
export function civilDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value))
    return false;
  const time = Date.parse(value + "T00:00:00Z");
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}
export function validPeriod(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 21) return false;
  const dates = value.split("/");
  return (
    civilDate(dates[0]) &&
    (dates.length === 1 ||
      (dates.length === 2 && civilDate(dates[1]) && dates[0] <= dates[1]))
  );
}

// Date properties can carry local wall-clock time. Calendar lanes keep civil dates.
export function validDateProperty(value:unknown):value is string {
  if(typeof value!=="string" || value.length>33)return false;
  const [start,end,...extra]=value.split("/");
  function valid(part:string){
    return civilDate(part.slice(0,10)) && (part.length===10 || /^T(?:[01]\d|2[0-3]):[0-5]\d$/.test(part.slice(10)));
  }
  return !extra.length && valid(start) && (end===undefined || (valid(end)&&start.length===end.length&&start<=end));
}

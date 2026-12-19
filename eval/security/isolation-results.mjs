export function empty(result) {
  return !result.error && Array.isArray(result.data) && result.data.length === 0;
}
export function denied(result) {
  return result.data == null && [401, 403].includes(result.status) && Boolean(result.error);
}

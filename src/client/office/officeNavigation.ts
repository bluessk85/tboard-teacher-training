export function officeBoardQuery(search: string) {
  const slug = new URLSearchParams(search).get("board");
  return slug && slug.length <= 200 ? `?board=${encodeURIComponent(slug)}` : "";
}

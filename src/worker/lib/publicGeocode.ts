// Existing Nominatim service: manual public-place queries only, not autocomplete.
// https://operations.osmfoundation.org/policies/nominatim/
// Called only by one named existing Durable Object; transient results are never
// persisted to a board or sent to another service.
type Hit = { id: string; label: string; lat: number; lng: number; kind?: string };
type RawHit = { place_id?: string | number; display_name?: string; lat?: string; lon?: string; type?: string; class?: string };
export class PublicGeocodeGate {
  private nextAt = 0;
  private cold = true;
  private busy = false;
  private cache = new Map<string, { results: Hit[]; expires: number }>();
  private fetcher: typeof fetch;
  private now: () => number;
  constructor(fetcher: typeof fetch = (input, init) => fetch(input, init), now = Date.now) { this.fetcher = fetcher; this.now = now; }
  async lookup(query: string): Promise<Response> {
    const q = query.trim();
    if (q.length < 2) return Response.json({ results: [] });
    if (q.length > 200) return Response.json({ error: "검색어가 너무 깁니다.", results: [] }, { status: 400 });
    const key = q.normalize("NFC").toLocaleLowerCase("ko");
    const cached = this.cache.get(key);
    if (cached && cached.expires > this.now()) return Response.json({ results: cached.results });
    if (this.busy || this.now() < this.nextAt) return Response.json({
      results: [], error: "장소 검색 요청이 많습니다. 잠시 후 다시 검색하거나 지도에서 위치를 선택하세요.",
    }, { status: 429, headers: { "Retry-After": "2" } });
    this.busy = true;
    try {
      if (this.cold) { this.cold = false; await new Promise(resolve => setTimeout(resolve, 1100)); }
      this.nextAt = this.now() + 1100;
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", q);
      url.searchParams.set("format", "json");
      url.searchParams.set("limit", "6");
      url.searchParams.set("addressdetails", "0");
      const res = await this.fetcher(url.toString(), {
        headers: { Accept: "application/json", "Accept-Language": "ko,en", "User-Agent": "TBoard/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        if (res.status === 429 || res.status === 403) {
          this.nextAt = this.now() + 60_000;
        }
        return Response.json({ error: "장소 검색 서비스가 일시적으로 응답하지 않습니다. 좌표를 직접 입력할 수 있습니다.", results: [] }, { status: 502 });
      }
      const raw = await res.json() as RawHit[];
      const results = raw.flatMap(r => {
        const lat = Number(r.lat), lng = Number(r.lon), label = (r.display_name || "").trim();
        if (!label || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return [];
        return [{ id: String(r.place_id ?? `${lat},${lng}`), label, lat, lng, kind: [r.class, r.type].filter(Boolean).join("/") || undefined }];
      });
      if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { results, expires: this.now() + 30 * 60_000 });
      return Response.json({ results });
    } catch (error) {
      console.warn("map geocode upstream failure", error instanceof Error ? error.name : "unknown");
      return Response.json({ error: "장소 검색에 실패했습니다. 좌표를 직접 입력할 수 있습니다.", results: [] }, { status: 502 });
    } finally {
      this.busy = false;
    }
  }
}

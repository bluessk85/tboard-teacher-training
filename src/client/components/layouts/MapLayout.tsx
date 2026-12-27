import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L, {
  type DivIcon,
  type Icon,
  type LeafletEvent,
  type LeafletKeyboardEvent,
  type Marker as LeafletMarker,
} from "leaflet";
import "leaflet/dist/leaflet.css";
import markerImage from "leaflet/dist/images/marker-icon.png";
import markerRetina from "leaflet/dist/images/marker-icon-2x.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import type { Post } from "@shared/types";
import { api } from "../../lib/api";
import { useConfirm } from "../../lib/confirm";
import { SectionTitle } from "../SectionTitle";
import { SectionDragHandle } from "../SectionDragHandle";
import { MultiSectionPostDnd } from "../dnd/MultiSectionPostDnd";
import { groupPostsBySections } from "../../lib/postDnd";
import type { LayoutProps } from "./BoardLayout";
import { canManagePost } from "../../lib/postPerms";
import { PostFab } from "../PostFab";
import { Icon as UiIcon } from "../Icon";

type GeocodeHit = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  kind?: string;
};

function validCoordinates(lat: unknown, lng: unknown): boolean {
  return typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function hasMapPin(post: Post): boolean {
  return validCoordinates(post.position?.lat, post.position?.lng);
}

/** Show a visible recovery action when the external basemap is unreachable. */
function RecoverableBasemap() {
  const [attempt, setAttempt] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const counts = useRef({ loaded: 0, failed: 0 });
  const retryControl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (retryControl.current) {
      L.DomEvent.disableClickPropagation(retryControl.current);
      L.DomEvent.disableScrollPropagation(retryControl.current);
    }
  }, [unavailable]);
  const handlers = useMemo(() => ({
    loading: () => { counts.current = { loaded: 0, failed: 0 }; },
    tileload: () => { ++counts.current.loaded; setUnavailable(false); },
    tileerror: () => { ++counts.current.failed; },
    load: () => { setUnavailable(counts.current.loaded === 0 && counts.current.failed > 0); },
  }), []);
  return <>
    <TileLayer key={attempt}
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://www.openstreetmap.org/fixthemap">지도 오류 제보</a>'
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      maxZoom={20} maxNativeZoom={19} detectRetina={false} eventHandlers={handlers}/>
    {unavailable && <div ref={retryControl} className="map-tile-error" role="status">
      지도를 불러오지 못했습니다. 저장된 핀과 목록은 사용할 수 있습니다.
      <button type="button" className="btn secondary" onClick={() => { setUnavailable(false); setAttempt(v => v + 1); }}>지도 다시 불러오기</button>
    </div>}
  </>;
}

const icon = L.icon({
  iconUrl: markerImage,
  iconRetinaUrl: markerRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const searchIcon = L.divIcon({
  className: "map-search-pin",
  html: `<span class="map-search-pin-dot"></span>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

type SheetSnap = "closed" | "peek" | "full";

function useMobileMapLayout() {
  const [mobile, setMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 800px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 800px)");
    const sync = () => setMobile(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return mobile;
}

function sheetOffset(snap: SheetSnap): string {
  switch (snap) {
    case "closed":
      return "calc(3.35rem + env(safe-area-inset-bottom, 0px))";
    case "peek":
      return "min(38vh, 320px)";
    case "full":
      return "min(88vh, calc(100dvh - 52px))";
  }
}

function ClickToAdd({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(e) {
      if (enabled) onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function FlyToSelected({ post }: { post: Post | null }) {
  const map = useMap();
  useEffect(() => {
    if (!post || !hasMapPin(post)) return;
    map.flyTo([post.position.lat!, post.position.lng!], Math.max(map.getZoom(), 14), {
      duration: 0.45,
    });
  }, [map, post]);
  return null;
}

function FlyToTarget({
  target,
}: {
  target: { lat: number; lng: number; zoom?: number } | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    map.flyTo([target.lat, target.lng], target.zoom ?? 16, { duration: 0.5 });
  }, [map, target]);
  return null;
}

function FitPins({
  posts,
  token,
}: {
  posts: Post[];
  token: number;
}) {
  const map = useMap();
  const firstFit = useRef(false);
  useEffect(() => {
    if (!token && firstFit.current) return;
    const pts = posts.filter(hasMapPin);
    if (pts.length === 0) return;
    const initial = !firstFit.current;
    firstFit.current = true;
    if (pts.length === 1) {
      if (initial && !token) map.setView([pts[0].position.lat!, pts[0].position.lng!], 14, { animate: false });
      else map.flyTo([pts[0].position.lat!, pts[0].position.lng!], 14, { duration: 0.4 });
      return;
    }
    const bounds = L.latLngBounds(
      pts.map((p) => [p.position.lat!, p.position.lng!] as [number, number]),
    );
    map.fitBounds(bounds.pad(0.2), { animate: !initial || !!token, duration: 0.4 });
  }, [map, posts, token]);
  return null;
}

/** Leaflet mis-measures flex/grid parents until the container is laid out. */
function MapInvalidateOnResize({ token }: { token: string }) {
  const map = useMap();
  useEffect(() => {
    const run = () => map.invalidateSize({ animate: false });
    run();
    const t1 = window.setTimeout(run, 0);
    const t2 = window.setTimeout(run, 280);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [map, token]);

  useEffect(() => {
    const pane = map.getContainer().closest(".map-pane");
    if (!pane) return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [map]);

  return null;
}

function shortLabel(label: string): string {
  const first = label.split(",")[0]?.trim();
  return first || label.slice(0, 40);
}

type PinCluster = {
  key: string;
  lat: number;
  lng: number;
  posts: Post[];
};

/** Degrees per cluster cell at a given zoom (rough mid-latitude). */
function clusterCellDegrees(zoom: number): number {
  // zoom 8  → ~0.2° (~20km)
  // zoom 12 → ~0.0125° (~1.4km)
  // zoom 16 → ~0.0008° (~90m)
  // zoom 19 → ~0.0001° (~11m)
  return 0.2 / Math.pow(2, Math.max(0, zoom - 8));
}

/** Group nearby pins; cell size shrinks as the map zooms in. */
function clusterPinnedPosts(posts: Post[], zoom: number): PinCluster[] {
  const cell = clusterCellDegrees(zoom);
  const buckets = new Map<string, PinCluster>();
  for (const post of posts) {
    if (!hasMapPin(post)) continue;
    const lat = post.position.lat!;
    const lng = post.position.lng!;
    const key = `${Math.floor(lat / cell)},${Math.floor(lng / cell)}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.posts.push(post);
      const n = existing.posts.length;
      existing.lat = existing.lat + (lat - existing.lat) / n;
      existing.lng = existing.lng + (lng - existing.lng) / n;
    } else {
      buckets.set(key, { key, lat, lng, posts: [post] });
    }
  }
  return [...buckets.values()];
}

function clusterIcon(count: number) {
  return L.divIcon({
    className: "map-cluster",
    html: `<span class="map-cluster-badge">${count}</span>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

function routeStepIcon(step: number) {
  return L.divIcon({
    className: "map-route-step",
    html: `<span class="map-route-step-badge">${step}</span>`,
    iconSize: [28, 36],
    iconAnchor: [14, 36],
  });
}

function AccessiblePin({
  label,
  position,
  icon,
  draggable = false,
  onActivate,
  onMove,
}: {
  label: string;
  position: [number, number];
  icon: Icon | DivIcon;
  draggable?: boolean;
  onActivate: () => void;
  onMove?: (lat: number, lng: number) => void;
}) {
  const markerRef = useRef<LeafletMarker | null>(null);

  function labelElement(marker: LeafletMarker | null) {
    const element = marker?.getElement();
    if (element) element.setAttribute("aria-label", label);
  }

  // Leaflet creates/replaces the focusable icon outside React; keep its name in sync.
  useEffect(() => {
    labelElement(markerRef.current);
  }, [label, icon]);

  return (
    <Marker
      ref={markerRef}
      position={position}
      icon={icon}
      draggable={draggable}
      title={label}
      alt={label}
      eventHandlers={{
        add: (event: LeafletEvent) => labelElement(event.target as LeafletMarker),
        click: onActivate,
        keydown: (event: LeafletKeyboardEvent) => {
          const key = event.originalEvent.key;
          if (key !== "Enter" && key !== " " && key !== "Spacebar") return;
          event.originalEvent.preventDefault();
          event.originalEvent.stopPropagation();
          onActivate();
        },
        dragend: (event) => {
          if (!draggable || !onMove) return;
          const { lat, lng } = event.target.getLatLng();
          onMove(lat, lng);
        },
      }}
    />
  );
}

function MapPinMarkers({
  posts,
  clusterEnabled,
  canDragPost,
  routeOrder,
  onSelect,
  onOpenCluster,
  onMove,
}: {
  posts: Post[];
  clusterEnabled: boolean;
  canDragPost: (post: Post) => boolean;
  routeOrder: Map<string, number> | null;
  onSelect: (post: Post) => void;
  onOpenCluster: (cluster: PinCluster) => void;
  onMove: (post: Post, lat: number, lng: number) => void;
}) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());

  useMapEvents({
    zoomend() {
      setZoom(map.getZoom());
    },
  });

  const clusters = useMemo(
    () => (clusterEnabled ? clusterPinnedPosts(posts, zoom) : null),
    [clusterEnabled, posts, zoom],
  );

  if (!clusterEnabled || !clusters) {
    return (
      <>
        {posts.map((post) => {
          const draggable = canDragPost(post);
          const step = routeOrder?.get(post.id);
          const markerIcon = step != null ? routeStepIcon(step) : icon;
          return (
            <AccessiblePin
              key={post.id}
              label={post.title?.trim() || "제목 없음"}
              position={[post.position.lat!, post.position.lng!]}
              icon={markerIcon}
              draggable={draggable}
              onActivate={() => onSelect(post)}
              onMove={(lat, lng) => onMove(post, lat, lng)}
            />
          );
        })}
      </>
    );
  }

  return (
    <>
      {clusters.map((cluster) =>
        cluster.posts.length === 1 ? (
          (() => {
            const post = cluster.posts[0];
            const draggable = canDragPost(post);
            const step = routeOrder?.get(post.id);
            const markerIcon = step != null ? routeStepIcon(step) : icon;
            return (
              <AccessiblePin
                key={post.id}
                label={post.title?.trim() || "제목 없음"}
                position={[cluster.lat, cluster.lng]}
                icon={markerIcon}
                draggable={draggable}
                onActivate={() => onSelect(post)}
                onMove={(lat, lng) => onMove(post, lat, lng)}
              />
            );
          })()
        ) : (
          <AccessiblePin
            key={`${cluster.key}@${zoom}`}
            label={`핀 그룹 ${cluster.posts.length}개`}
            position={[cluster.lat, cluster.lng]}
            icon={clusterIcon(cluster.posts.length)}
            onActivate={() => onOpenCluster(cluster)}
          />
        ),
      )}
    </>
  );
}

export function MapLayout({
  board,
  posts,
  sections,
  canWrite,
  isOwner,
  sectionsEnabled,
  onAdd,
  onDelete,
  onMovePost,
  onReorderPosts,
  onAddSection,
  onRenameSection,
  onDeleteSection,
  onReorderSections,
  onPatchSettings,
  renderPost,
}: LayoutProps & { sectionsEnabled?: boolean }) {
  const confirm = useConfirm();
  const [selected, setSelected] = useState<Post | null>(null);
  const [detailExpanded, setDetailExpanded] = useState(true);
  const [clusterOpen, setClusterOpen] = useState<PinCluster | null>(null);
  const [fitToken, setFitToken] = useState(0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [openResults, setOpenResults] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
  } | null>(null);
  const [draftPin, setDraftPin] = useState<GeocodeHit | null>(null);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [clusterBusy, setClusterBusy] = useState(false);
  const [routeBusy, setRouteBusy] = useState(false);
  const [listPanelOpen, setListPanelOpen] = useState(true);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>("peek");
  const sheetListId = useId();
  const sheetDragRef = useRef<{ startY: number; snap: SheetSnap } | null>(null);
  const sheetDraggedRef = useRef(false);
  const searchSeq = useRef(0);
  const searchCache = useRef(new Map<string, GeocodeHit[]>());

  const isMobile = useMobileMapLayout();

  const clusterPins = Boolean(board.settings.mapClusterPins);
  const showRoute = Boolean(board.settings.mapShowRoute);
  const defaultSectionId =
    sectionsEnabled && sections[0] ? sections[0].id : null;

  const pinned = useMemo(
    () => posts.filter(hasMapPin),
    [posts],
  );
  const center: [number, number] = pinned[0]
    ? [pinned[0].position.lat!, pinned[0].position.lng!]
    : [37.5665, 126.978];

  const groups = sectionsEnabled
    ? sections.length
      ? groupPostsBySections(sections, posts)
      : [{ id: "all", title: "미분류", posts }]
    : [{ id: "all", title: "섹션", posts }];

  const routePosts = useMemo(() => {
    if (!showRoute) return [];
    return groups
      .flatMap((g) => g.posts)
      .filter(
        (p) =>
          hasMapPin(p) &&
          !p.position.routeExclude,
      );
  }, [groups, showRoute]);

  const routePoints = useMemo(
    () => routePosts.map((p) => [p.position.lat!, p.position.lng!] as [number, number]),
    [routePosts],
  );

  const routeOrder = useMemo(() => {
    if (!showRoute || clusterPins) return null;
    const order = new Map<string, number>();
    routePosts.forEach((p, i) => order.set(p.id, i + 1));
    return order;
  }, [showRoute, clusterPins, routePosts]);

  const selectedLive =
    selected == null ? null : posts.find((p) => p.id === selected.id) || selected;

  const clusterLive = useMemo(() => {
    if (!clusterPins || !clusterOpen) return null;
    const still = clusterOpen.posts
      .map((p) => posts.find((x) => x.id === p.id))
      .filter(Boolean) as Post[];
    if (!still.length) return null;
    return { ...clusterOpen, posts: still };
  }, [clusterPins, clusterOpen, posts]);

  useEffect(() => {
    if (!clusterPins) setClusterOpen(null);
  }, [clusterPins]);

  function collapseSheetForMapFocus() {
    if (isMobile) setSheetSnap("closed");
  }

  function focusPost(post: Post, mode: "expand" | "peek") {
    setClusterOpen(null);
    setSelected(post);
    setDetailExpanded(mode === "expand");
    collapseSheetForMapFocus();
  }

  function closePostDetail() {
    setSelected(null);
    setDetailExpanded(true);
  }

  function toggleSectionCollapsed(sectionId: string) {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }
  function changeSearch(value: string) {
    ++searchSeq.current;
    setQuery(value);
    setResults([]);
    setOpenResults(false);
    setSearchError("");
    setSearchBusy(false);
    setDraftPin(null);
  }

  async function searchPlace() {
    const q = query.trim();
    if (q.length < 2 || searchBusy) return;
    // Coordinates remain usable without an external search service.
    const pair = q.match(/^([+-]?\d+(?:\.\d+)?)\s*[,; ]\s*([+-]?\d+(?:\.\d+)?)$/);
    if (pair) {
      const lat = Number(pair[1]), lng = Number(pair[2]);
      if (!validCoordinates(lat, lng)) { setSearchError("위도·경도 범위를 확인하세요."); return; }
      pickPlace({ id: q, label: `${lat}, ${lng}`, lat, lng, kind: "좌표" });
      return;
    }
    const seq = ++searchSeq.current;
    setSearchBusy(true); setSearchError(""); setOpenResults(false);
    try {
      let hits = searchCache.current.get(q);
      if (!hits) {
        const res = await api.geocode(q);
        if (seq !== searchSeq.current) return;
        if (res.error) throw Error(res.error);
        hits = (res.results || []).filter(hit => validCoordinates(hit.lat, hit.lng));
        if (searchCache.current.size >= 40) searchCache.current.clear();
        searchCache.current.set(q, hits);
      }
      if (seq !== searchSeq.current) return;
      setResults(hits); setOpenResults(true);
      if (!hits.length) setSearchError("검색 결과가 없습니다. 다른 장소명이나 위도, 경도를 입력하세요.");
    } catch (error) {
      if (seq === searchSeq.current) {
        setResults([]);
        setSearchError(error instanceof Error && error.message ? error.message : "장소 검색에 실패했습니다. 잠시 후 다시 시도하거나 위도, 경도를 직접 입력하세요.");
      }
    } finally {
      if (seq === searchSeq.current) setSearchBusy(false);
    }
  }

  function pickPlace(hit: GeocodeHit) {
    setDraftPin(hit);
    setFocusTarget({ lat: hit.lat, lng: hit.lng, zoom: 16 });
    ++searchSeq.current;
    setQuery(hit.label);
    setSearchBusy(false);
    setOpenResults(false);
    setSelected(null);
    setClusterOpen(null);
  }

  function pinDraftHere() {
    if (!draftPin || !canWrite) return;
    onAdd(
      defaultSectionId,
      { lat: draftPin.lat, lng: draftPin.lng },
      { title: shortLabel(draftPin.label) },
    );
  }

  function openCluster(cluster: PinCluster) {
    setSelected(null);
    setClusterOpen(cluster);
    setFocusTarget({ lat: cluster.lat, lng: cluster.lng, zoom: 16 });
    if (isMobile) setSheetSnap("closed");
  }

  function onSheetPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (!isMobile) return;
    sheetDragRef.current = { startY: e.clientY, snap: sheetSnap };
    sheetDraggedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onSheetPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!sheetDragRef.current) return;
    if (Math.abs(e.clientY - sheetDragRef.current.startY) > 8) sheetDraggedRef.current = true;
  }

  function onSheetPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    if (!sheetDragRef.current) return;
    const { startY, snap } = sheetDragRef.current;
    sheetDragRef.current = null;
    const dy = startY - e.clientY;
    if (Math.abs(dy) < 8 && !sheetDraggedRef.current) return;
    if (dy > 36) setSheetSnap(snap === "closed" ? "peek" : "full");
    else if (dy < -36) setSheetSnap(snap === "full" ? "peek" : "closed");
  }

  function onSheetHandleClick(e: React.MouseEvent<HTMLButtonElement>) {
    // A drag already changed the snap in pointerup; ignore its trailing click.
    if (sheetDraggedRef.current && e.detail !== 0) {
      sheetDraggedRef.current = false;
      return;
    }
    sheetDraggedRef.current = false;
    setSheetSnap((s) => (s === "closed" ? "peek" : s === "peek" ? "full" : "closed"));
  }

  async function toggleClusterPins() {
    if (!isOwner || !onPatchSettings || clusterBusy) return;
    setClusterBusy(true);
    try {
      await onPatchSettings({ mapClusterPins: !clusterPins });
    } finally {
      setClusterBusy(false);
    }
  }

  async function toggleShowRoute() {
    if (!isOwner || !onPatchSettings || routeBusy) return;
    setRouteBusy(true);
    try {
      await onPatchSettings({ mapShowRoute: !showRoute });
    } finally {
      setRouteBusy(false);
    }
  }

  async function toggleRouteExclude(post: Post) {
    if (!canManagePost(post, { isOwner: Boolean(isOwner), canWrite })) return;
    await onMovePost(post, {
      position: { routeExclude: !post.position.routeExclude },
    });
  }

  async function deleteCluster(cluster: PinCluster) {
    if (!isOwner) return;
    const ok = await confirm({
      title: "핀 일괄 삭제",
      message: `이 위치의 핀 ${cluster.posts.length}개를 모두 삭제할까요?`,
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    setDeletingGroup(true);
    try {
      // bypass layout onDelete (which re-confirms per post)
      for (const post of cluster.posts) {
        await api.deletePost(post.id);
      }
      setClusterOpen(null);
      setSelected(null);
    } finally {
      setDeletingGroup(false);
    }
  }

  return (
    <div
      className="map-layout"
      data-sheet={isMobile ? sheetSnap : undefined}
      data-list-open={isMobile ? sheetSnap !== "closed" : listPanelOpen}
      style={
        isMobile
          ? ({ "--map-sheet-offset": sheetOffset(sheetSnap) } as CSSProperties)
          : undefined
      }
    >
      <div className="map-pane">
        {!isMobile && !listPanelOpen ? (
          <button
            type="button"
            className="map-panel-open"
            aria-label="목록 열기"
            onClick={() => setListPanelOpen(true)}
          >
            목록 {posts.length ? `(${posts.length})` : ""}
          </button>
        ) : null}
        <div className="map-search">
          <form className="map-search-form" onSubmit={e => { e.preventDefault(); void searchPlace(); }}>
            <input className="map-search-input" value={query}
              onChange={e => changeSearch(e.target.value)}
              onFocus={() => { if (results.length && !draftPin) setOpenResults(true); }}
              onKeyDown={e => { if (e.key === "Escape") setOpenResults(false); }}
              placeholder="공개 장소명 또는 위도, 경도" aria-label="장소 검색" autoComplete="off"/>
            <button type="submit" className="btn map-search-submit" disabled={searchBusy || query.trim().length < 2}>검색</button>
          </form>
          {searchBusy ? <span className="map-search-status">검색 중…</span> : null}
          {searchError && !searchBusy ? (
            <span className="map-search-status err">{searchError}</span>
          ) : null}
          {openResults && results.length > 0 ? (
            <ul className="map-search-results" role="listbox">
              {results.map((hit) => (
                <li key={hit.id}>
                  <button type="button" onClick={() => pickPlace(hit)}>
                    <strong>{shortLabel(hit.label)}</strong>
                    <span>{hit.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {draftPin && canWrite ? (
            <button type="button" className="btn map-pin-btn" onClick={pinDraftHere}>
              이 위치에 핀 추가
            </button>
          ) : null}
        </div>
        <div className="map-canvas">
          <MapContainer
            center={center}
            zoom={12}
            maxZoom={19}
            style={{ height: "100%", width: "100%" }}
          >
            <MapInvalidateOnResize
              token={`${isMobile}:${sheetSnap}:${showRoute}:${listPanelOpen}`}
            />
            <RecoverableBasemap />
          <ClickToAdd
            enabled={canWrite}
            onPick={(lat, lng) => onAdd(defaultSectionId, { lat, lng })}
          />
          <FlyToSelected post={selectedLive} />
          <FlyToTarget target={focusTarget} />
          <FitPins posts={pinned} token={fitToken} />
          {showRoute && routePoints.length > 1 ? (
            <Polyline
              positions={routePoints}
              pathOptions={{
                color: "#0f766e",
                weight: 3.5,
                opacity: 0.82,
                dashArray: "10 7",
                lineCap: "round",
                lineJoin: "round",
              }}
            />
          ) : null}
          {draftPin ? (
            <Marker position={[draftPin.lat, draftPin.lng]} icon={searchIcon} />
          ) : null}
          <MapPinMarkers
            posts={pinned}
            clusterEnabled={clusterPins}
            routeOrder={routeOrder}
            canDragPost={(post) => canManagePost(post, { isOwner: Boolean(isOwner), canWrite })}
            onSelect={(post) => focusPost(post, "expand")}
            onOpenCluster={openCluster}
            onMove={(post, lat, lng) => {
              void onMovePost(post, { position: { lat, lng } });
            }}
          />
        </MapContainer>
        </div>
        {clusterLive && !selectedLive ? (
          <div className="map-cluster-panel">
            <div className="map-cluster-head">
              <strong>핀 그룹 · {clusterLive.posts.length}개</strong>
              <button
                type="button"
                className="detail-close"
                aria-label="닫기"
                onClick={() => setClusterOpen(null)}
              >
                <UiIcon name="close" size={14} />
              </button>
            </div>
            <ul className="map-cluster-list">
              {clusterLive.posts.map((post) => (
                <li key={post.id}>
                  <button
                    type="button"
                    onClick={() => focusPost(post, "expand")}
                  >
                    <strong>{post.title || "제목 없음"}</strong>
                    <span>{post.authorName || "익명"}</span>
                  </button>
                </li>
              ))}
            </ul>
            {isOwner ? (
              <button
                type="button"
                className="btn ghost map-cluster-delete"
                disabled={deletingGroup}
                onClick={() => void deleteCluster(clusterLive)}
              >
                {deletingGroup ? "삭제 중…" : "그룹 전체 삭제"}
              </button>
            ) : null}
          </div>
        ) : null}
        {selectedLive ? (
          <div className={`map-detail ${detailExpanded ? "expanded" : "collapsed"}`}>
            <div className="map-detail-head">
              <button
                type="button"
                className="map-detail-toggle"
                aria-expanded={detailExpanded}
                onClick={() => setDetailExpanded((open) => !open)}
              >
                <span className="map-detail-title">{selectedLive.title || "제목 없음"}</span>
                <span className="map-detail-chevron" aria-hidden>
                  {detailExpanded ? "▾" : "▴"}
                </span>
              </button>
              <button
                type="button"
                className="detail-close"
                aria-label="닫기"
                onClick={closePostDetail}
              >
                <UiIcon name="close" size={14} />
              </button>
            </div>
            {detailExpanded ? (
              <div className="map-detail-body">
                {showRoute &&
                hasMapPin(selectedLive) &&
                canManagePost(selectedLive, { isOwner: Boolean(isOwner), canWrite }) ? (
                  <button
                    type="button"
                    className={`btn secondary map-detail-route ${selectedLive.position.routeExclude ? "off" : ""}`}
                    onClick={() => void toggleRouteExclude(selectedLive)}
                  >
                    {selectedLive.position.routeExclude ? "경로에 포함" : "경로에서 제외"}
                  </button>
                ) : null}
                {renderPost(selectedLive)}
              </div>
            ) : (
              <p className="map-detail-peek">
                {selectedLive.authorName || "익명"} · 탭하여 펼치기
              </p>
            )}
          </div>
        ) : null}
        {canWrite ? (
          <PostFab
            className="fab-map"
            onClick={() => onAdd(defaultSectionId)}
          />
        ) : null}
      </div>
      {isMobile && sheetSnap === "full" ? (
        <button
          type="button"
          className="map-sheet-backdrop"
          aria-label="목록 접기"
          onClick={() => setSheetSnap("peek")}
        />
      ) : null}
      <aside className="map-list">
        <div className="map-list-head">
          <strong>포스트 {posts.length}</strong>
          <button
            type="button"
            className="map-panel-toggle"
            aria-label="목록 접기"
            onClick={() => setListPanelOpen(false)}
          >
            <UiIcon name="chevronLeft" size={16} />
          </button>
        </div>
        <button
          type="button"
          className="map-sheet-handle"
          aria-label={
            sheetSnap === "full"
              ? "포스트 목록 접기"
              : sheetSnap === "peek"
                ? "포스트 목록 전체 펼치기"
                : "포스트 목록 펼치기"
          }
          aria-expanded={sheetSnap !== "closed"}
          aria-controls={sheetListId}
          onClick={onSheetHandleClick}
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerUp}
          onPointerCancel={onSheetPointerUp}
        >
          <span className="map-sheet-grab" aria-hidden />
          <span className="map-sheet-title">
            포스트 {posts.length}
            {sheetSnap === "closed" ? " · 위로 올려 보기" : ""}
          </span>
        </button>
        <div className="map-sheet-body" id={sheetListId}>
          <div className="map-list-tools">
            <button
              type="button"
              className="map-tool-btn"
              disabled={pinned.length === 0}
              onClick={() => setFitToken((n) => n + 1)}
            >
              핀에 맞추기
            </button>
            {isOwner && onPatchSettings ? (
              <button
                type="button"
                className={`map-tool-btn ${showRoute ? "on" : ""}`}
                disabled={routeBusy}
                onClick={() => void toggleShowRoute()}
                title="목록 순서대로 핀을 경로로 연결합니다"
              >
                {showRoute ? "경로" : "이동 경로"}
              </button>
            ) : null}
            {isOwner && onPatchSettings ? (
              <button
                type="button"
                className={`map-tool-btn ${clusterPins ? "on" : ""}`}
                disabled={clusterBusy}
                onClick={() => void toggleClusterPins()}
                title="가까운 핀을 줌 수준에 따라 하나로 묶습니다"
              >
                {clusterPins ? "묶기" : "핀 묶기"}
              </button>
            ) : null}
            {isOwner && sectionsEnabled && onAddSection ? (
              <button type="button" className="map-tool-btn" onClick={onAddSection}>
                + 섹션
              </button>
            ) : null}
          </div>
          {sectionsEnabled && sections.length === 0 && isOwner && onAddSection ? (
            <p className="hint map-sec-empty">
              섹션이 없습니다.{" "}
              <button type="button" className="linkish" onClick={onAddSection}>
                첫 섹션 만들기
              </button>
            </p>
          ) : null}
          <MultiSectionPostDnd
            sections={groups}
            canDrag={Boolean(isOwner && onReorderPosts)}
            canDragSections={Boolean(isOwner && onReorderSections && groups.length > 1)}
            orientation="vertical"
            sectionOrientation="vertical"
            nullSectionKey="all"
            onPlacements={async (placements) => {
              if (onReorderPosts) await onReorderPosts(placements);
            }}
            onReorderSections={onReorderSections}
            renderSection={(section, track, sectionDrag) => {
              const canEdit = Boolean(isOwner && onRenameSection && section.id !== "all");
              const collapsed = collapsedSections.has(section.id);
              const count = section.posts.length;
              return (
                <section key={section.id} className={collapsed ? "map-sec collapsed" : "map-sec"}>
                  <div className="map-sec-head">
                    {sectionDrag ? <SectionDragHandle {...sectionDrag.handleProps} /> : null}
                    <button
                      type="button"
                      className="map-sec-toggle"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? "섹션 펼치기" : "섹션 접기"}
                      onClick={() => toggleSectionCollapsed(section.id)}
                    >
                      <span className="map-sec-chevron" aria-hidden>
                        {collapsed ? "▸" : "▾"}
                      </span>
                    </button>
                    {canEdit ? (
                      <SectionTitle
                        title={section.title}
                        canEdit
                        onRename={async (title) => onRenameSection!(section.id, title)}
                        onDelete={
                          onDeleteSection ? async () => onDeleteSection(section.id) : undefined
                        }
                      />
                    ) : (
                      <h2>{section.title}</h2>
                    )}
                    <span className="map-sec-count">{count}</span>
                  </div>
                  {collapsed ? null : track}
                </section>
              );
            }}
            renderPost={(post, drag) => {
              const hasPin = hasMapPin(post);
              const excluded = Boolean(post.position.routeExclude);
              const canToggleRoute =
                showRoute &&
                hasPin &&
                canManagePost(post, { isOwner: Boolean(isOwner), canWrite });

              return (
                <div
                  className={`list-item-row ${excluded && showRoute ? "route-excluded" : ""}`}
                >
                  <button
                    type="button"
                    className={`list-item ${selectedLive?.id === post.id ? "on" : ""}`}
                    onClick={() => {
                      setClusterOpen(null);
                      focusPost(post, isMobile ? "peek" : "expand");
                    }}
                    {...(drag?.listeners as React.HTMLAttributes<HTMLButtonElement> | undefined)}
                  >
                    <strong>{post.title || "제목 없음"}</strong>
                    <span>
                      {post.authorName}
                      {!hasPin ? " · 핀 없음" : excluded && showRoute ? " · 경로 제외" : ""}
                    </span>
                  </button>
                  {canToggleRoute ? (
                    <button
                      type="button"
                      className={`list-route-toggle ${excluded ? "off" : "on"}`}
                      title={excluded ? "경로에 다시 포함" : "경로에서 제외"}
                      onClick={() => void toggleRouteExclude(post)}
                    >
                      {excluded ? "포함" : "제외"}
                    </button>
                  ) : null}
                </div>
              );
            }}
          />
          {canWrite || isOwner ? (
            <p className="hint">
              {[
                canWrite ? "지도를 클릭하거나 검색해 핀을 추가" : null,
                showRoute ? "경로: 목록 순서 · 제외는 목록에서" : null,
                `핀 이동: 작성자 본인${isOwner ? " · 주인은 모두" : ""}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

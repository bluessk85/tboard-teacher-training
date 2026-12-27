import { useEffect, useRef, useState, type PointerEvent } from "react";
import { api } from "../lib/api";
import { Icon } from "./Icon";

type Props = {
  boardSlug: string;
  disabled?: boolean;
  onFile: (file: File) => void;
  onImported: (att: { key: string; name: string; type: string; size: number; url: string }) => void;
  onLink: (url: string) => void;
  onPickFile: () => void;
  linkOpen: boolean;
  onToggleLink: () => void;
};

type RecKind = "audio" | "video" | "screen" | null;
type SearchKind = "image" | "gif" | "web" | "place" | null;

const MAX_VIDEO_MS = 45_000;
const MAX_AUDIO_MS = 90_000;
const PEN_COLORS = [
  { value: "#1c1917", label: "먹색" },
  { value: "#0f766e", label: "청록" },
  { value: "#2563eb", label: "파랑" },
  { value: "#c2410c", label: "빨강" },
  { value: "#ca8a04", label: "노랑" },
] as const;

function pickRecorderMime(video: boolean): string {
  const cands = video
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  return cands.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}

function extFor(mime: string): string {
  if (mime.includes("mp4")) return "mp4";
  return mime.startsWith("video/") ? "webm" : "webm";
}

export function ComposerMediaTools({ boardSlug, disabled, onFile, onImported, onLink, onPickFile, linkOpen, onToggleLink }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimer = useRef<number>(0);
  const [more, setMore] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [recKind, setRecKind] = useState<RecKind>(null);
  const [elapsed, setElapsed] = useState(0);
  const [searchKind, setSearchKind] = useState<SearchKind>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ title: string; thumb: string; url: string }[]>([]);
  const [webHits, setWebHits] = useState<{ title: string; url: string; snippet: string }[]>([]);
  const [busy, setBusy] = useState("");
  const [camError, setCamError] = useState("");
  const [drawOpen, setDrawOpen] = useState(false);
  const [audioPreview, setAudioPreview] = useState<{ file: File; url: string } | null>(null);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].value);
  const [penSize, setPenSize] = useState(4);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const undoStack = useRef<ImageData[]>([]);

  useEffect(() => {
    return () => {
      window.clearInterval(recTimer.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!audioPreview) return;
    return () => URL.revokeObjectURL(audioPreview.url);
  }, [audioPreview]);

  function clearAudioPreview() {
    setAudioPreview(null);
  }

  async function startCam(withAudio: boolean) {
    setCamError("");
    streamRef.current?.getTracks().forEach((t) => t.stop());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: withAudio,
      });
      streamRef.current = stream;
      setCamOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      });
      return stream;
    } catch {
      setCamError("카메라/마이크 권한이 필요합니다");
      setCamOn(false);
      return null;
    }
  }

  function stopCam() {
    if (recKind === "video" || recKind === "screen") stopRecorder();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOn(false);
  }

  function snap() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        onFile(new File([blob], `webcam-${Date.now()}.jpg`, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.9,
    );
  }

  function startRecorder(stream: MediaStream, kind: Exclude<RecKind, null>) {
    if (typeof MediaRecorder === "undefined") {
      stream.getTracks().forEach((track) => track.stop());
      setCamError("이 브라우저는 녹음을 지원하지 않습니다. 최신 Safari, Chrome, Edge를 이용해 주세요.");
      return;
    }
    const mime = pickRecorderMime(kind !== "audio");
    let rec: MediaRecorder;
    try {
      rec = mime
        ? new MediaRecorder(stream, {
            mimeType: mime,
            ...(kind === "audio" ? {} : { videoBitsPerSecond: 1_200_000 }),
          })
        : new MediaRecorder(stream);
    } catch {
      try {
        rec = new MediaRecorder(stream);
      } catch {
        stream.getTracks().forEach((track) => track.stop());
        setCamError("이 브라우저에서는 녹음을 시작할 수 없습니다.");
        return;
      }
    }
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      window.clearInterval(recTimer.current);
      const type = rec.mimeType || (kind === "audio" ? "audio/webm" : "video/webm");
      const blob = new Blob(chunksRef.current, { type });
      if (blob.size > 0) {
        const prefix = kind === "audio" ? "audio" : kind === "screen" ? "screen" : "video";
        const name = `${prefix}-${Date.now()}.${extFor(type)}`;
        const file = new File([blob], name, { type });
        if (kind === "audio") {
          setAudioPreview({ file, url: URL.createObjectURL(blob) });
        } else {
          onFile(file);
        }
      } else if (kind === "audio") {
        setCamError("녹음된 소리가 없습니다. 마이크를 확인하고 다시 녹음해 주세요.");
      }
      setRecKind(null);
      setElapsed(0);
      if (kind !== "video") {
        stream.getTracks().forEach((t) => t.stop());
        if (kind === "screen") setCamOn(false);
      }
    };
    recorderRef.current = rec;
    try {
      rec.start(250);
    } catch {
      recorderRef.current = null;
      stream.getTracks().forEach((track) => track.stop());
      setCamError("이 브라우저에서는 녹음을 시작할 수 없습니다.");
      return;
    }
    setRecKind(kind);
    setElapsed(0);
    const started = Date.now();
    recTimer.current = window.setInterval(() => {
      const ms = Date.now() - started;
      setElapsed(ms);
      if (kind === "audio" && ms >= MAX_AUDIO_MS) stopRecorder();
      if (kind !== "audio" && ms >= MAX_VIDEO_MS) stopRecorder();
    }, 200);
  }

  function stopRecorder() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  async function toggleVideoRec() {
    if (recKind === "video") {
      stopRecorder();
      return;
    }
    const stream = await startCam(true);
    if (!stream) return;
    startRecorder(stream, "video");
  }

  async function toggleAudioRec() {
    if (recKind === "audio") {
      stopRecorder();
      return;
    }
    setCamError("");
    clearAudioPreview();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setCamError("이 브라우저는 녹음을 지원하지 않습니다. 최신 Safari, Chrome, Edge를 이용해 주세요.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      startRecorder(stream, "audio");
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotFoundError") {
        setCamError("연결된 마이크를 찾지 못했습니다.");
      } else if (name === "NotAllowedError" || name === "SecurityError") {
        setCamError("마이크 권한이 필요합니다. 브라우저 주소창에서 마이크를 허용해 주세요.");
      } else {
        setCamError("마이크를 시작하지 못했습니다. 다른 앱에서 마이크를 쓰는지 확인해 주세요.");
      }
    }
  }

  async function toggleScreen() {
    if (recKind === "screen") {
      stopRecorder();
      return;
    }
    setCamError("");
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "AbortError") throw err;
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      }
      streamRef.current = stream;
      setCamOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      });
      startRecorder(stream, "screen");
    } catch {
      setCamError("화면 공유를 허용해야 녹화할 수 있습니다");
    }
  }

  function toggleSearch(kind: SearchKind) {
    setSearchKind((cur) => (cur === kind ? null : kind));
    setHits([]);
    setWebHits([]);
    setQ("");
  }

  async function runSearch() {
    const query = q.trim();
    if (query.length < 2) return;
    setBusy("search");
    try {
      if (searchKind === "web") {
        const { results } = await api.searchWeb(query);
        setWebHits(results);
        return;
      }
      if (searchKind === "place") {
        const { results } = await api.geocode(query);
        setWebHits(
          results.map((r) => ({
            title: r.label,
            url: `https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=16/${r.lat}/${r.lng}`,
            snippet: r.label,
          })),
        );
        return;
      }
      const { results } = await api.searchImages(query, searchKind === "gif");
      setHits(results);
    } finally {
      setBusy("");
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setCamError("이 브라우저에서는 위치를 쓸 수 없습니다");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        onLink(
          `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`,
        );
      },
      () => setCamError("위치 권한이 필요합니다"),
    );
  }

  async function pick(url: string) {
    setBusy(url);
    try {
      const att = await api.importMediaUrl(url, boardSlug);
      onImported(att);
      setSearchKind(null);
    } finally {
      setBusy("");
    }
  }

  function drawCtx() {
    const canvas = canvasRef.current;
    return canvas ? canvas.getContext("2d") : null;
  }

  function pushUndo() {
    const canvas = canvasRef.current;
    const ctx = drawCtx();
    if (!canvas || !ctx) return;
    undoStack.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.current.length > 20) undoStack.current.shift();
  }

  function openDraw() {
    setDrawOpen(true);
    requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      undoStack.current = [];
    });
  }

  function pointerPos(e: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function onDrawDown(e: PointerEvent<HTMLCanvasElement>) {
    const ctx = drawCtx();
    if (!ctx || disabled) return;
    e.preventDefault();
    pushUndo();
    drawing.current = true;
    const point = pointerPos(e);
    lastPoint.current = point;
    ctx.fillStyle = penColor;
    ctx.beginPath();
    ctx.arc(point.x, point.y, penSize / 2, 0, Math.PI * 2);
    ctx.fill();
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onDrawMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !lastPoint.current) return;
    const ctx = drawCtx();
    if (!ctx) return;
    e.preventDefault();
    const next = pointerPos(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penSize;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastPoint.current.x, lastPoint.current.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    lastPoint.current = next;
  }

  function onDrawUp() {
    drawing.current = false;
    lastPoint.current = null;
  }

  function undoDraw() {
    const canvas = canvasRef.current;
    const ctx = drawCtx();
    const prev = undoStack.current.pop();
    if (!canvas || !ctx || !prev) return;
    ctx.putImageData(prev, 0, 0);
  }

  function clearDraw() {
    const canvas = canvasRef.current;
    const ctx = drawCtx();
    if (!canvas || !ctx) return;
    pushUndo();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function saveDraw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      onFile(new File([blob], `draw-${Date.now()}.png`, { type: "image/png" }));
      setDrawOpen(false);
    }, "image/png");
  }

  const elapsedSeconds = Math.floor(elapsed / 1000);
  const elapsedLabel = `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
  const recLabel =
    recKind === "video"
      ? `중지 ${elapsedLabel}`
      : recKind === "audio"
        ? `녹음 중지 ${elapsedLabel}`
        : recKind === "screen"
          ? `화면 중지 ${elapsedLabel}`
          : "";

  return (
    <div className="composer-media-tools">
      <div className="cmt-row cmt-primary" role="group" aria-label="첨부 도구">
        <button type="button" className="btn secondary" disabled={disabled} onClick={onPickFile}>
          <Icon name="plus" size={17} />파일
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => photoRef.current?.click()}>
          <Icon name="photo" size={17} />사진
        </button>
        <button type="button" className="btn secondary" aria-expanded={linkOpen} onClick={onToggleLink}>
          <Icon name="link" size={17} />링크
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => toggleSearch("image")} aria-expanded={searchKind === "image"}>
          <Icon name="search" size={17} />이미지
        </button>
        <button type="button" className="btn secondary" aria-expanded={more} aria-controls={more ? "composer-more-media" : undefined}
          disabled={recKind === "audio" || recKind === "screen"} onClick={() => setMore((v) => !v)}>
          <Icon name="more" size={17} />더보기
        </button>
      </div>
      <div className="cmt-row cmt-quick" role="group" aria-label="빠른 녹음과 그리기">
        <button
          type="button"
          className={`btn secondary${recKind === "audio" ? " is-active" : ""}`}
          disabled={disabled || (recKind !== null && recKind !== "audio")}
          aria-pressed={recKind === "audio"}
          onClick={() => void toggleAudioRec()}
        >
          {recKind === "audio" ? recLabel : "음성 녹음"}
        </button>
        <button
          type="button"
          className={`btn secondary${drawOpen ? " is-active" : ""}`}
          disabled={disabled || recKind !== null}
          aria-expanded={drawOpen}
          onClick={() => (drawOpen ? setDrawOpen(false) : openDraw())}
        >
          {drawOpen ? "그리기 닫기" : "바로 그리기"}
        </button>
      </div>
      {recKind === "audio" ? (
        <small className="cmt-rec-hint" aria-label="녹음 진행 시간">
          녹음 중 {elapsedLabel} / 1:30 · 최대 90초, 끝나면 미리들을 수 있어요
        </small>
      ) : null}
      {audioPreview ? (
        <div className="cmt-audio-preview">
          <strong>녹음 미리듣기</strong>
          <audio controls preload="metadata" src={audioPreview.url} />
          <div className="cmt-cam-actions">
            <button
              type="button"
              className="btn"
              disabled={disabled}
              onClick={() => {
                const file = audioPreview.file;
                clearAudioPreview();
                onFile(file);
              }}
            >
              녹음 첨부
            </button>
            <button type="button" className="btn secondary" disabled={disabled} onClick={() => void toggleAudioRec()}>
              다시 녹음
            </button>
            <button type="button" className="btn ghost" disabled={disabled} onClick={clearAudioPreview}>
              삭제
            </button>
          </div>
        </div>
      ) : null}
      {more ? <div className="cmt-row" id="composer-more-media" aria-label="추가 첨부 도구">
        <button
          type="button"
          className="btn secondary"
          disabled={disabled || recKind === "audio"}
          onClick={() => void (camOn ? stopCam() : startCam(false))}
        >
          {camOn ? "카메라 끄기" : "카메라"}
        </button>
        <button type="button" className="btn secondary" disabled={disabled || recKind === "video"} onClick={() => void toggleScreen()}>
          {recKind === "screen" ? recLabel : "화면 녹화"}
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => toggleSearch("gif")}>
          GIF
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => toggleSearch("web")}>
          웹 검색
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => toggleSearch("place")}>
          장소
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={useMyLocation}>
          내 위치
        </button>
      </div> : null}
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) {
              for (const file of e.target.files) onFile(file);
            }
            e.target.value = "";
          }}
        />
      {camError ? <small style={{ color: "var(--accent-2)" }}>{camError}</small> : null}
      {camOn ? (
        <div className="cmt-cam">
          <video ref={videoRef} autoPlay playsInline muted />
          <div className="cmt-cam-actions">
            <button type="button" className="btn secondary" onClick={snap} disabled={recKind === "video"}>
              사진
            </button>
            <button type="button" className={`btn ${recKind === "video" ? "" : "secondary"}`} onClick={() => void toggleVideoRec()}>
              {recKind === "video" ? recLabel : "영상 촬영"}
            </button>
          </div>
          {recKind === "video" ? <small className="cmt-rec-hint">최대 45초 · 끝나면 자동 업로드</small> : null}
        </div>
      ) : null}
      {drawOpen ? (
        <div className="cmt-draw">
          <div className="cmt-pen-tools" role="group" aria-label="펜 설정">
            <div className="cmt-pen-colors" role="group" aria-label="펜 색">
              {PEN_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  className={`cmt-pen-swatch${penColor === color.value ? " on" : ""}`}
                  style={{ background: color.value }}
                  aria-label={`${color.label} 펜`}
                  aria-pressed={penColor === color.value}
                  title={color.label}
                  onClick={() => setPenColor(color.value)}
                />
              ))}
            </div>
            <label className="cmt-pen-size">
              <span>굵기 {penSize}</span>
              <input
                type="range"
                min={1}
                max={24}
                step={1}
                value={penSize}
                aria-label="펜 굵기"
                onChange={(e) => setPenSize(Number(e.target.value))}
              />
            </label>
          </div>
          <canvas
            ref={canvasRef}
            width={640}
            height={360}
            aria-label="그림판. 손가락이나 마우스로 그린 뒤 그림 첨부를 누르세요."
            onPointerDown={onDrawDown}
            onPointerMove={onDrawMove}
            onPointerUp={onDrawUp}
            onPointerCancel={onDrawUp}
          />
          <div className="cmt-cam-actions">
            <button type="button" className="btn secondary" onClick={undoDraw} disabled={disabled}>
              실행취소
            </button>
            <button type="button" className="btn secondary" onClick={clearDraw} disabled={disabled}>
              전체 지우기
            </button>
            <button type="button" className="btn" onClick={saveDraw} disabled={disabled}>
              PNG 그림 첨부
            </button>
          </div>
        </div>
      ) : null}
      {searchKind ? (
        <div className="cmt-search">
          <div className="field-row">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                searchKind === "gif"
                  ? "GIF 검색"
                  : searchKind === "web"
                    ? "웹 검색"
                    : searchKind === "place"
                      ? "장소 검색"
                      : "이미지 검색"
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runSearch();
                }
              }}
            />
            <button type="button" className="btn secondary" onClick={() => void runSearch()} disabled={busy === "search"}>
              찾기
            </button>
          </div>
          {searchKind === "image" || searchKind === "gif" ? (
            <div className="cmt-hits">
              {hits.map((h) => (
                <button
                  key={h.url}
                  type="button"
                  className="cmt-hit"
                  disabled={Boolean(busy)}
                  onClick={() => void pick(h.url)}
                  title={h.title}
                >
                  <img src={h.thumb || h.url} alt={h.title} />
                </button>
              ))}
            </div>
          ) : (
            <div className="cmt-hits">
              {webHits.map((h) => (
                <button
                  key={h.url}
                  type="button"
                  className="btn secondary"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    onLink(h.url);
                    setSearchKind(null);
                  }}
                >
                  {h.title}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import type { RealtimeEvent } from "@shared/types";

export function useBoardSocket(
  slug: string | undefined,
  enabled: boolean,
  onEvent: (event: RealtimeEvent) => void,
) {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!slug || !enabled) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: number | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(
        `${proto}://${location.host}/api/boards/${encodeURIComponent(slug)}/ws`,
      );
      ws.onopen = () => {
        retry = 0;
        setConnected(true);
      };
      ws.onclose = () => {
        setConnected(false);
        if (closed) return;
        retry += 1;
        timer = window.setTimeout(connect, Math.min(1000 * 2 ** retry, 10000));
      };
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(String(msg.data)) as RealtimeEvent | { type: string };
          if ("type" in data && data.type !== "hello") {
            onEventRef.current(data as RealtimeEvent);
          }
        } catch {
          // ignore
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (timer) window.clearTimeout(timer);
      ws?.close();
    };
  }, [slug, enabled]);

  return { connected };
}

export function getDisplayName(): string {
  return localStorage.getItem("tboard_display_name") || "";
}

export function setDisplayName(name: string) {
  localStorage.setItem("tboard_display_name", name);
}

/** Readable cookie set by the worker (`tboard_author_key`). */
export function getAuthorKeyClient(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|; )tboard_author_key=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : "";
}

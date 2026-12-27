export type FrameState = { epoch: number; revision: number; ready: boolean; dirty: boolean };
export type CopyVersion = Pick<FrameState, "epoch" | "revision">;
type Pending = { resolve(value: object): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };
export type SlideFrame = ReturnType<typeof connectSlideFrame>;

export function connectSlideFrame(window: Window, changed: (state: FrameState) => void, download: (name: string, bytes: Uint8Array, version: CopyVersion) => void) {
  const bus = new MessageChannel();
  const pending = new Map<number, Pending>();
  let state: FrameState | null = null;
  let id = 0;
  let closed = false;
  const unavailable = () => Error("공식 편집기의 문서가 바뀌었거나 요청을 사용할 수 없습니다.");
  bus.port1.onmessage = ({ data }) => {
    if (closed || !data || typeof data !== "object") return;
    if (data.type === "state") {
      const candidate = data.state;
      if (!candidate || !Number.isSafeInteger(candidate.epoch) || !Number.isSafeInteger(candidate.revision) ||
          typeof candidate.ready !== "boolean" || (state && candidate.epoch < state.epoch)) return;
      state = { epoch: candidate.epoch, revision: candidate.revision, ready: candidate.ready, dirty: candidate.dirty === true };
      changed(state);
    } else if (data.type === "download") {
      if (typeof data.name !== "string" || data.name.length > 220 || !data.name.endsWith(".pptx") ||
          /[\x00-\x1f\x7f/\\:*?"<>|]/.test(data.name) || !(data.bytes instanceof Uint8Array) ||
          data.bytes.length > 25 * 1024 * 1024 || data.bytes[0] !== 80 || data.bytes[1] !== 75 ||
          data.bytes[2] !== 3 || data.bytes[3] !== 4 ||
          !Number.isSafeInteger(data.epoch) || !Number.isSafeInteger(data.revision) || data.epoch !== state?.epoch) return;
      download(data.name, data.bytes, { epoch: data.epoch, revision: data.revision });
    } else if (data.type === "result") {
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id); clearTimeout(job.timer);
      if (data.result && typeof data.result === "object") job.resolve(data.result);
      else job.reject(unavailable());
    }
  };
  window.postMessage({ type: "tboard-slides-connect" }, "*", [bus.port2]);
  return {
    state: () => closed ? null : state,
    request(type: "preview" | "execute", command: unknown, expected: FrameState): Promise<object> {
      if (closed || !state?.ready || state.epoch !== expected.epoch || state.revision !== expected.revision) {
        return Promise.reject(unavailable());
      }
      const jobId = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(jobId); reject(unavailable()); }, 4_000);
        pending.set(jobId, { resolve, reject, timer });
        bus.port1.postMessage({ type, id: jobId, command, epoch: expected.epoch, revision: expected.revision });
      });
    },
    confirmDownload(expected: CopyVersion) {
      if (!closed) bus.port1.postMessage({ type: "confirm-download", ...expected });
    },
    close() {
      closed = true;
      for (const job of pending.values()) {
        clearTimeout(job.timer); job.reject(unavailable());
      }
      pending.clear(); bus.port1.close();
    },
  };
}

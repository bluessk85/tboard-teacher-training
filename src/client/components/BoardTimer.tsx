import { useEffect, useState } from "react";

type Props = {
  endsAt: string | null | undefined;
  autoFreeze?: boolean;
  isOwner?: boolean;
  readoutOnly?: boolean;
  onStart?: (minutes: number, autoFreeze: boolean) => void;
  onStop?: () => void;
};

function remainingMs(endsAt: string | null | undefined): number {
  if (!endsAt) return 0;
  const t = Date.parse(endsAt);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, t - Date.now());
}

function fmt(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export function BoardTimer({ endsAt, autoFreeze = false, isOwner, readoutOnly, onStart, onStop }: Props) {
  const [nowTick, setNowTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [mins, setMins] = useState(3);
  const [freeze, setFreeze] = useState(autoFreeze);
  const left = remainingMs(endsAt);
  const running = Boolean(endsAt) && left > 0;
  const ended = Boolean(endsAt) && left === 0;

  useEffect(() => {
    if (!endsAt) return;
    const id = window.setInterval(() => setNowTick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [endsAt]);

  void nowTick;

  if (readoutOnly && !running && !ended) return null;

  return (
    <div className={`board-timer${readoutOnly ? " timer-inline" : ""}`}>
      {readoutOnly && (running || ended) ? (
        <span className={`timer-readout ${ended ? "ended" : ""}`} role="timer">
          {ended ? "시간 종료" : fmt(left)}
        </span>
      ) : null}
      {isOwner ? (
        <div className="timer-owner">
          <button
            type="button"
            className="btn secondary"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            타이머
          </button>
          {running ? (
            <button type="button" className="btn secondary" onClick={onStop}>
              정지
            </button>
          ) : null}
          {open ? (
            <div className="timer-pop">
              <div className="timer-mins">
                {[1, 3, 5, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`btn secondary ${mins === n ? "on" : ""}`}
                    onClick={() => setMins(n)}
                  >
                    {n}분
                  </button>
                ))}
              </div>
              <label className="timer-freeze">
                <input
                  type="checkbox"
                  checked={freeze}
                  onChange={(e) => setFreeze(e.target.checked)}
                />
                끝나면 동결
              </label>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onStart?.(mins, freeze);
                  setOpen(false);
                }}
              >
                시작
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

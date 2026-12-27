import {
  createContext,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useModalChrome } from "./useModalChrome";

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

const ConfirmCtx = createContext<(opts: ConfirmOptions) => Promise<boolean>>(async () => false);

function ConfirmDialog({
  pending,
  onClose,
}: {
  pending: Pending;
  onClose: (ok: boolean) => void;
}) {
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();
  const { containerRef } = useModalChrome({
    onClose: () => onClose(false),
    initialFocusRef: confirmBtnRef,
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => onClose(false)}>
      <div
        ref={containerRef as RefObject<HTMLDivElement>}
        className="panel modal form-stack confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={pending.message ? descId : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId}>{pending.title}</h2>
        {pending.message ? (
          <p id={descId} className="confirm-msg">
            {pending.message}
          </p>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={() => onClose(false)}>
            {pending.cancelLabel || "취소"}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className={`btn${pending.danger !== false ? " danger" : ""}`}
            onClick={() => onClose(true)}
          >
            {pending.confirmLabel || "확인"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setPending({ danger: true, ...opts, resolve });
    });
  }, []);

  function close(ok: boolean) {
    if (!pending) return;
    pending.resolve(ok);
    setPending(null);
  }

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {pending ? <ConfirmDialog pending={pending} onClose={close} /> : null}
    </ConfirmCtx.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmCtx);
}

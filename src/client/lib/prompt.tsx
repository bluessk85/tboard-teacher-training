import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useModalChrome } from "./useModalChrome";

export type PromptOptions = {
  title: string;
  message?: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** When true (default), confirm is disabled while the trimmed value is empty. */
  required?: boolean;
};

type Pending = PromptOptions & { resolve: (value: string | null) => void };

const PromptCtx = createContext<(opts: PromptOptions) => Promise<string | null>>(async () => null);

/** Accessible text-input dialog used by `usePrompt` (취소/확인). */
export function NameModal({
  pending,
  onResolve,
}: {
  pending: PromptOptions;
  onResolve: (value: string | null) => void;
}) {
  const titleId = useId();
  const descId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(pending.defaultValue ?? "");
  const required = pending.required !== false;
  const trimmed = value.trim();
  const canSubmit = !required || trimmed.length > 0;

  const { containerRef } = useModalChrome({
    onClose: () => onResolve(null),
    initialFocusRef: inputRef,
  });

  useEffect(() => {
    setValue(pending.defaultValue ?? "");
  }, [pending]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    onResolve(trimmed);
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => onResolve(null)}>
      <form
        ref={containerRef as RefObject<HTMLFormElement>}
        className="panel modal form-stack confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={pending.message ? descId : undefined}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <h2 id={titleId}>{pending.title}</h2>
        {pending.message ? (
          <p id={descId} className="confirm-msg">
            {pending.message}
          </p>
        ) : null}
        <div className="field">
          <label htmlFor={`${titleId}-input`}>{pending.label || "이름"}</label>
          <input
            id={`${titleId}-input`}
            ref={inputRef}
            value={value}
            placeholder={pending.placeholder}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={() => onResolve(null)}>
            {pending.cancelLabel || "취소"}
          </button>
          <button type="submit" className="btn" disabled={!canSubmit}>
            {pending.confirmLabel || "확인"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function PromptProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);

  const prompt = useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setPending({ required: true, ...opts, resolve });
    });
  }, []);

  function resolve(value: string | null) {
    if (!pending) return;
    pending.resolve(value);
    setPending(null);
  }

  return (
    <PromptCtx.Provider value={prompt}>
      {children}
      {pending ? <NameModal pending={pending} onResolve={resolve} /> : null}
    </PromptCtx.Provider>
  );
}

export function usePrompt() {
  return useContext(PromptCtx);
}

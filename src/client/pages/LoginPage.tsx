import { FormEvent, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";

export function LoginPage() {
  const { isOwner, loading, login } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && isOwner) return <Navigate to="/dashboard" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(password);
      navigate("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "로그인 실패");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell login-page">
      <div className="login-hero rise">
        <p className="brand">TBoard</p>
        <h1>나만의 협업 보드</h1>
        <p className="sub">소유자 비밀번호로 들어가 보드를 만들고, 링크로 함께 씁니다.</p>
      </div>
      <form
        className="panel login-card rise"
        onSubmit={onSubmit}
        style={{ animationDelay: "80ms" }}
        aria-busy={busy}
      >
        <div className="field">
          <label htmlFor="password">소유자 비밀번호</label>
          <input
            id="password"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="비밀번호 입력"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "login-error" : undefined}
          />
        </div>
        {error ? (
          <p className="error" id="login-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "확인 중…" : "들어가기"}
        </button>
      </form>
      <style>{`
        .login-page {
          display: grid;
          place-items: center;
          padding: 2rem 1rem 4rem;
          gap: 1.5rem;
        }
        .login-hero {
          text-align: center;
          max-width: 28rem;
        }
        .brand {
          font-family: var(--font);
          font-size: clamp(2.8rem, 8vw, 4.5rem);
          font-weight: 700;
          margin: 0;
          letter-spacing: -0.03em;
          color: var(--accent);
        }
        .login-hero h1 {
          font-size: 1.15rem;
          font-weight: 600;
          margin: 0.4rem 0 0.5rem;
        }
        .sub {
          color: var(--muted);
          margin: 0;
          line-height: 1.5;
        }
        .login-card {
          width: min(380px, 100%);
          padding: 1.4rem;
          display: grid;
          gap: 1rem;
          background: #fff;
          border: 1px solid rgba(28,25,23,0.1);
          box-shadow: 0 14px 40px rgba(28,25,23,0.1);
        }
        .login-card .field input:not([type="checkbox"]):not([type="radio"]) {
          min-height: 2.75rem;
          border-color: #0f766e;
        }
        .login-card .field input:not([type="checkbox"]):not([type="radio"]):focus-visible {
          border-color: #0f766e;
          outline: 2px solid #0f766e;
          outline-offset: 2px;
          box-shadow: var(--shadow-soft);
        }
        .error {
          color: var(--accent-2);
          margin: 0;
          font-size: 0.9rem;
        }
      `}</style>
    </div>
  );
}

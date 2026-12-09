"use client";
import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";

export default function Login() {
  const [user, setUser] = useState(""), [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [missing, setMissing] = useState(false);

  useEffect(() => {
    fetch("/api/auth", { cache: "no-store" }).then((r) => r.json()).then((s) => {
      if (s.missing) setMissing(true);
      else if (!s.enabled) location.replace("/chats"); // sin contraseña configurada (uso local): no hace falta ingresar
    }).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError("");
    const r = await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user, password }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: "Sin conexión." };
    if (r?.ok) {
      const next = new URLSearchParams(location.search).get("next");
      location.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/chats");
      return;
    }
    setError(j.error || "No se pudo iniciar sesión."); setBusy(false);
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit}>
        <img src="/logo.svg" alt="" width={64} height={60} style={{ alignSelf: "center" }} />
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 22 }}>Flux</h1>
          <p className="small muted" style={{ margin: "4px 0 0" }}>Ingresa para atender los chats de Fluxa</p>
        </div>
        {missing ? (
          <p className="notice warn">Flux está bloqueado porque aún no tiene contraseña. Agrega <code>FLUX_USER</code> y <code>FLUX_PASSWORD</code> en las variables de entorno del servidor y vuelve a publicar.</p>
        ) : (<>
          <div className="field">
            <label htmlFor="u">Usuario</label>
            <input id="u" className="input" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="p">Contraseña</label>
            <div className="pass">
              <input id="p" className="input" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              <button type="button" className="pass-eye" onClick={() => setShow((s) => !s)} aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={show} title={show ? "Ocultar contraseña" : "Mostrar contraseña"}>
                <Icon name={show ? "eyeOff" : "eye"} size={20} />
              </button>
            </div>
          </div>
          {error && <p className="notice bad" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy || !password}>{busy ? "Ingresando…" : "Ingresar"}</button>
        </>)}
      </form>
    </main>
  );
}

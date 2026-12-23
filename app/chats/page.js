"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Avatar, Bubble, shortTime, STAGE, tagOf } from "../components/chat-ui";
import ChatKpis from "../components/ChatKpis";
import Composer from "../components/Composer";
import { Icon } from "../components/Icon";
import Modal from "../components/Modal";

// Carpetas de la bandeja (nombres propios de FluxChat).
const FILTERS = [["todos", "Bandeja"], ["noleidos", "Sin atender"], ["favoritos", "Destacados"], ["flux", "Piloto Flux"], ["humano", "Asesoría"], ["ventas", "Cierres"]];
const PIN_LIMIT = 3;
const MUTE_OPTS = [["8h", "8 horas"], ["1w", "1 semana"], ["always", "Siempre"]];
const LONG_MS = 480; // tocar sin soltar (dedo, lápiz o mouse) para seleccionar
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function ToolBtn({ icon, tip, onClick, ...rest }) {
  return <button type="button" className="icon-btn tb" onClick={onClick} aria-label={tip} {...rest}><Icon name={icon} /><span className="btip" aria-hidden="true">{tip}</span></button>;
}
function MenuItem({ icon, label, onClick, danger, hint }) {
  return (
    <button type="button" role="menuitem" className={`sm-item ${danger ? "danger" : ""}`} onClick={onClick}>
      <span className="sm-ico"><Icon name={icon} size={18} /></span><span className="sm-txt">{label}{hint && <small>{hint}</small>}</span>
    </button>
  );
}

export default function ChatsPage() {
  const [chats, setChats] = useState([]);
  const [me, setMe] = useState(null);
  const [filter, setFilter] = useState("todos");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const [detail, setDetail] = useState(null);
  const [asClient, setAsClient] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false); // celular y tablet: la ficha se abre al tocar la foto de perfil
  const [newName, setNewName] = useState(""), [newCompany, setNewCompany] = useState("");
  // Selección (mantener oprimido) y lo que cuelga de ella
  const [picked, setPicked] = useState([]);
  const [archivedView, setArchivedView] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState(null); // { type, ... }
  const [toast, setToast] = useState("");
  const [teams, setTeams] = useState([]);
  const openInfoNext = useRef(false);
  const searchRef = useRef(null);
  useEffect(() => { // Ctrl+K (o ⌘K) lleva al buscador
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  const clearPick = useCallback(() => { setPicked([]); setMenu(false); }, []);
  useEffect(() => {
    // Logo de Flux = inicio: si ya estás en Chats, cierra el chat abierto y limpia búsqueda, filtros y selección.
    const home = () => { setSel(null); setDetail(null); setFilter("todos"); setQ(""); setCreating(false); setErr(""); setInfoOpen(false); setArchivedView(false); clearPick(); };
    window.addEventListener("flux:home", home);
    return () => window.removeEventListener("flux:home", home);
  }, [clearPick]);
  const logEnd = useRef(null);
  useEffect(() => { setInfoOpen(openInfoNext.current); openInfoNext.current = false; }, [sel]);
  useEffect(() => {
    if (!infoOpen) return;
    const esc = (e) => e.key === "Escape" && setInfoOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [infoOpen]);
  useEffect(() => {
    if (!picked.length || dialog) return;
    const esc = (e) => { if (e.key === "Escape") { if (menu) setMenu(false); else clearPick(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [picked.length, menu, dialog, clearPick]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3200); return () => clearTimeout(t); }, [toast]);
  // Ubicaciones en tiempo real que comparte esta ventana: id del mensaje → seguimiento del GPS.
  const watchers = useRef(new Map());
  const [sharing, setSharing] = useState([]);
  useEffect(() => {
    const id = Number(new URLSearchParams(location.search).get("c")); // enlace desde el tablero de KPI o un acceso directo
    if (id) setSel(id);
    api("/api/compartir").then((j) => setTeams(j.teams || [])).catch(() => {});
    const w = watchers.current;
    return () => { for (const x of w.values()) x.stop(false); };
  }, []);

  const loadList = useCallback(() => api("/api/chats").then((j) => { setChats(j.chats); setMe(j.me); }).catch(() => {}), []);
  const loadDetail = useCallback((id) => id && api(`/api/chats/${id}`).then(setDetail).catch(() => setDetail(null)), []);
  useEffect(() => { loadList(); const t = setInterval(loadList, 3000); return () => clearInterval(t); }, [loadList]);
  useEffect(() => { if (!sel) return; loadDetail(sel); const t = setInterval(() => loadDetail(sel), 2000); return () => clearInterval(t); }, [sel, loadDetail]);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: "end" }); }, [detail?.messages?.length, busy]);
  // Pestaña del navegador: no leídos de los chats sin silenciar ni archivar.
  useEffect(() => {
    const n = chats.filter((c) => c.unread > 0 && !c.muted && !c.archived).length;
    document.title = n ? `(${n}) Flux · Fluxa` : "Flux · Fluxa";
  }, [chats]);

  const lists = [...new Set(chats.map((c) => c.list).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const archived = chats.filter((c) => c.archived);
  const inFolder = (c, k) => {
    if (k === "flux") return c.mode === "flux";
    if (k === "humano") return c.mode === "human";
    if (k === "ventas") return c.status === "ganado";
    if (k === "noleidos") return c.unread > 0;
    if (k === "favoritos") return c.favorite;
    if (k.startsWith("lista:")) return c.list === k.slice(6);
    return true;
  };
  const inView = chats.filter((c) => c.archived === archivedView);
  const countOf = (k) => inView.filter((c) => inFolder(c, k)).length; // contador de cada carpeta
  const shown = inView.filter((c) => {
    if (q && !`${c.name} ${c.company ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    return inFolder(c, filter);
  }).sort((a, b) => (b.pinned_at ? 1 : 0) - (a.pinned_at ? 1 : 0) || (a.pinned_at && b.pinned_at ? b.pinned_at.localeCompare(a.pinned_at) : 0));
  useEffect(() => { if (filter.startsWith("lista:") && !lists.includes(filter.slice(6))) setFilter("todos"); }, [filter, lists.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Selección ──
  const pickedChats = chats.filter((c) => picked.includes(c.id));
  const selecting = picked.length > 0;
  useEffect(() => { // si un chat seleccionado desaparece de la lista, sale de la selección
    if (picked.length && pickedChats.length !== picked.length) setPicked(pickedChats.map((c) => c.id));
  }, [chats]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id, only) => setPicked((p) => (p.includes(id) ? (only ? p : p.filter((x) => x !== id)) : [...p, id]));
  const press = useRef({ t: 0, x: 0, y: 0, fired: false });
  function pressStart(e, id) {
    if (e.button > 0) return; // clic derecho: lo maneja onContextMenu
    const p = press.current; clearTimeout(p.t);
    Object.assign(p, { fired: false, x: e.clientX, y: e.clientY });
    p.t = setTimeout(() => { p.t = 0; p.fired = true; navigator.vibrate?.(25); toggle(id, true); }, LONG_MS);
  }
  function pressMove(e) { const p = press.current; if (p.t && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(p.t); p.t = 0; } }
  function pressEnd() { const p = press.current; clearTimeout(p.t); p.t = 0; }
  function rowClick(id) {
    if (press.current.fired) { press.current.fired = false; return; } // venía de mantener oprimido
    if (selecting) return toggle(id);
    setSel(id); setErr("");
  }
  function rowMenu(e, id) { e.preventDefault(); pressEnd(); if (!press.current.fired) toggle(id, true); press.current.fired = true; }

  const all = (k) => pickedChats.length > 0 && pickedChats.every((c) => c[k]);
  const one = pickedChats.length === 1 ? pickedChats[0] : null;
  async function act(action, value, msg) {
    setMenu(false);
    try {
      await api("/api/chats/actions", { method: "POST", body: { ids: picked, action, value } });
      if (msg) setToast(msg);
      clearPick(); setDialog(null);
      if (action === "delete" && picked.includes(sel)) { setSel(null); setDetail(null); }
      await loadList(); if (sel) loadDetail(sel);
    } catch (x) {
      if (x.data?.paywall) { setDialog({ type: "pro", pinned: x.data.pinned }); return; }
      setToast(x.message);
    }
  }
  const n = picked.length, chatsN = plural(n, "chat", "chats");
  function pinToggle() {
    if (all("pinned_at")) return act("unpin", null, n === 1 ? "Chat desanclado" : `${chatsN} desanclados`);
    const already = chats.filter((c) => c.pinned_at).length;
    const adding = pickedChats.filter((c) => !c.pinned_at).length;
    if (already + adding > PIN_LIMIT) return setDialog({ type: "pro", pinned: already });
    act("pin", null, n === 1 ? "Chat anclado" : `${chatsN} anclados`);
  }
  async function shortcut() {
    setMenu(false);
    const c = one; if (!c) return;
    const url = `${location.origin}/chats?c=${c.id}`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: `${c.name} · Flux`, url }); clearPick(); return; } catch (e) { if (e?.name === "AbortError") return; }
    }
    setDialog({ type: "shortcut", url, name: c.name });
  }
  function viewContact() {
    const c = one; setMenu(false); clearPick();
    if (!c) return;
    openInfoNext.current = true;
    if (sel === c.id) setInfoOpen(true); else setSel(c.id);
  }

  const c = detail?.chat;
  const isTest = c?.kind === "test";
  const writeAsClient = isTest && asClient;

  const as = writeAsClient ? "client" : "human";
  // Chulos: en WhatsApp vienen de Meta (enviado, entregado, leído, fallido). En los chats de prueba, un mensaje
  // queda «leído» cuando el cliente escribe después de él y «entregado» mientras tanto.
  const lastClientId = detail?.messages?.reduce((a, m) => (m.role === "client" ? m.id : a), 0) ?? 0;
  function tickOf(m) {
    if (m.role === "client") return null;
    if (["sent", "delivered", "read", "failed"].includes(m.status)) return m.status;
    if (c?.kind === "real") return "sent";
    return m.id < lastClientId ? "read" : "delivered";
  }
  async function post(body) {
    if (!c) return null;
    setErr(""); setBusy(true);
    try { return await api(`/api/chats/${c.id}/messages`, { method: "POST", body }); }
    catch (x) { setErr(x.message); return null; }
    finally { setBusy(false); loadDetail(c.id); loadList(); }
  }
  const sendText = async (t) => !!(await post({ as, text: t }));
  function sendFile(file, o = {}) {
    const f = new FormData();
    f.append("as", as); f.append("file", file, file.name);
    if (o.caption) f.append("caption", o.caption);
    if (o.kind) f.append("kind", o.kind);
    if (o.duration) f.append("duration", String(o.duration));
    if (o.voice) f.append("voice", "1");
    return post(f);
  }
  async function sendLocation(loc) {
    const j = await post({ as, ...loc });
    if (loc.type === "live_location" && j?.message) startLive(c.id, j.message.id, loc.minutes);
  }
  function startLive(convId, mid, minutes) {
    let last = 0;
    const url = `/api/chats/${convId}/messages/${mid}`;
    const watch = navigator.geolocation.watchPosition((p) => {
      if (Date.now() - last < 8000) return; // como mucho una actualización cada 8 s
      last = Date.now();
      api(url, { method: "PATCH", body: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } })
        .then((j) => { if (j.ended) stop(false); }).catch(() => {});
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
    const timer = setTimeout(() => stop(false), minutes * 60_000 + 1000);
    function stop(tell = true) {
      navigator.geolocation.clearWatch(watch); clearTimeout(timer);
      watchers.current.delete(mid); setSharing([...watchers.current.keys()]);
      if (tell) api(url, { method: "PATCH", body: { stop: true } }).catch(() => {}).finally(() => loadDetail(convId));
    }
    watchers.current.set(mid, { stop });
    setSharing([...watchers.current.keys()]);
  }
  const stopLive = (m) => watchers.current.get(m.id)?.stop(true);
  async function setMode(mode) { setBusy(true); try { await api(`/api/chats/${c.id}`, { method: "PATCH", body: { mode } }); } catch (x) { setErr(x.message); } setBusy(false); loadDetail(c.id); loadList(); }
  async function createTest(e) {
    e.preventDefault();
    const j = await api("/api/chats", { method: "POST", body: { name: newName, company: newCompany } });
    setCreating(false); setNewName(""); setNewCompany(""); setAsClient(true); setArchivedView(false); await loadList(); setSel(j.chat.id);
  }
  async function removeTest() {
    if (!confirm("¿Borrar este chat de prueba?")) return;
    await api(`/api/chats/${c.id}`, { method: "DELETE" }); setSel(null); setDetail(null); loadList();
  }
  async function unblockOpen() {
    try { await api("/api/chats/actions", { method: "POST", body: { ids: [c.id], action: "unblock" } }); setToast("Chat desbloqueado"); } catch (x) { setErr(x.message); }
    loadDetail(c.id); loadList();
  }
  const [tTeam, setTTeam] = useState(""), [tCode, setTCode] = useState(""), [tMsg, setTMsg] = useState("");
  useEffect(() => { setTTeam(""); setTCode(""); setTMsg(""); }, [sel]);
  async function transfer(body) {
    setTMsg("");
    try { const j = await api(`/api/chats/${c.id}`, { method: "PATCH", body: { transfer: body } }); setTMsg(`Transferido a ${j.to}.`); setTCode(""); loadDetail(c.id); loadList(); }
    catch (x) { setTMsg(x.message); }
  }

  return (
    <main className="main" data-open={sel ? "1" : "0"}>
      <section className="list" aria-label="Lista de chats">
        {selecting ? (
          <div className="sel-bar" role="toolbar" aria-label={`${chatsN} seleccionados`}>
            <button type="button" className="icon-btn" onClick={clearPick} aria-label="Cancelar selección"><Icon name="back" /></button>
            <b className="sel-n" aria-live="polite">{n}</b>
            <span style={{ flex: 1 }} />
            <ToolBtn icon={all("pinned_at") ? "thumbOff" : "thumb"} tip={all("pinned_at") ? "Desanclar" : "Anclar arriba"} onClick={pinToggle} />
            <ToolBtn icon="trash" tip="Descartar" onClick={() => { setMenu(false); setDialog({ type: "delete" }); }} />
            <ToolBtn icon={all("muted") ? "bell" : "bellOff"} tip={all("muted") ? "Reanudar avisos" : "Pausar avisos"} onClick={() => { setMenu(false); if (all("muted")) act("unmute", null, "Avisos reanudados"); else setDialog({ type: "mute", value: "8h" }); }} />
            <ToolBtn icon={archivedView ? "unarchive" : "archive"} tip={archivedView ? "Devolver a la bandeja" : "Apartar"} onClick={() => act(archivedView ? "unarchive" : "archive", null, archivedView ? (n === 1 ? "Chat devuelto a la bandeja" : `${chatsN} devueltos a la bandeja`) : (n === 1 ? "Chat apartado" : `${chatsN} apartados`))} />
            <div className="sm-wrap">
              <ToolBtn icon="dots" tip="Más acciones" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu" />
              {menu && (<>
                <div className="sm-back" onPointerDown={() => setMenu(false)} />
                <div className="sel-menu" role="menu" aria-label="Más acciones">
                  {one && <MenuItem icon="shortcut" label="Crear acceso directo" onClick={shortcut} />}
                  {one && <MenuItem icon="user" label="Ver contacto" onClick={viewContact} />}
                  {pickedChats.some((x) => x.unread > 0)
                    ? <MenuItem icon="checks" label="Marcar como leído" onClick={() => act("read", null, "Marcado como leído")} />
                    : <MenuItem icon="unreadDot" label="Marcar como no leído" onClick={() => act("unread", null, "Marcado como no leído")} />}
                  <MenuItem icon="selectAll" label="Seleccionar todos" onClick={() => { setPicked(shown.map((x) => x.id)); setMenu(false); }} />
                  <MenuItem icon="shield" label={all("restricted") ? "Quitar restricción" : "Restringir chat"} hint={all("restricted") ? null : "Solo tú y tus líderes"} onClick={() => act(all("restricted") ? "unrestrict" : "restrict", null, all("restricted") ? "Restricción quitada" : "Chat restringido: no se comparte")} />
                  <MenuItem icon={all("favorite") ? "starFill" : "star"} label={all("favorite") ? "Quitar de Destacados" : "Destacar"} onClick={() => act(all("favorite") ? "unfavorite" : "favorite", null, all("favorite") ? "Quitado de Destacados" : "Añadido a Destacados")} />
                  <MenuItem icon="list" label="Añadir a lista" onClick={() => { setMenu(false); setDialog({ type: "list", value: one?.list || lists[0] || "", name: "" }); }} />
                  <MenuItem icon="eraser" label="Vaciar chat" onClick={() => { setMenu(false); setDialog({ type: "clear" }); }} />
                  <MenuItem icon="block" danger={!all("blocked")} label={all("blocked") ? "Desbloquear" : "Bloquear"} onClick={() => { setMenu(false); if (all("blocked")) act("unblock", null, "Desbloqueado"); else setDialog({ type: "block" }); }} />
                </div>
              </>)}
            </div>
          </div>
        ) : (
          <div className="list-head">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              {archivedView
                ? <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: -10 }}><button type="button" className="icon-btn" onClick={() => setArchivedView(false)} aria-label="Volver a la bandeja"><Icon name="back" /></button><h1 className="brand-title">Apartados</h1></div>
                : <div className="brand-head">
                    <h1 className="brand-title">Flux<span className="brand-grad">Chat</span></h1>
                    <span className="brand-live"><span className="live-dot" aria-hidden="true" />Flux · En línea</span>
                  </div>}
              {!archivedView && <button className="btn sm grad-btn" onClick={() => setCreating(!creating)} aria-expanded={creating}><Icon name="plus" size={16} />Chat de prueba</button>}
            </div>
            {creating && !archivedView && (
              <form onSubmit={createTest} className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <p className="small muted" style={{ margin: 0 }}>Simula a un cliente que le escribe al negocio: tú escribes como el cliente y Flux responde de verdad.</p>
                <input className="input" aria-label="Nombre del cliente" placeholder="Nombre del cliente" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <input className="input" aria-label="Empresa" placeholder="Empresa (opcional)" value={newCompany} onChange={(e) => setNewCompany(e.target.value)} />
                <button className="btn primary">Crear chat</button>
              </form>
            )}
            <label className="search"><Icon name="search" size={18} /><input ref={searchRef} aria-label="Buscar chat" placeholder="Buscar contacto o empresa" value={q} onChange={(e) => setQ(e.target.value)} /><kbd className="kbd" aria-hidden="true">Ctrl+K</kbd></label>
            <nav className="folders" aria-label="Carpetas de la bandeja">
              {FILTERS.map(([k, l]) => <button key={k} type="button" className={`folder f-${k} ${filter === k ? "on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<span className="f-n">{countOf(k)}</span></button>)}
              {lists.map((l) => <button key={l} type="button" className={`folder ${filter === "lista:" + l ? "on" : ""}`} aria-pressed={filter === "lista:" + l} onClick={() => setFilter("lista:" + l)}><Icon name="list" size={13} />{l}<span className="f-n">{countOf("lista:" + l)}</span></button>)}
            </nav>
          </div>
        )}
        <div className="rows cards">
          {!archivedView && archived.length > 0 && !q && (
            <button type="button" className="row arch-row" onClick={() => { setArchivedView(true); clearPick(); }}>
              <span className="arch-ico"><Icon name="archive" size={20} /></span>
              <span style={{ flex: 1, fontWeight: 600 }}>Apartados</span>
              <span className="small arch-n">{archived.filter((x) => x.unread > 0).length || archived.length}</span>
            </button>
          )}
          {shown.length === 0 && <p className="muted" style={{ padding: "8px 18px" }}>{archivedView ? "No hay chats apartados." : chats.length ? "Ningún chat coincide." : "Aún no hay chats. Cuando un cliente escriba por WhatsApp aparecerá aquí. Mientras tanto, crea un chat de prueba."}</p>}
          {shown.map((x) => {
            const [tl, tc] = tagOf(x); const on = x.id === sel; const isPicked = picked.includes(x.id);
            const area = (me?.admin || me?.leader || !x.mine) && (x.team_name || (me?.admin ? "Sin área" : null));
            return (
              <button key={x.id} className={`row ${on && !selecting ? "on" : ""} ${isPicked ? "picked" : ""}`} aria-pressed={selecting ? isPicked : undefined}
                onClick={() => rowClick(x.id)} onContextMenu={(e) => rowMenu(e, x.id)}
                onPointerDown={(e) => pressStart(e, x.id)} onPointerMove={pressMove} onPointerUp={pressEnd} onPointerLeave={pressEnd} onPointerCancel={pressEnd}>
                <span className="av-wrap"><Avatar id={x.id} name={x.name} />{isPicked && <span className="av-check" aria-hidden="true"><Icon name="check" size={13} /></span>}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="ellipsis row-name">{x.name}</span><span className={`small ${x.unread > 0 && !x.muted ? "acc-time" : "muted"}`} style={{ flexShrink: 0 }}>{shortTime(x.updated_at)}</span></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="ellipsis muted" style={{ fontSize: 13, flex: 1 }}>{x.blocked ? "Bloqueado" : x.last_text || "Sin mensajes"}</span>
                    <span className="row-ico">
                      {x.muted && <span title="Avisos en pausa"><Icon name="bellOff" size={15} /></span>}
                      {x.pinned_at && <span title="Anclado"><Icon name="thumb" size={15} /></span>}
                      {x.unread > 0 && !on && <span className={`badge ${x.muted ? "mute" : ""}`}>{x.unread}</span>}
                    </span>
                  </div>
                  <div className="row-tags">
                    <span className={`tag ${tc}`}>{tl}</span>
                    {x.kind === "test" && <span className="tag">Prueba</span>}
                    {area && <span className="tag area"><Icon name="users" size={11} />{area}</span>}
                    {!x.mine && x.agent_name && (me?.admin || me?.leader || x.agent_id) && <span className="tag">{x.agent_name}</span>}
                    {x.favorite && <span className="tag fav" title="Destacado"><Icon name="starFill" size={11} /></span>}
                    {x.restricted && <span className="tag" title="Restringido: no se comparte"><Icon name="lock" size={11} /></span>}
                    {x.list && <span className="tag"><Icon name="list" size={11} />{x.list}</span>}
                    {x.blocked && <span className="tag no">Bloqueado</span>}
                  </div>
                </div>
              </button>);
          })}
        </div>
        {!selecting && shown.length > 0 && <p className="list-hint small muted"><span>Toca sin soltar una conversación (o clic derecho) para anclarla, apartarla o pausar sus avisos.</span></p>}
      </section>

      <section className="conv" aria-label="Conversación">
        {!c ? <Welcome /> : (<>
          <header className="conv-head">
            <button className="icon-btn only-mobile" onClick={() => { setSel(null); setDetail(null); }} aria-label="Volver a los chats"><Icon name="back" /></button>
            <button type="button" className="conv-who" onClick={() => setInfoOpen(true)} aria-label={`Ver la ficha y los tiempos de ${c.name}`} title="Ver ficha del cliente">
              <Avatar id={c.id} name={c.name} size={42} />
              <span className="conv-who-txt"><span className="ellipsis" style={{ fontWeight: 600, fontSize: 16 }}>{c.name}{c.restricted && <span className="who-lock" title="Restringido"><Icon name="lock" size={13} /></span>}</span><span className="small muted ellipsis">{[c.company, c.phone && `+${c.phone}`, isTest && "chat de prueba", c.team?.name].filter(Boolean).join(" · ")}<span className="conv-who-hint"> · toca para ver la ficha</span></span></span>
            </button>
            {!c.blocked && <span className={`tag mode-tag ${c.mode === "human" ? "human" : "flux"}`} style={{ fontSize: 12, padding: "6px 12px" }}>{c.mode === "human" ? (c.wait_since ? `En fila · ${Math.max(0, Math.round((Date.now() - c.wait_since) / 60000))} min sin atender` : "Atiende una persona") : "Flux responde"}</span>}
            {!c.blocked && <button className="btn mode-btn" disabled={busy} onClick={() => setMode(c.mode === "human" ? "flux" : "human")}>{c.mode === "human" ? "Devolver a Flux" : "Tomar el chat"}</button>}
          </header>
          <div className="log" role="log" aria-live="polite">
            {detail.messages.length === 0 && <p className="muted" style={{ alignSelf: "center", textAlign: "center", maxWidth: 380 }}>{isTest ? "Escribe abajo como si fueras el cliente. Flux le responderá como lo haría por WhatsApp." : "Aún no hay mensajes."}</p>}
            {detail.messages.map((m, i) => <Bubble key={m.id} m={m} sharing={sharing.includes(m.id)} onStopLive={stopLive} tick={tickOf(m)} onPick={isTest && !busy && i === detail.messages.length - 1 ? (b) => post({ as: "client", text: b }) : undefined} />)}
            {busy && writeAsClient && <span className="typing">Flux está escribiendo…</span>}
            <div ref={logEnd} />
          </div>
          {err && <p className="notice bad" role="alert" style={{ margin: "0 20px 8px" }}>{err}</p>}
          {c.blocked ? (
            <div className="blocked-bar"><Icon name="block" size={18} /><span>Bloqueaste este chat. Flux no le responde y sus mensajes nuevos no llegan.</span><button className="btn sm" onClick={unblockOpen}>Desbloquear</button></div>
          ) : (
            <Composer key={c.id} busy={busy} onText={sendText} onFile={sendFile} onLocation={sendLocation} onError={setErr}
              placeholder={writeAsClient ? "Escribe como el cliente…" : c.mode === "human" ? "Escribe tu respuesta al cliente" : "Escribe para intervenir (Flux se pausa en este chat)"}
              prefix={isTest && (
                <select className="select as-select" aria-label="Escribir como" title="Escribir como" value={asClient ? "client" : "human"} onChange={(e) => setAsClient(e.target.value === "client")}>
                  <option value="client">Cliente</option><option value="human">Asesor</option>
                </select>
              )} />
          )}
        </>)}
      </section>

      {c && (
        <aside className={`info ${infoOpen ? "open" : ""}`} aria-label="Ficha del cliente">
          <div className="info-bar">
            <button type="button" className="icon-btn" onClick={() => setInfoOpen(false)} aria-label="Volver al chat"><Icon name="back" /></button>
            <b>Ficha del cliente</b>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
            <Avatar id={c.id} name={c.name} size={72} />
            <div style={{ fontWeight: 600, fontSize: 16 }}>{c.name}</div>
            {c.company && <div className="muted" style={{ fontSize: 13 }}>{c.company}</div>}
          </div>
          <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, background: "var(--raised)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Interés</span><b>{c.interest == null ? "Sin datos aún" : `${c.interest >= 70 ? "Alto" : c.interest >= 40 ? "Medio" : "Bajo"} · ${c.interest}/100`}</b></div>
            <div className="bar"><div style={{ width: `${c.interest ?? 0}%` }} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Etapa</span><span>{STAGE[c.stage] ?? c.stage}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Atiende</span><span>{c.mode === "human" ? "Una persona" : "Flux"}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8 }}><span className="muted">Área</span><span style={{ textAlign: "right" }}>{c.team?.name ?? "Sin área"}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8 }}><span className="muted">Asignado a</span><span style={{ textAlign: "right" }}>{c.agent ? `${c.agent.name} · ${c.agent.code}` : "Nadie aún (fila del área)"}</span></div>
          </div>
          {c.canManage && (
            <div className="card transfer" style={{ padding: 16, background: "var(--raised)" }}>
              <h2 style={{ fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}><Icon name="transfer" size={16} />Transferir chat</h2>
              <div className="tr-row">
                <select className="select" aria-label="Área de destino" value={tTeam} onChange={(e) => setTTeam(e.target.value)}>
                  <option value="">A un área…</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button className="btn sm" disabled={!tTeam} onClick={() => transfer({ team_id: Number(tTeam) })}>Enviar</button>
              </div>
              <form className="tr-row" onSubmit={(e) => { e.preventDefault(); transfer({ code: tCode }); }}>
                <input className="input" aria-label="ID de la persona" placeholder="O a una persona: FX-XXXXXX" value={tCode} onChange={(e) => setTCode(e.target.value.toUpperCase())} />
                <button className="btn sm" disabled={tCode.replace(/[^A-Z0-9]/gi, "").length < 6}>Enviar</button>
              </form>
              {tMsg && <p className="small" style={{ margin: 0 }} role="status">{tMsg}</p>}
            </div>
          )}
          <ChatKpis messages={detail.messages} ansSecs={detail.ansSecs} />
          <div>
            <h2 style={{ fontSize: 14, marginBottom: 6 }}>Respuestas del cliente</h2>
            {c.answers.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Flux las irá registrando mientras conversa.</p> :
              c.answers.map((a, i) => <div key={i} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}><div className="small muted">{a.q}</div><div style={{ fontSize: 13 }}>{a.a}</div></div>)}
          </div>
          <BrainPanel brain={detail.brain} />
          {isTest && <button className="btn ghost" onClick={removeTest}><Icon name="trash" size={16} />Borrar chat de prueba</button>}
        </aside>
      )}

      {/* ── Ventanas de las acciones ── */}
      {dialog?.type === "mute" && (
        <Modal title={n === 1 ? `¿Pausar los avisos de ${one?.name}?` : `¿Pausar los avisos de ${chatsN}?`} icon="bellOff" onClose={() => setDialog(null)}
          actions={<><button className="btn ghost" onClick={() => setDialog(null)}>Cancelar</button><button className="btn primary" onClick={() => act("mute", dialog.value, n === 1 ? "Avisos en pausa" : `Avisos en pausa en ${chatsN}`)}>Pausar avisos</button></>}>
          <p className="muted" style={{ marginTop: 0 }}>No te avisará de los mensajes nuevos: el contador queda en gris y no suma en la pestaña.</p>
          <div className="radios" role="radiogroup" aria-label="Tiempo">
            {MUTE_OPTS.map(([k, l]) => <label key={k} className={`radio ${dialog.value === k ? "on" : ""}`}><input type="radio" name="mute" checked={dialog.value === k} onChange={() => setDialog({ ...dialog, value: k })} />{l}</label>)}
          </div>
        </Modal>
      )}
      {dialog?.type === "delete" && (
        <Modal title={n === 1 ? `¿Descartar el chat con ${one?.name}?` : `¿Descartar ${chatsN}?`} icon="trash" onClose={() => setDialog(null)}
          actions={<><button className="btn ghost" onClick={() => setDialog(null)}>Cancelar</button><button className="btn danger" onClick={() => act("delete", null, n === 1 ? "Chat descartado" : `${chatsN} descartados`)}>Descartar</button></>}>
          <p className="muted" style={{ margin: 0 }}>Los <b>chats de prueba</b> se borran del todo. Los de <b>WhatsApp</b> desaparecen solo de tu lista (el historial queda para la auditoría del área) y vuelven si el cliente escribe de nuevo.</p>
        </Modal>
      )}
      {dialog?.type === "clear" && (
        <Modal title={n === 1 ? `¿Vaciar el chat con ${one?.name}?` : `¿Vaciar ${chatsN}?`} icon="eraser" onClose={() => setDialog(null)}
          actions={<><button className="btn ghost" onClick={() => setDialog(null)}>Cancelar</button><button className="btn danger" onClick={() => act("clear", null, n === 1 ? "Chat vaciado" : `${chatsN} vaciados`)}>Vaciar</button></>}>
          <p className="muted" style={{ margin: 0 }}>Se quitan todos los mensajes de tu vista. En los <b>chats de prueba</b> la conversación vuelve a empezar desde cero; en los de <b>WhatsApp</b> el historial se conserva para la auditoría.</p>
        </Modal>
      )}
      {dialog?.type === "block" && (
        <Modal title={n === 1 ? `¿Bloquear a ${one?.name}?` : `¿Bloquear ${chatsN}?`} icon="block" onClose={() => setDialog(null)}
          actions={<><button className="btn ghost" onClick={() => setDialog(null)}>Cancelar</button><button className="btn danger" onClick={() => act("block", null, n === 1 ? "Contacto bloqueado" : `${chatsN} bloqueados`)}>Bloquear</button></>}>
          <p className="muted" style={{ margin: 0 }}>Flux deja de responderle y sus mensajes nuevos de WhatsApp no se reciben. Afecta a todo el equipo; puedes desbloquearlo cuando quieras.</p>
        </Modal>
      )}
      {dialog?.type === "list" && (
        <Modal title="Añadir a lista" icon="list" onClose={() => setDialog(null)}
          actions={<>
            {pickedChats.some((x) => x.list) && <button className="btn ghost" onClick={() => act("list", "", "Quitado de la lista")}>Quitar de la lista</button>}
            <button className="btn primary" disabled={!(dialog.name.trim() || dialog.value)} onClick={() => { const l = dialog.name.trim() || dialog.value; act("list", l, `Añadido a «${l}»`); }}>Guardar</button>
          </>}>
          <p className="muted" style={{ marginTop: 0 }}>Agrupa chats en tus propias listas (por ejemplo «Clientes VIP» o «Por cotizar»). Aparecen como filtros arriba de los chats.</p>
          {lists.length > 0 && (
            <div className="radios" role="radiogroup" aria-label="Listas">
              {lists.map((l) => <label key={l} className={`radio ${!dialog.name && dialog.value === l ? "on" : ""}`}><input type="radio" name="list" checked={!dialog.name && dialog.value === l} onChange={() => setDialog({ ...dialog, value: l, name: "" })} />{l}</label>)}
            </div>
          )}
          <input className="input" style={{ marginTop: 10 }} maxLength={30} placeholder="Nueva lista…" aria-label="Nueva lista" value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} data-autofocus={lists.length ? undefined : ""} />
        </Modal>
      )}
      {dialog?.type === "shortcut" && (
        <Modal title="Acceso directo" icon="shortcut" onClose={() => setDialog(null)}
          actions={<button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(dialog.url); setToast("Enlace copiado"); } catch { setToast("No se pudo copiar"); } setDialog(null); clearPick(); }}><Icon name="copy" size={16} />Copiar enlace</button>}>
          <p className="muted" style={{ marginTop: 0 }}>Abre el chat con <b>{dialog.name}</b> de un solo toque. Arrastra este botón a tu escritorio o a la barra de favoritos, o copia el enlace.</p>
          <a className="shortcut-pill" href={dialog.url} draggable onClick={(e) => e.preventDefault()}><img src="/logo.svg" alt="" width={22} height={20} />{dialog.name} · Flux</a>
        </Modal>
      )}
      {dialog?.type === "pro" && (
        <Modal title="Ancla hasta 3 chats" icon="crown" onClose={() => setDialog(null)}
          actions={<><button className="btn ghost" disabled title="Los pagos aún no están habilitados">Flux Pro · Próximamente</button><button className="btn primary" onClick={() => setDialog(null)}>Entendido</button></>}>
          <div className="pro">
            <p style={{ marginTop: 0 }}>Tu plan incluye <b>{PIN_LIMIT} chats anclados</b> (tienes {dialog.pinned ?? PIN_LIMIT}). Para anclar más necesitarás <b className="pro-name">Flux Pro</b>, el plan de pago.</p>
            <p className="notice" style={{ margin: 0 }}>Por ahora los pagos no están habilitados. Cuando lo estén, podrás activarlo desde aquí. Mientras tanto, desancla uno para anclar otro.</p>
          </div>
        </Modal>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

/** Pantalla de inicio de Chats (sin chat abierto): FluxBot saluda y explica qué hacer. */
function Welcome() {
  return (
    <div className="welcome">
      <div className="wl-mid">
        <div className="wl-bot" aria-hidden="true">
          <span className="wl-glow" />
          <svg viewBox="0 0 210 210" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="wbBody" x1="45" y1="35" x2="165" y2="175" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor="#1E223D" /><stop offset="100%" stopColor="#0D1021" /></linearGradient>
              <linearGradient id="wbNeon" x1="40" y1="40" x2="170" y2="170" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor="#2CF2D6" /><stop offset="100%" stopColor="#7D56F4" /></linearGradient>
              <linearGradient id="wbVisor" x1="65" y1="62" x2="145" y2="102" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor="#060814" /><stop offset="100%" stopColor="#12162E" /></linearGradient>
            </defs>
            <g className="wb-ring">
              <circle cx="105" cy="105" r="88" stroke="url(#wbNeon)" strokeWidth="1.3" strokeDasharray="18 10 4 10" opacity="0.5" />
              <circle cx="105" cy="17" r="3.5" fill="#2CF2D6" />
              <circle cx="105" cy="193" r="3.5" fill="#7D56F4" />
            </g>
            <ellipse cx="105" cy="184" rx="34" ry="6" fill="#2CF2D6" opacity="0.2" />
            <g className="wb-float">
              <line x1="105" y1="26" x2="105" y2="44" stroke="url(#wbNeon)" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="105" cy="22" r="6" fill="#2CF2D6" />
              <circle className="wb-halo" cx="105" cy="22" r="11" stroke="#2CF2D6" strokeWidth="1.4" opacity="0.6" />
              <rect x="48" y="68" width="10" height="26" rx="5" fill="#7D56F4" />
              <rect x="152" y="68" width="10" height="26" rx="5" fill="#2CF2D6" />
              <rect x="56" y="44" width="98" height="68" rx="26" fill="url(#wbBody)" stroke="url(#wbNeon)" strokeWidth="2.5" />
              <rect x="66" y="56" width="78" height="42" rx="16" fill="url(#wbVisor)" stroke="rgba(44,242,214,0.35)" strokeWidth="1.5" />
              <g className="wb-eye">
                <rect x="80" y="68" width="12" height="15" rx="6" fill="#2CF2D6" />
                <circle cx="84" cy="72" r="2.2" fill="#FFFFFF" />
                <rect x="118" y="68" width="12" height="15" rx="6" fill="#2CF2D6" />
                <circle cx="122" cy="72" r="2.2" fill="#FFFFFF" />
              </g>
              <path d="M96 87C99 91 111 91 114 87" stroke="#A78BFA" strokeWidth="2.8" strokeLinecap="round" />
              <rect x="93" y="112" width="24" height="8" rx="4" fill="#2CF2D6" opacity="0.7" />
              <rect x="68" y="119" width="74" height="48" rx="20" fill="url(#wbBody)" stroke="url(#wbNeon)" strokeWidth="2.2" />
              <rect x="89" y="131" width="32" height="24" rx="8" fill="#070721" stroke="#2CF2D6" strokeWidth="1.4" />
              <path d="M98 145C98 139.5 102 136 107.5 136H113C114 136 114.8 136.8 114.8 137.8C114.8 138.8 114 139.5 113 139.5H107.4C104 139.5 102 141.4 102 145H98Z" fill="#2CF2D6" />
              <path d="M98 151.5V147.8C98 143.7 101 141 105.2 141H110.2C111.2 141 112 141.8 112 142.8C112 143.8 111.2 144.5 110.2 144.5H105.2C103 144.5 102 145.6 102 147.8V151.5C102 152.5 101.2 153.2 100 153.2C98.8 153.2 98 152.5 98 151.5Z" fill="#7D56F4" />
              <path d="M66 128C54 132 50 144 55 153" stroke="url(#wbNeon)" strokeWidth="7" strokeLinecap="round" />
              <circle cx="55" cy="154" r="5.5" fill="#7D56F4" />
              <g className="wb-wave">
                <path d="M144 126C158 118 166 104 162 90" stroke="url(#wbNeon)" strokeWidth="7" strokeLinecap="round" />
                <circle cx="162" cy="88" r="6" fill="#2CF2D6" />
              </g>
            </g>
          </svg>
        </div>
        <span className="wl-pill"><span className="live-dot" aria-hidden="true" />FluxBot · Asistente conversacional</span>
        <h2 className="wl-title">¡Hola! Bienvenido a <span className="brand-grad">FluxChat</span></h2>
        <p className="wl-text">Selecciona una conversación en el panel de la izquierda para ver los mensajes, responder como asesor o dejar que Flux atienda en piloto automático.</p>
        <div className="wl-chips">
          <span className="wl-chip"><i style={{ background: "#2CF2D6" }} />Respuesta automática 24/7</span>
          <span className="wl-chip"><i style={{ background: "#a78bfa" }} />Transferencia a un asesor en 1 clic</span>
        </div>
      </div>
      <p className="wl-foot"><Icon name="lock" size={14} /><span>Orquestado por <b>Flux</b>, el agente de Fluxa</span></p>
    </div>
  );
}

/** Cerebro Flux en la ficha: qué recuerda, la ficha de traspaso y por qué respondió así. */
function BrainPanel({ brain }) {
  if (!brain) return null;
  const { memory: m = {}, handoff: h, decisions = [] } = brain;
  const slots = Object.entries(m.slots ?? {});
  const row = (k, v) => <div key={k} style={{ display: "flex", gap: 8, fontSize: 13, padding: "3px 0" }}><span className="muted" style={{ minWidth: 92 }}>{k}</span><span>{String(v)}</span></div>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {h && (
        <div className="card" style={{ padding: 12, borderLeft: "3px solid var(--accent, #3b82f6)" }}>
          <h2 style={{ fontSize: 14, margin: "0 0 6px" }}>{h.gestion ? "Venta cerrada por Flux" : "Ficha de traspaso"}</h2>
          {h.gestion ? row("Gestión", h.gestion) : row("Motivo", h.motivo)}
          {h.area && row("Área", h.area)}
          {(h.cierre ?? []).map((d) => row(d.q, d.a))}
          {h.pregunta_pendiente && row("Pendiente", h.pregunta_pendiente)}
          {h.necesidad && row("Necesidad", h.necesidad)}
          {row("Interés", `${h.interes ?? "?"}/100`)}
          {h.resumen && <pre className="small" style={{ whiteSpace: "pre-wrap", margin: "6px 0 0", fontFamily: "inherit" }}>{h.resumen}</pre>}
        </div>
      )}
      <div>
        <h2 style={{ fontSize: 14, marginBottom: 6 }}>Lo que Flux recuerda</h2>
        {!slots.length && !m.need && !(m.objections ?? []).length ? <p className="small muted" style={{ margin: 0 }}>Aún nada: lo irá anotando mientras conversa.</p> : <>
          {slots.map(([k, v]) => row(k, v))}
          {m.need && row("necesidad", m.need)}
          {(m.objections ?? []).length > 0 && row("objeciones", m.objections.join(" · "))}
        </>}
      </div>
      {decisions.length > 0 && (
        <details>
          <summary style={{ fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Por qué respondió así</summary>
          {decisions.slice(0, 8).map((d, i) => (
            <div key={i} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)", fontSize: 12 }}>
              <div><b>{d.data.accion}</b> <span className="muted">· {d.engine === "ia" ? "IA" : d.engine === "faq" ? "respuesta aprobada" : "razonamiento propio"}</span></div>
              <div className="muted">{(d.data.reasons ?? []).join(" · ")}</div>
              {(d.data.fuentes ?? []).length > 0 && <div className="muted">Fuentes: {d.data.fuentes.map((x) => `${x.fuente} (${x.puntaje})`).join(", ")}</div>}
              {d.data.interes && <div className="muted">Interés {d.data.interes.valor}: {d.data.interes.razones.join(", ") || "sin cambios"}</div>}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

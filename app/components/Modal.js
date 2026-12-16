"use client";
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

/** Ventana de Flux: centrada en computador, hoja que sube desde abajo en celular. Se cierra con Esc o tocando afuera. */
export default function Modal({ title, icon, onClose, children, actions, wide = false, label }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close.current?.(); } };
    document.addEventListener("keydown", esc);
    (box.current?.querySelector("[data-autofocus]") || box.current?.querySelector(".modal-body button, .modal-body input, .modal-body select, .modal-actions button"))?.focus();
    return () => { document.removeEventListener("keydown", esc); prev?.focus?.(); };
  }, []);
  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={box} className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={label || title}>
        <div className="modal-grip" aria-hidden="true" />
        {title && (
          <div className="modal-head">
            {icon && <span className="modal-ico"><Icon name={icon} size={20} /></span>}
            <h2>{title}</h2>
            <button type="button" className="icon-btn modal-x" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

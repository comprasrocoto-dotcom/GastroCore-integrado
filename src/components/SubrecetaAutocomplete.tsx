"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OpcionSubrecetaFabricar } from "@/lib/data/fabricaciones";

function norm(s: string): string {
  return (s || "")
    .toString()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * SubrecetaAutocomplete — buscador de subrecetas para el módulo de
 * Fabricaciones (07/12). Mismo comportamiento que `InsumoAutocomplete`
 * (filtra en memoria, insensible a mayúsculas/tildes, navegación por
 * teclado), pero sobre la lista de subrecetas en vez de insumos+subrecetas
 * combinadas — acá no hace falta elegir "tipo de ítem", siempre es una
 * subreceta. El listado se pinta con un portal a document.body desde el
 * arranque (lección aprendida en `InsumoAutocomplete`: si queda anidado en
 * un contenedor con scroll propio, el scroll se lo recorta).
 */
export default function SubrecetaAutocomplete({
  value,
  items,
  onSelect,
  placeholder = "Buscar subreceta…",
}: {
  value: string;
  items: OpcionSubrecetaFabricar[];
  onSelect: (item: OpcionSubrecetaFabricar) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const index = useMemo(
    () => items.map((i) => ({ item: i, hay: norm(i.etiqueta) })),
    [items]
  );

  const seleccionada = useMemo(() => items.find((i) => i.id === value) || null, [items, value]);

  const resultados = useMemo(() => {
    const nq = norm(q);
    if (!nq) return index.slice(0, 50).map((x) => x.item);
    const terms = nq.split(" ").filter(Boolean);
    const out: OpcionSubrecetaFabricar[] = [];
    for (const x of index) {
      let ok = true;
      for (const t of terms) {
        if (x.hay.indexOf(t) === -1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        out.push(x.item);
        if (out.length >= 50) break;
      }
    }
    return out;
  }, [q, index]);

  useEffect(() => {
    setActive(0);
  }, [q, open]);

  function actualizarCoords() {
    const r = boxRef.current?.getBoundingClientRect();
    if (r) {
      setCoords({ top: r.bottom + window.scrollY + 4, left: r.left + window.scrollX, width: r.width });
    }
  }

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      const dentroCaja = boxRef.current && boxRef.current.contains(t);
      const dentroLista = dropdownRef.current && dropdownRef.current.contains(t);
      if (!dentroCaja && !dentroLista) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onScrollOrResize() {
      actualizarCoords();
    }
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [active, open, resultados.length]);

  function abrir() {
    actualizarCoords();
    setOpen(true);
    setQ("");
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function elegir(item: OpcionSubrecetaFabricar) {
    onSelect(item);
    setOpen(false);
    setQ("");
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, resultados.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (resultados[active]) elegir(resultados[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={boxRef} className="relative w-full min-w-[200px]">
      {open ? (
        <input
          ref={inputRef}
          type="text"
          value={q}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          className="w-full rounded-md border border-[#93C5FD] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[#DBEAFE]"
        />
      ) : (
        <button
          type="button"
          onClick={abrir}
          className={
            "flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-left text-sm hover:border-[#93C5FD] focus:border-[#93C5FD] focus:outline-none " +
            (seleccionada ? "text-ink" : "text-slate-400")
          }
        >
          <span className="truncate">{seleccionada ? seleccionada.etiqueta : "Selecciona una subreceta…"}</span>
          <span className="shrink-0 text-slate-400">▾</span>
        </button>
      )}

      {open && coords
        ? createPortal(
            <div
              ref={dropdownRef}
              style={{ position: "absolute", top: coords.top, left: coords.left, width: coords.width }}
              className="z-[999] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl ring-1 ring-black/5"
            >
              <div className="border-b border-slate-100 bg-[#F8FAFC] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {resultados.length} resultado{resultados.length === 1 ? "" : "s"} · ↑↓ para navegar · Enter para elegir
              </div>
              <div ref={listRef} className="max-h-[28rem] overflow-y-auto py-1">
                {resultados.length === 0 ? (
                  <div className="px-4 py-5 text-center text-sm text-slate-400">
                    Sin resultados para &quot;{q}&quot;
                  </div>
                ) : (
                  resultados.map((item, idx) => (
                    <div
                      key={item.id}
                      data-active={idx === active}
                      onMouseEnter={() => setActive(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        elegir(item);
                      }}
                      className={
                        "flex cursor-pointer items-center justify-between gap-3 border-l-2 px-3 py-2 transition-colors " +
                        (idx === active ? "border-[#1E3A5F] bg-[#EFF6FF]" : "border-transparent hover:bg-slate-50")
                      }
                    >
                      <div className="min-w-0 whitespace-normal break-words text-sm font-semibold text-ink">
                        {item.etiqueta}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[10px] uppercase text-slate-400">{item.unidad_codigo ?? "—"}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowIcon, CloseIcon } from "../ui/Icons";
import type { MenuItem } from "./SiteMenu";

type SearchProject = MenuItem & {
  category: string;
  year: string;
  stack: readonly string[];
  image?: string;
  icon: boolean;
};

type SearchProps = {
  projects: readonly SearchProject[];
  sections: readonly MenuItem[];
};

function Magnifier() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="m16 16 5 5" />
    </svg>
  );
}

// Treat "Next.js" and "nextjs" alike, while keeping C++ and C# distinct.
const normalize = (value: string) => value.toLowerCase().replace(/[.\s–—-]/g, "");

export default function PortfolioSearch({ projects, sections }: SearchProps) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [shortcut, setShortcut] = useState("Ctrl K");

  function show() {
    if (
      !dialog.current ||
      dialog.current.open ||
      document.documentElement.hasAttribute("data-modal-open")
    )
      return;
    setOpen(true);
    dialog.current.showModal();
    input.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘ K");
    function keydown(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k" ||
        event.altKey ||
        event.shiftKey ||
        event.defaultPrevented ||
        document.documentElement.hasAttribute("data-modal-open")
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      if (dialog.current?.open) dialog.current.close();
      else show();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  // Mobile browsers can leave the layout viewport behind the software
  // keyboard. Keep the bottom sheet inside the part that is still visible.
  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = dialog.current;
    if (!open || !viewport || !panel) return;
    function fit() {
      if (!viewport || !panel) return;
      panel.style.setProperty("--visible-height", `${viewport.height}px`);
      panel.style.setProperty(
        "--keyboard",
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
      );
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [open]);

  const words = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  const matches = (...fields: string[]) =>
    words.every((word) => fields.some((field) => normalize(field).includes(word)));
  const results: (MenuItem | SearchProject)[] = [
    ...projects.filter((p) => matches(p.label, p.category, p.year, ...p.stack)),
    ...sections.filter((s) => matches(s.label)),
  ];
  // A title match outranks a stack match (e.g. CRM vs Bigin CRM).
  if (words.length) {
    results.sort((a, b) => Number(matches(b.label)) - Number(matches(a.label)));
  }
  const selected = results[active];

  function choose(item: MenuItem) {
    dialog.current?.close();
    const section = item.href.startsWith("/#");
    router.push(item.href, { scroll: section });
    if (section) {
      const heading = document.querySelector<HTMLElement>(item.href.slice(1) + " h2");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  }

  return (
    <>
      <button
        type="button"
        className="search-trigger"
        onClick={show}
        aria-label="Search portfolio"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+k Control+k"
        title={`Search portfolio (${shortcut})`}
      >
        <Magnifier />
        <kbd>{shortcut}</kbd>
      </button>
      <dialog
        ref={dialog}
        className="portfolio-search"
        aria-label="Search portfolio"
        onClose={() => {
          setOpen(false);
          setQuery("");
          setActive(0);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="search-panel">
          <div className="search-field">
            <Magnifier />
            <input
              ref={input}
              role="combobox"
              autoComplete="off"
              spellCheck={false}
              aria-label="Search projects, technologies or sections"
              aria-expanded={open}
              aria-controls="portfolio-results"
              aria-autocomplete="list"
              aria-activedescendant={selected ? `result-${active}` : undefined}
              placeholder="Search projects, tech or sections"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
                if (list.current) list.current.scrollTop = 0;
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !selected) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  choose(selected);
                }
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                const next = (active + step + results.length) % results.length;
                setActive(next);
                document.getElementById(`result-${next}`)?.scrollIntoView({ block: "nearest" });
              }}
            />
            <button type="button" aria-label="Close search" onClick={() => dialog.current?.close()}>
              <CloseIcon />
            </button>
          </div>
          <div
            className="search-list"
            id="portfolio-results"
            role="listbox"
            aria-label="Results"
            ref={list}
          >
            {open &&
              results.map((item, index) => {
                const project = "stack" in item ? item : null;
                const technologies = project?.stack.filter((tech) =>
                  words.some((word) => normalize(tech).includes(word)),
                );
                return (
                  <div
                    role="option"
                    aria-selected={index === active}
                    id={`result-${index}`}
                    key={item.href}
                    className="search-result"
                    onPointerMove={(event) => {
                      if (event.pointerType === "mouse") setActive(index);
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(item)}
                  >
                    <span className="search-art">
                      {project?.image ? (
                        <Image
                          src={project.image}
                          width={112}
                          height={72}
                          alt=""
                          className={project.icon ? "search-icon" : undefined}
                        />
                      ) : (
                        <ArrowIcon direction="down" />
                      )}
                    </span>
                    <span className="search-name">
                      <strong>{item.label}</strong>
                      <span>
                        {technologies?.length
                          ? technologies.join(", ")
                          : (project?.category ?? "Section")}
                      </span>
                    </span>
                    <span className="search-year tnum">{project?.year}</span>
                    <ArrowIcon direction="right" />
                  </div>
                );
              })}
          </div>
          <div role="status" className={selected ? "sr-only" : "search-empty"}>
            {selected
              ? `${results.length} results`
              : "No matches. Try a project name, a technology or Contact."}
          </div>
          <div className="search-help" aria-hidden="true">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> Navigate
            </span>
            <span>
              <kbd>↵</kbd> Open
            </span>
            <span>
              <kbd>Esc</kbd> Close
            </span>
          </div>
        </div>
      </dialog>
    </>
  );
}

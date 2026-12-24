"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import WorkReel from "./WorkReel";
import { ScrollTrigger } from "./scroll";

type Entry = {
  title: string;
  mobile: boolean;
  developing: boolean;
  thumbnail: ReactNode;
  tile: ReactNode;
  slide: ReactNode;
};

const filters = [
  { label: "All", matches: () => true },
  { label: "Web", matches: (entry: Entry) => !entry.mobile },
  { label: "Mobile", matches: (entry: Entry) => entry.mobile },
  { label: "In development", matches: (entry: Entry) => entry.developing },
];

/** Keep the controls mounted while each selection gets a fresh scroll controller.
 * Only one copy of a project's shared transition frame may exist at a time. */
export default function WorkGallery({ entries }: { entries: readonly Entry[] }) {
  const [filter, setFilter] = useState(filters[0]);
  const [grid, setGrid] = useState(false);
  const display = useRef<HTMLDivElement>(null);
  const visible = entries.filter(filter.matches);
  const countLabel = `${visible.length} ${visible.length === 1 ? "project" : "projects"}`;

  useEffect(() => {
    const element = display.current;
    if (!element) return;
    let height = element.offsetHeight;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (height === element.offsetHeight) return;
      height = element.offsetHeight;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <div className="work-tools shell">
        <div className="work-filters" role="group" aria-label="Filter projects">
          {filters.map((option) => {
            const count = entries.filter(option.matches).length;
            return count ? (
              <button
                key={option.label}
                type="button"
                aria-pressed={filter === option}
                onClick={() => setFilter(option)}
              >
                {option.label}
                <span className="tnum">{count}</span>
              </button>
            ) : null;
          })}
        </div>
        <span className="work-total tnum" aria-hidden="true">
          {countLabel}
        </span>
        <div className="work-layout" role="group" aria-label="Project layout">
          <button type="button" aria-pressed={!grid} onClick={() => setGrid(false)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4" />
            </svg>
            <span className="stack-label">Stack</span>
            <span className="list-label">List</span>
          </button>
          <button type="button" aria-pressed={grid} onClick={() => setGrid(true)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              {[2, 11].flatMap((x) =>
                [2, 11].map((y) => (
                  <rect key={x + "-" + y} x={x} y={y} width="7" height="7" rx="1.5" />
                )),
              )}
            </svg>
            Grid
          </button>
        </div>
        <span className="sr-only" role="status">
          {countLabel}, {filter.label}
        </span>
      </div>
      <div className="work-display" ref={display}>
        {grid ? (
          <div className="work-grid shell" key={filter.label}>
            {visible.map((entry) => entry.tile)}
          </div>
        ) : (
          <WorkReel
            key={filter.label}
            titles={visible.map((entry) => entry.title)}
            thumbnails={visible.map((entry) => entry.thumbnail)}
          >
            {visible.map((entry) => entry.slide)}
          </WorkReel>
        )}
      </div>
    </>
  );
}

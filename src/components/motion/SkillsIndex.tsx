"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { StackData } from "../../lib/stack-data";
import { tracedSlug } from "../../lib/trace-link";
import type { SkillGroup } from "../../types/portfolio";
import { CLOSED } from "../three/keyboard-layout";
import KeyboardStage from "../three/KeyboardStage";
import SmartLink from "../ui/SmartLink";
import Reveal from "./Reveal";
import { gsap, markersEnabled, ScrollTrigger, useGSAP } from "./scroll";

export type SkillEvidence = {
  readonly label: string;
  readonly href: string;
};

type SkillsIndexProps = {
  readonly groups: readonly SkillGroup[];
  readonly evidence: Readonly<Record<string, readonly SkillEvidence[]>>;
  readonly stack: StackData;
  /** The section heading, server-rendered. */
  readonly children: ReactNode;
};

/** Where scrolling raises the rows of keys. Same range as "Scroll-linked" in src/app/styles. */
const LINKED_QUERY = "(min-height: 600px) and (prefers-reduced-motion: no-preference)";
/** The first row rises once the list has come this far up the viewport. */
const OPEN_LINE = 0.6;

/** Pause between arriving from a project page and tracing it. */
const ARRIVE_MS = 350;

/** Where evidence opens under the row instead of in the readout. */
const STACKED_QUERY = "(max-width: 1023px)";

function Evidence({ items }: { readonly items: readonly SkillEvidence[] }) {
  return (
    <ul className="skill-evidence">
      {items.map((item) => (
        <li key={item.label}>
          <SmartLink
            href={item.href}
            className="text-link"
            arrow={item.href.startsWith("/#") ? "down" : true}
            scroll={item.href.startsWith("/#") ? undefined : false}
          >
            {item.label}
          </SmartLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * Skills that answer "where did you use it?", beside the 3D keyboard. Scrolling
 * moves through the groups: the active row is marked and its keys rise. A
 * skill and its key are one control: pointing at either previews the
 * projects under the keyboard, and a click on either keeps them there until the
 * next group. On smaller screens a tap opens them under that row; each row keeps its own choice, so
 * nothing above the tap moves. Every button names its projects, so the answer
 * never depends on seeing the readout or the keyboard, and without JavaScript
 * the full list still reads.
 *
 * Below the list, choosing a project traces it: its keys light up and
 * rise, its skills are marked in the list, and the text names all of them.
 * A trace outranks every other state until a skill is picked, Escape or empty
 * space clears it, or scrolling reaches another group.
 */
export default function SkillsIndex({ groups, evidence, stack, children }: SkillsIndexProps) {
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDListElement>(null);
  // The readout opens on the most-used skill: it explains itself by example.
  const { first, best } = useMemo(() => {
    const mostUsed = (items: readonly string[]) =>
      items
        .filter((item) => evidence[item])
        .reduce<string | null>(
          (top, item) => (top && evidence[top].length >= evidence[item].length ? top : item),
          null,
        );
    return {
      first: mostUsed(groups.flatMap((group) => group.items)),
      best: groups.map((group) => mostUsed(group.items)),
    };
  }, [groups, evidence]);
  const firstGroup = groups.find((group) => first && group.items.includes(first));
  const [active, setActive] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ item: string; from: "list" | "stack" } | null>(null);
  const [traced, setTraced] = useState<string | null>(null);
  const [open, setOpen] = useState<Readonly<Record<string, string | null>>>(
    firstGroup ? { [firstGroup.id]: first } : {},
  );
  // No live scene to follow the scroll: the rows return to their own height.
  const [still, setStill] = useState(false);
  const onStill = useCallback(() => setStill(true), []);
  const project = stack.projects.find((item) => item.slug === traced);
  const shown = project
    ? null
    : (preview?.item ?? selected ?? (active === null ? first : best[active]));
  const tracedNames = project?.blocks.map((block) => stack.blocks[block].name) ?? [];
  const state = useMemo(() => {
    const indexOf = (item: string) => stack.blocks.findIndex((block) => block.name === item);
    const hovered = preview ? indexOf(preview.item) : null;
    const picked = selected ? indexOf(selected) : null;
    // Pointing at the list raises that group for as long as it lasts. Pointing
    // at the keyboard only lifts the key, so nothing moves under the pointer.
    const opener = preview?.from === "list" ? hovered : picked;
    const openGroup = opener === null ? active : stack.blocks[opener].group;
    if (openGroup === null && hovered === null && picked === null && !traced) return CLOSED;
    return { openGroup, hovered, selected: picked, traced };
  }, [active, preview, selected, stack, traced]);

  useGSAP(
    () => {
      const element = list.current;
      if (!element || still) return;
      const media = gsap.matchMedia();
      media.add(LINKED_QUERY, () => {
        const rows = Array.from(element.querySelectorAll<HTMLElement>(".skill-row"));
        const dock = root.current?.querySelector<HTMLElement>(".skills-dock");
        if (!dock) return;
        // Measured live: a row grows when its evidence opens.
        const update = () => {
          const box = element.getBoundingClientRect();
          const dockBox = dock.getBoundingClientRect();
          // Beside the list, the stage docks level with it; above, below it.
          const beside = dockBox.right <= box.left;
          const line = parseFloat(getComputedStyle(dock).top) + (beside ? 0 : dockBox.height);
          if (box.top > Math.max(line, window.innerHeight * OPEN_LINE)) {
            setActive(null);
            return;
          }
          // The reading point travels from the first row to the last while
          // the stage is docked, so every group gets an equal share.
          const travel = box.height - (window.innerHeight - line);
          const progress = travel > 0 ? Math.min(1, Math.max(0, (line - box.top) / travel)) : 0;
          const point = box.top + progress * box.height;
          const index = rows.findIndex((row) => row.getBoundingClientRect().bottom > point);
          setActive(index < 0 ? rows.length - 1 : index);
        };
        ScrollTrigger.create({
          trigger: element,
          start: "top bottom",
          end: "bottom top",
          onUpdate: update,
          onRefresh: update,
          markers: markersEnabled(),
        });
        return () => setActive(null);
      });
      return () => media.revert();
    },
    { dependencies: [still], revertOnUpdate: true },
  );

  /** Pick a skill, from its button or its key; picking it again lets go. */
  const pick = (item: string, group: string) => {
    const stacked = window.matchMedia(STACKED_QUERY).matches;
    const next = (stacked ? open[group] : selected) === item ? null : item;
    setSelected(next);
    setTraced(null);
    setOpen((current) => ({ ...current, [group]: next }));
  };

  const clear = () => {
    setSelected(null);
    setPreview(null);
    setTraced(null);
  };

  /** Trace a project; choosing it again lets go. */
  const trace = (slug: string) => {
    clear();
    setTraced(traced === slug ? null : slug);
  };

  const held = selected !== null || traced !== null;
  useEffect(() => {
    if (!held) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape belongs to an open project or menu first.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("[aria-modal='true'], dialog[open]")) return;
      setSelected(null);
      setPreview(null);
      setTraced(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [held]);

  // Arriving from "See it on the 3D keyboard" on a project (traceHref).
  const pathname = usePathname();
  useLayoutEffect(() => {
    if (pathname !== "/") return;
    let timer = 0;
    const arrive = () => {
      const slug = tracedSlug(window.location.hash);
      const button = root.current?.querySelector<HTMLElement>(`[data-trace="${CSS.escape(slug ?? "")}"]`);
      const block = button?.closest(".skill-trace");
      const dock = root.current?.querySelector(".skills-dock");
      if (!slug || !button || !block || !dock) return;
      const box = block.getBoundingClientRect();
      const beside = !window.matchMedia(STACKED_QUERY).matches;
      const docked = getComputedStyle(dock).position === "sticky";
      const by = beside
        ? box.bottom - window.innerHeight
        : box.top - (docked ? dock.getBoundingClientRect().height : window.innerHeight * 0.2);
      window.scrollBy({ top: by, behavior: "instant" });
      ScrollTrigger.update();
      // After the scroll has settled on a group, which would clear the trace,
      // and after a closing project modal has given focus back.
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Used up, so Back from a project opened later does not jump here again.
        window.history.replaceState(window.history.state, "", "/");
        setSelected(null);
        setPreview(null);
        setTraced(slug);
        button.focus({ preventScroll: true });
      }, ARRIVE_MS);
    };
    arrive();
    window.addEventListener("hashchange", arrive);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", arrive);
    };
  }, [pathname]);

  // A pick or a trace belongs to the group it was made in.
  const [pickedAt, setPickedAt] = useState(active);
  if (pickedAt !== active) {
    setPickedAt(active);
    clear();
  }

  return (
    <div ref={root} className="skills-layout" data-still={still || undefined}>
      {children}
      <div className="skills-dock">
        <KeyboardStage
          data={stack}
          state={state}
          onStill={onStill}
          onHover={(block) =>
            setPreview(block === null ? null : { item: stack.blocks[block].name, from: "stack" })
          }
          onPick={(block) => {
            if (block === null) {
              clear();
              return;
            }
            const { name, group } = stack.blocks[block];
            pick(name, groups[group].id);
          }}
        />
        <div className="skills-readout">
          {shown ? (
            <div key={shown} className="skills-readout-body">
              <p className="skills-readout-name">{shown}</p>
              <p className="skills-readout-label">Used in</p>
              <Evidence items={evidence[shown]} />
            </div>
          ) : null}
        </div>
      </div>
      <Reveal className="skills-body" delay={120}>
        <dl
          ref={list}
          className="skills-list"
          data-linked={active !== null || undefined}
          onPointerLeave={() => setPreview(null)}
        >
          {groups.map((group, index) => {
            const inline = open[group.id];
            return (
              <div key={group.id} className="skill-row" data-active={active === index || undefined}>
                <dt>
                  <span className="row-index" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {group.label}
                </dt>
                <dd>
                  <ul className="skill-items">
                    {group.items.map((item) => {
                      const used = evidence[item];
                      if (!used) return <li key={item}>{item}</li>;
                      return (
                        <li key={item}>
                          <button
                            type="button"
                            className="skill-button"
                            aria-label={`${item}, used in ${used.map((entry) => entry.label).join(", ")}`}
                            data-shown={shown === item || tracedNames.includes(item) || undefined}
                            data-open={inline === item || undefined}
                            aria-pressed={selected === item}
                            onPointerMove={(event) => {
                              // Scrolling slides skills under a resting mouse
                              // and reports it as a move of zero.
                              if (event.pointerType !== "mouse") return;
                              if (event.movementX === 0 && event.movementY === 0) return;
                              if (preview?.item !== item) setPreview({ item, from: "list" });
                            }}
                            onFocus={(event) => {
                              if (event.target.matches(":focus-visible")) setPreview({ item, from: "list" });
                            }}
                            onBlur={() => setPreview(null)}
                            onClick={() => pick(item, group.id)}
                          >
                            {item}
                            <sup>{used.length}</sup>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {inline ? (
                    <div key={inline} className="skill-inline">
                      <p className="skills-readout-label">{inline} used in</p>
                      <Evidence items={evidence[inline]} />
                    </div>
                  ) : null}
                </dd>
              </div>
            );
          })}
        </dl>
        <div className="skill-trace">
          <h3 id="skill-trace-title" tabIndex={-1}>Trace a project</h3>
          <p className="skill-trace-hint">Choose a project to highlight the technologies behind it.</p>
          <ul className="skill-trace-projects" aria-labelledby="skill-trace-title">
            {stack.projects.map(({ slug, title }) => (
              <li key={slug}>
                <button
                  type="button"
                  className="trace-button"
                  data-trace={slug}
                  aria-pressed={traced === slug}
                  onClick={() => trace(slug)}
                >
                  {title}
                </button>
              </li>
            ))}
          </ul>
          {/* In the page from the start, so the result is announced. */}
          <div role="status">
            {project ? (
              <div key={project.slug} className="skill-trace-result">
                <p className="skills-readout-label">
                  {`${project.title}: ${tracedNames.length} of ${tracedNames.length + project.rest.length} technologies shown`}
                </p>
                <p className="skill-trace-names">{tracedNames.join(", ")}</p>
                {project.rest.length > 0 ? (
                  <p className="skill-trace-rest">{`Also built with ${project.rest.join(", ")}`}</p>
                ) : null}
              </div>
            ) : null}
          </div>
          {project ? (
            <SmartLink
              key={project.slug}
              href={`/work/${project.slug}`}
              className="text-link"
              ariaLabel={`Open the ${project.title} case study`}
              arrow
              scroll={false}
            >
              View case study
            </SmartLink>
          ) : null}
        </div>
      </Reveal>
    </div>
  );
}

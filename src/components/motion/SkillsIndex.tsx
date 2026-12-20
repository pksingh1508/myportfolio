"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import type { StackData } from "../../lib/stack-data";
import type { SkillGroup } from "../../types/portfolio";
import { CLOSED } from "../three/stack-layout";
import StackStage from "../three/StackStage";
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

/** Where scrolling opens the layers. Same range as "Scroll-linked" in globals.css. */
const LINKED_QUERY = "(min-height: 600px) and (prefers-reduced-motion: no-preference)";
/** The first layer opens once the list has come this far up the viewport. */
const OPEN_LINE = 0.6;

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
 * Skills that answer "where did you use it?", beside the 3D stack. Scrolling
 * moves through the groups: the active row is marked and its layer opens. On
 * desktop, pointing at or focusing a skill previews its projects under the
 * stack, and a click keeps them there until the next group. On smaller
 * screens a tap opens them under that row; each row keeps its own choice, so
 * nothing above the tap moves. Every button names its projects, so the answer
 * never depends on seeing the readout or the stack, and without JavaScript
 * the full list still reads.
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
  const [preview, setPreview] = useState<string | null>(null);
  const [open, setOpen] = useState<Readonly<Record<string, string | null>>>(
    firstGroup ? { [firstGroup.id]: first } : {},
  );
  // No live scene to follow the scroll: the rows return to their own height.
  const [still, setStill] = useState(false);
  const onStill = useCallback(() => setStill(true), []);
  const shown = preview ?? selected ?? (active === null ? first : best[active]);
  const state = useMemo(
    () => (active === null ? CLOSED : { ...CLOSED, openGroup: active }),
    [active],
  );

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
          // the stage is docked, so every layer gets an equal share.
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

  // A pick belongs to the group it was made in.
  const [pickedAt, setPickedAt] = useState(active);
  if (pickedAt !== active) {
    setPickedAt(active);
    setSelected(null);
  }

  return (
    <div ref={root} className="skills-layout" data-still={still || undefined}>
      {children}
      <div className="skills-dock">
        <StackStage data={stack} state={state} onStill={onStill} />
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
                            data-shown={shown === item || undefined}
                            data-open={inline === item || undefined}
                            onPointerEnter={(event) => {
                              if (event.pointerType === "mouse") setPreview(item);
                            }}
                            onFocus={(event) => {
                              if (event.target.matches(":focus-visible")) setPreview(item);
                            }}
                            onBlur={() => setPreview(null)}
                            onClick={() => {
                              setSelected(item);
                              setOpen((current) => ({
                                ...current,
                                [group.id]: current[group.id] === item ? null : item,
                              }));
                            }}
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
      </Reveal>
    </div>
  );
}

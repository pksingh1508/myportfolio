"use client";

import { useState, type ReactNode } from "react";
import type { SkillGroup } from "../../types/portfolio";
import SmartLink from "../ui/SmartLink";
import Reveal from "./Reveal";

export type SkillEvidence = {
  readonly label: string;
  readonly href: string;
};

type SkillsIndexProps = {
  readonly groups: readonly SkillGroup[];
  readonly evidence: Readonly<Record<string, readonly SkillEvidence[]>>;
  /** The section heading, server-rendered, which the desktop readout sits under. */
  readonly children: ReactNode;
};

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
 * Skills that answer "where did you use it?". On desktop, pointing at or
 * focusing a skill previews its projects beside the list, under the sticky
 * heading, and a click keeps them there. On smaller screens a tap opens them
 * under that row; each row keeps its own choice, so nothing above the tap
 * moves. Every button names its projects, so the answer never depends on
 * seeing the readout, and without JavaScript the full list still reads.
 */
export default function SkillsIndex({ groups, evidence, children }: SkillsIndexProps) {
  // Open on the most-used skill: the readout explains itself by example.
  const first = Object.keys(evidence).reduce((best, skill) =>
    evidence[skill].length > evidence[best].length ? skill : best,
  );
  const firstGroup = groups.find((group) => group.items.includes(first));
  const [selected, setSelected] = useState(first);
  const [preview, setPreview] = useState<string | null>(null);
  const [open, setOpen] = useState<Readonly<Record<string, string | null>>>(
    firstGroup ? { [firstGroup.id]: first } : {},
  );
  const shown = preview ?? selected;

  return (
    <>
      <div className="skills-aside">
        {children}
        <Reveal className="skills-readout" delay={200}>
          <div key={shown} className="skills-readout-body">
            <p className="skills-readout-name">{shown}</p>
            <p className="skills-readout-label">Used in</p>
            <Evidence items={evidence[shown]} />
          </div>
        </Reveal>
      </div>
      <Reveal delay={120}>
        <dl className="skills-list" onPointerLeave={() => setPreview(null)}>
          {groups.map((group, index) => {
            const inline = open[group.id];
            return (
              <div key={group.id} className="skill-row row-fill">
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
    </>
  );
}

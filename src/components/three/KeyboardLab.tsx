"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { StackData } from "../../lib/stack-data";
import { useColorMode } from "../../lib/use-color-mode";
import { CLOSED, type KeyboardState } from "./keyboard-layout";
import type { KeyboardFinish } from "./keyboard-palette";
import type { KeyboardStats } from "./keyboard-view";

/*
 * DEV-ONLY controls for judging The Keyboard on /specimen (3d.md, phase 1).
 * Each button puts the scene in a state that scrolling, pointing, or picking
 * a project will produce on the homepage.
 */
const KeyboardScene = dynamic(() => import("./KeyboardScene"), {
  ssr: false,
  loading: () => <div className="keyboard-scene" />,
});

const FINISHES: readonly { value: KeyboardFinish | "theme"; label: string }[] = [
  { value: "theme", label: "Match the theme" },
  { value: "graphite", label: "Always graphite" },
  { value: "porcelain", label: "Always porcelain" },
];

export default function KeyboardLab({ data }: { readonly data: StackData }) {
  const [state, setState] = useState<KeyboardState>(CLOSED);
  const [finish, setFinish] = useState<KeyboardFinish | "theme">("theme");
  const [phone, setPhone] = useState(false);
  const [stats, setStats] = useState<KeyboardStats | null>(null);
  const [failed, setFailed] = useState(false);
  const dark = useColorMode() === "dark";
  const shown = finish === "theme" ? (dark ? "graphite" : "porcelain") : finish;
  const project = data.projects.find((item) => item.slug === state.traced);

  const choice = (label: string, pressed: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={pressed}
      className={pressed ? "btn btn-primary" : "btn btn-secondary"}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const closed = state.openGroup === null && state.selected === null && state.traced === null;
  const groupOf = (block: number | null) =>
    block === null ? state.openGroup : data.blocks[block].group;
  const picker = (key: "hovered" | "selected", label: string) => (
    <label>
      {label}{" "}
      <select
        value={state[key] ?? ""}
        onChange={(event) => {
          const block = event.target.value === "" ? null : Number(event.target.value);
          setState({ ...CLOSED, openGroup: groupOf(block), [key]: block });
        }}
      >
        <option value="">None</option>
        {data.blocks.map((block, index) =>
          block.used ? <option key={block.name} value={index}>{block.name}</option> : null,
        )}
      </select>
    </label>
  );

  return (
    <div className="keyboard-lab">
      <div className="keyboard-lab-frame" data-phone={phone || undefined}>
        {failed ? (
          <p role="status">WebGL is not available, so the keyboard cannot be shown.</p>
        ) : (
          <KeyboardScene
            data={data}
            state={state}
            finish={shown}
            onHover={(hovered) => setState((now) => ({ ...now, hovered }))}
            onPick={(selected) =>
              setState({ ...CLOSED, openGroup: groupOf(selected), selected })
            }
            onRest={setStats}
            onFail={() => setFailed(true)}
          />
        )}
      </div>
      <div className="btn-row" role="group" aria-label="Raise a group">
        {choice("At rest", closed, () => setState(CLOSED))}
        {data.groups.map((group, index) =>
          choice(group.label, state.openGroup === index && state.traced === null, () =>
            setState({ ...CLOSED, openGroup: index }),
          ),
        )}
      </div>
      <div className="btn-row" role="group" aria-label="Trace a project">
        {data.projects.map((item) =>
          choice(item.title, state.traced === item.slug, () =>
            setState({ ...CLOSED, traced: state.traced === item.slug ? null : item.slug }),
          ),
        )}
      </div>
      {project ? (
        <p>
          {project.blocks.length} of {project.blocks.length + project.rest.length} shown
          {project.rest.length > 0 ? `. Also: ${project.rest.join(", ")}` : ""}.
        </p>
      ) : null}
      <div className="btn-row">
        {picker("hovered", "Point at")}
        {picker("selected", "Pick")}
      </div>
      <div className="btn-row" role="group" aria-label="Finish">
        {FINISHES.map((item) =>
          choice(item.label, finish === item.value, () => setFinish(item.value)),
        )}
        {choice("Phone size", phone, () => setPhone(!phone))}
      </div>
      <p className="mono" data-keyboard-stats={stats ? JSON.stringify(stats) : undefined}>
        {stats
          ? `${stats.calls} draw calls, ${stats.triangles} triangles, ${stats.frames} frames drawn, ${stats.setupMs.toFixed(0)} ms setup, ${stats.frameMs.toFixed(1)} ms last frame`
          : "Loading"}
      </p>
    </div>
  );
}

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Portfolio project operating brief

This document is required context for every agent working in this repository. Read it completely before editing files. Then read `plan.md` for the product/design source of truth and `implementation.md` for the ordered build sequence.

## Mission

Build a simple, beautiful, animation-rich personal portfolio that presents the owner's strongest work with clarity and demonstrates advanced front-end craft through GSAP, Three.js, and progressive enhancement.

Its memorable visuals are the companion object that transforms down the whole page (owner request, 2026-12-22; see "Animation ownership") and **The Keyboard** (owner request, 2026-12-22; it replaces The Stack): a machined 3D keyboard in the Skills section, one row of keys per skill group and one key per skill, put together and played by scrolling. The rest of the page remains calm, typographic, and evidence-led. `3d.md` holds the earlier plan for The Stack; its interaction rules still apply.

This is not a clone of SpaceFS. The reference contributes principles—white-space discipline, typographic scale, a fixed restrained header, media transforming through pinned scroll, and a dramatic dark chapter. Do not reuse Space branding, Finder compositions, copy, photography, or exact layouts.

## Source-of-truth order

When instructions conflict, use this order:

1. The current user request.
2. This repository's required Next.js block at the top of this file and the current local Next.js 16 documentation.
3. `plan.md` for design, experience, architecture, accessibility, and performance intent.
4. `implementation.md` for sequencing and exit gates.
5. The relevant `.agents/skills/*/SKILL.md` and its required references.
6. Existing code conventions, once they have been intentionally established.

Do not silently change the product direction. If a request requires a meaningful divergence, update the source documents or clearly report the decision.

## Current repository state

- Framework: Next.js `16.3.4` App Router.
- UI runtime: React and React DOM `19.2.8`.
- Language: TypeScript in strict/no-emit mode.
- Styling: Tailwind CSS v4 plus global CSS.
- Package manager: pnpm `10.33.0`.
- Current application: the portfolio in `src/app` (homepage, `/work/[slug]` case studies, dev-only `/specimen`). On the homepage, `/work/[slug]` links open the case study in a project modal (owner request, 2026-10-29): the intercepted route `src/app/@modal/(.)work/[slug]` renders `ProjectSheet` inside `ProjectModal`, with its own URL, so Back closes it while a refresh, shared link, or no-JS click loads the full page. Interception applies to client navigations from any page, so the case-study page's previous/next links are plain anchors. The page and the modal share the case-study sections through `ProjectStory`. The homepage includes an About statement (`About`, from `profile.shortBio` and the current role), filling IA item 6. The "By the numbers" credibility strip was removed at the owner's request (2026-10-27); `impactMetrics` stays in the data model unused, and the strongest figures still appear on the selected-work cards and case studies.
- Motion and 3D packages: `gsap`, `@gsap/react`, `motion`, and `three` (the hero display, The Keyboard, and the companion; `/specimen` has the dev controls for The Keyboard).

Never assume APIs or conventions from older Next.js releases. Before modifying framework code, read the relevant guide under `node_modules/next/dist/docs/` as required by the generated block above.

## Non-negotiable product requirements

- The first viewport must communicate the owner's name, role, specialization, and availability quickly.
- Selected work is the center of the experience. Visual effects must reveal evidence rather than obscure it.
- Personal/project claims must come from approved content. Never invent clients, employment, metrics, testimonials, education, awards, or links.
- Core content and links must work without JavaScript, WebGL, hover, precise scrolling, or animation.
- Mobile, reduced motion, keyboard access, and renderer fallback are part of the feature, not end-stage polish.
- The page must remain responsive and readable at `360×800`, `390×844`, `768×1024`, `1280×720`, `1440×900`, and short laptop viewports.
- Every implementation step must build cleanly before the next step starts.

## Planned information architecture

Homepage order:

1. Fixed global navigation and skip link.
2. Identity hero with the 3D display of blocks.
3. Quiet credibility/current-focus strip.
4. Selected-work dark scrollytelling chapter.
5. Skills with The Keyboard / “How I build.”
6. About and working principles.
7. Experience timeline.
8. Experiments/playground when enough real material exists.
9. Contact finale and footer.

Project detail pages live at `/work/[slug]` and include context, constraints, contribution, approach, implementation, outcome, reflection, media, adjacent project navigation, and a contact action.

If a section lacks real content, hide it or mark it as incomplete in development. Do not manufacture content to preserve a layout.

## Visual system

### Palette

Strictly monochrome (owner request, 2026-09-24): a premium black-and-white theme with neutral grays. The earlier violet signal accents and blue-tinted grays are retired. Tokens live in `src/app/styles/tokens.css`; `src/app/globals.css` only imports one file per section from `src/app/styles/`, in cascade order.

- Paper: `#FFFFFF` (page canvas, per the 2026-09-06 request)
- Surface: `#FAFAFA` / `#F4F4F4` (raised light rows, tags, frames)
- Ink/night: `#0A0A0A`
- Muted: `#525252` (small secondary text on light)
- Graphite: `#737373` (large text, metadata, non-text UI)
- Hairline: `#EBEBEB`; strong hairline `#D9D9D9`
- Raised night surfaces: `#131313` / `#1A1A1A`; night hairline `#262626`
- Fog: `#A3A3A3` (secondary text on dark); mist `#D4D4D4` (body text on dark)

Dark mode (owner request, 2026-10-27): `<html data-mode="dark">` remaps the light tokens once (paper `#0A0A0A`, ink `#F5F5F5`, muted `#A8A8A8`, graphite `#8F8F8F`, hairline `#222222`/`#333333`). Dark chapters step up to `#121212` with a hairline edge so they still read as their own surfaces. Use the semantic tokens (`--color-raised`, `--color-on-ink`, `--color-on-light`, `--edge-light`, `--tint-ring`) instead of literal white or black on light sections, so both modes stay correct. The header stays in its smoke-glass state in dark mode, and buttons use the dark-chapter variants. An inline script in the root layout applies the stored choice, or the system preference, before first paint; without JavaScript the page stays light.

Emphasis comes from contrast, scale, and weight, never from hue. Project screenshots are the only color on the page. Focus rings, progress, and active states use ink on light surfaces and white on dark ones.

### Surfaces, depth, and glass

- Floating controls (header nav, brand mark, menu, secondary buttons) use glass: a translucent fill, a hairline edge, and `backdrop-filter` blur with saturation.
- Depth uses the layered `--shadow-*` tokens (a tight contact shadow plus softer ambient layers). Keep `backdrop-filter` to small floating surfaces.
- Dark chapters (`.night`, the contact finale, the footer, the case-study contact band) mark themselves with `data-header-theme="dark"` so the header glass turns smoke over them.

### Typography

- Primary family: Geist (variable) through `next/font/google`, for display and body.
- Technical family: Geist Mono, reserved for small numeric indices where fixed-width alignment is functional.
- Display headlines use weight 600 with tight tracking (about `-0.05em`). Secondary headline lines use graphite, never a hue.
- If a font is unavailable in the installed framework, select a deliberate open-source substitute and document it.
- Use fluid display sizes, tight headline leading, readable body leading, and maximum text line lengths around `60–72ch`.
- Use sentence case. Avoid repeated tracked uppercase eyebrows, decorative monospace, and single-word color/italic headline accents.

### Layout and shape

- Use a twelve-column desktop, six-column tablet, and four-column mobile mental grid.
- Main shell is approximately `min(100% - 2rem, 90rem)` with responsive gutters.
- Keep text left-aligned except for the final contact statement.
- Use large vertical rhythm and quiet hairline dividers.
- Pills are controls, not decorative containers. Project media frames may use `16–24px` radii. Do not apply one radius to everything.
- Avoid generic SaaS feature-card grids, decorative blobs, noisy gradients, excessive badges, and empty visual chrome.

## Architecture rules

### Next.js and React

- `src/app/page.tsx`, layouts, route pages, metadata, and primary content are Server Components by default.
- Add `"use client"` only at leaf interaction boundaries. Planned client islands include the mobile header interaction, hero intro, project scrollytelling controller, and Three.js scene.
- Pass small serializable props into client islands. Do not move the whole page to the client for animation convenience.
- Lazy-load Three.js and noncritical media. Reserve stable dimensions for every deferred visual.
- Use `next/image` for content images and `next/font` for font delivery.
- Generate project routes and metadata from typed static content for v1.

### Proposed code ownership

```text
src/app/             routes, layouts, global styles, metadata
src/components/ui/   small reusable accessible primitives
src/components/layout/ navigation/footer/shell structure
src/components/sections/ semantic homepage and case-study sections
src/components/motion/ client animation controllers and GSAP scopes
src/components/three/ renderer, scene graph, materials, poses, fallback
src/constant/        canonical typed portfolio data
src/lib/             shared motion/quality utilities with clear ownership
src/types/           portfolio content types
public/              optimized images, posters, models, textures, video, résumé
```

Avoid vague dumping grounds such as a giant `utils.ts`, `animations.ts`, or all-purpose client wrapper. A component owns its local animation unless multiple components genuinely share the behavior.

### Craft details (design review, 2026-12-20)

- Project screenshots come from ImageKit at 1920px (`SHOT_BASE` in `data.ts`); DHH's two are local files (`dhhImages`). Full-size originals made the Next image optimizer time out and left empty frames. Each also has an inline 20px preview (`src/constant/shot-previews.ts`) under the image, so a slow or failed load never shows an empty frame. Add a preview with every new screenshot.
- The header takes its `view-transition-name` only while a transition runs (`:active-view-transition`). A permanent name turns off the `backdrop-filter` of everything inside it.
- `SkillsIndex` links each skill to the projects and roles whose stack lists it. The evidence is derived from `data.ts`; never hand-write it.
- The project modal ends with "Next project": a `replace` navigation tagged `PROJECT_SWAP`, so Back still closes the modal. A closing shot flies home only when its card is on screen and is the current project.
- Wrapping inline lists draw their separator before each item in a clipped gutter. Ranges use an en dash, and compounds in display text do not break at the hyphen.

## Animation ownership and rules

Use one animation owner per property at a time.

Richer motion (owner request, 2026-10-03): details adapted from vibrant.design references (split-flap labels, odometer figures, scroll-inked statement, shared-element project morph, pointer-lit dot grids, a dot-matrix 404). Each stays monochrome, reveals evidence rather than hiding it, and degrades to static content without JavaScript or with reduced motion.

- CSS owns frequent interaction states: hover, focus, press, color changes, menu icon, and simple disclosures.
- CSS owns page-load entrances (hero and case-study `.intro` staggers, header entrance) so they play on first paint without waiting for hydration and always end visible.
- CSS owns one-shot scroll reveals. The `Reveal` island only sets `data-revealed`, and the pre-reveal pose applies only while JavaScript can still play it. An inline failsafe in the root layout releases every pose if hydration never arrives.
- `WorkReel` owns selected work (owner reference, 2026-12-21; it replaces the sticky card deck): the project shots form one edge-to-edge film strip that is flat in the middle, flares toward the sides, and ripples with its speed. The stage is CSS `sticky`, one step per project. The page's scroll position is the only clock: scrolling moves the strip, and a drag, a sideways swipe, the arrows, a click on a neighbour, or focus moves the strip and writes the matching scroll position. Any other scroll input ends a glide at once, and vertical wheel and touch input is never intercepted. `reel-strip.ts` draws it in plain WebGL2 (one shader, no Three.js, so nothing heavy loads under the hero) and stops at rest. At rest the current project's real frame (`DeckShot`) covers its panel, so it stays sharp and flies into the modal; `.deck-shot` in "The reel" CSS is the only place that sets the panel's size. The details are always HTML. Without WebGL the frames cross-fade in the same layout; without JavaScript, with reduced motion, or below 600px of height the cards are a plain list. `REEL_QUERY` and that CSS media query must match.
- `TiltCards` leans any `[data-tilt]` card toward a mouse through the `rotate` property only, so scroll and hover transforms stay with CSS. One listener serves the site; touch, keyboard, and reduced motion keep cards still.
- CSS owns the odometer roll (`Odometer`, used on case studies and the experience cards) and the footer wordmark's letter rise; both key off the reveal attributes and rest on their final pose by default.
- React `<ViewTransition>` (through `PageTransition` in each page) owns route cross-fades; the header stays anchored. `SharedShot` adds the shared-element morph: a selected-work browser frame flies into the project modal's frame (`DeckShot` ↔ `SharedShot always`), or into the case-study hero frame for navigations tagged `PROJECT_OPEN` (`src/lib/view-transitions.ts`). Each project's shot name appears at most once per page, so `DeckShot` gives its name up while that project's modal is open. `ProjectModal` owns the modal's motion: React plays the opening (scrim fade, panel rise, frame morph), and the modal's own close runs a manual document view transition around `router.back()`, because React commits popstate navigations without one. The browser's Back button closes it instantly.
- Motion owns the desktop nav's layout-spring thumbs and the copy-email label swap.
- `ThemeToggle` owns the color-mode switch: a document view transition whose new snapshot grows as a circle from the button (WAAPI `clip-path`). The header joins the page snapshot, and the toggle stays live above the wipe so its CSS icon morph plays. Without view transitions, colors cross-fade (explicit properties only); reduced motion swaps instantly.
- GSAP owns orchestrated timelines.
- ScrollTrigger owns the About statement (`ScrollInk`): words stand up from lying flat and ink in as the page scrolls. On screens from 1024×640 the section is held by CSS `sticky`; `PINNED_QUERY` and the media query in `about.css` must match.
- `TimelineProgress` owns the experience path (owner reference, 2026-12-21): a line that steps in from each role to its points, dashed ahead and solid behind an arrow that follows the scroll and turns at the corners. ScrollTrigger only reports scrolling; a spring (`src/lib/spring.ts`) moves the arrow, and it stops drawing at rest. The path is measured from the `.timeline-node` elements, so CSS alone places them; keep their offsets on whole pixels. Reduced motion shows the whole path, solid and still. Each point is a card that lies back until the arrow reaches it; the current one comes forward. A result in the sentence (`firstFigure`) is repeated large beside it, hidden from assistive technology.
- Education is four CSS 3D blocks that climb from the first certificate to the latest degree; they tumble upright once and straighten on hover. Technologies (`.tag-list`, `.stack-grid`) are drawn as keys, like The Keyboard's.
- The page ends in one dark chapter: `.finale-bg` opens from a panel to the full width (only that layer is clipped) and runs on into the footer, which is dark in both color modes and remaps the tokens for its children. `.footer-light` lights the wordmark under the pointer.
- The hero display (owner request, 2026-12-22; it replaces the laptop and phone): `mosaic-view.ts` draws a curved screen of 240 tiles in a frame of 72 slim blocks. For the next project every block turns over in a wave and the screen rebuilds itself in that project's `form`: wide for a website, tall for a phone app, square for an app icon (MJ, until it has a screenshot). Tiles rise under the pointer, a click sends a ripple and opens the project, a drag turns it, and scrolling away takes it apart. It swells slightly while on screen. The name in the caption changes only when the picture does. `MosaicStage` owns which project shows (`heroProjects` in `data.ts`), the link that names it, the ticks that choose one, and the pause button; the canvas is `aria-hidden`. Three.js loads after the page-load entrance, when idle. Until then, and without JavaScript or WebGL, with Save-Data, or with reduced motion, a still in the same pose stands in (`public/images/hero/mosaic-*.webp`). Capture both stills again after changing the opening pose, the camera, the looks, or the first project.
- `DecodeText` owns the split-flap label decode: a requestAnimationFrame overlay only, while the real label keeps the layout and stays in the accessibility tree.
- `PointerSpot` maps fine-pointer position to `--mx`/`--my`; CSS draws the light (dark-panel dot grids, project-card glare). `DotMatrix404` owns its 2D canvas and pauses off-screen.
- The companion (owner request, 2026-12-22): one 3D object of 168 blocks that runs from the hero to the footer and rebuilds itself for every section: a dial around the hero display, a film reel, braces around The Keyboard, a globe, a spiral staircase, a graduation cap, a speech bubble around the contact copy, and the PK monogram. `companion-shapes.ts` is pure and defines the shapes; `companion-view.ts` owns the renderer, the stations, and the motion; `Companion.tsx` decides when it loads. Scroll sets which shape and place it has, so it also runs backwards; springs only soften it. Blocks move aside for the mouse and burst on a click or tap that hits them and nothing interactive. It never moves on its own and stops drawing at rest. It is absent with reduced motion, Save-Data, no JavaScript, or no WebGL.
- The companion's canvas is fixed at `z-index: -1`: section backgrounds sit at `-2` (`.night-bg`, `.finale-bg`, the hero's pseudo-elements) and text above it. Never put `isolation`, `transform`, `filter`, `opacity`, or `clip-path` on a homepage section or panel itself; put it on the background layer. The `[data-companion-slot]` elements set its size and place in CSS; keep them clear of text at every breakpoint.
- `MagneticButtons` leans `.btn` pills toward a mouse through the `translate` property only, so press and hover transforms stay with CSS.
- CSS scroll timelines own the hero copy's exit, the contact chapter's opening, the case-study lead shot standing up, and the footer wordmark's rise. Browsers without them show the resting state.
- The Keyboard: `SkillsIndex` holds the only state (active group, pointed-at skill, picked skill, traced project) for both the list and the object. Scrolling in puts the exploded keyboard together (its place in the viewport is the clock); after that the active group's keys rise and invert, the knob turns to it, and the small screen names it. Pointing at a skill in the list raises its group; pointing at a key only lifts it and its neighbours. Any key goes down under a press and sends a wave through the rest, but only skills with work behind them (marked with a dot) can be picked. A traced project outranks the rest until a skill is picked, Escape or empty space clears it, or scrolling reaches another group; its text result says how many technologies the skills list covers and names the others. Hit tests use resting positions, not animated ones. ScrollTrigger only reports which skill group is active; springs in `keyboard-view.ts` move every part. It never moves on its own and stops drawing at rest. `traceHref()` (`src/lib/trace-link.ts`) links to a traced project from anywhere; `SkillsIndex` uses up the hash on arrival. Do not use the canvas 2D `filter` for its textures: Safari ignores it. CSS owns the text beside it.
- Do not add Motion/framer-motion to v1 unless a new requirement specifically needs its layout/presence/spring model. Never install legacy `framer-motion`; the current package would be `motion`.

Rules:

- Essential content starts visible in server-rendered HTML.
- Animate DOM `transform` and `opacity`; do not animate `width`, `height`, `top`, or `left` for routine motion.
- Never use `transition: all`.
- Hero intro runs once and does not wait for scroll.
- Triggered reveals run once. Limit them to two to four meaningful moments outside the project sequence.
- Scrubbed motion uses scroll as the clock and `ease: "none"`. Do not add a duration/ease to scrubbed values.
- Do not combine `scrub` and `toggleActions` on one ScrollTrigger.
- Pin wrappers and animate children. Create triggers in document order and refresh after layout-affecting media/font changes.
- Never hijack native scroll, rewrite wheel deltas, or convert each wheel event into a slide.
- Gate hover motion behind `(hover: hover) and (pointer: fine)`.
- Reduced-motion mode removes hero assembly, ambient orbit, parallax, camera moves, and pinning while preserving state feedback.
- Clean up every GSAP context, ScrollTrigger, observer, listener, and timeline on unmount.

## Three.js contract

Use raw Three.js. The repository's `react-three-fiber` skill targets `@json-render/react-three-fiber` and is not the default architecture for this project.

- Use `WebGLRenderer`, with named imports from `three` (owner decision, 2026-12-20). The WebGPU build was 109 KB larger gzipped and no faster for this scene. Never import `three/webgpu` or `* as THREE`: one such import anywhere puts all of Three.js in the shared chunks.
- `studio.ts` (lighting, soft shadow) and `ratio-guard.ts` (fewer pixels on slow frames) are shared by all scenes.
- `keyboard-layout.ts` is pure: state in, resting positions and screen text out. `keyboard-parts.ts` builds the geometry and `keyboard-textures.ts` the legends and the screen. `keyboard-view.ts` is the only file that touches the renderer. `KeyboardStage` decides when to load it.
- Dynamically import the scene with SSR disabled, when the section is near and the browser is idle.
- The server renders a still of the keyboard at rest (`public/images/keyboard/`), which stays for no JavaScript, Save-Data, no WebGL, or a lost context. Capture both stills again after changing the resting look, the camera, or the palettes. The aspect in `.keyboard-poster` is where the camera's fit changes from width to height.
- Light theme uses the porcelain finish with ink for active keys; dark uses graphite with white keys that light the plate around them.
- Keep the canvas supplementary to semantic HTML.

### Performance

- Cap device pixel ratio at `2`. The Keyboard uses it on phones too: its canvas is small and labels blur at 1.5.
- Reuse geometries/materials and instance repeated particles.
- Prefer procedural geometry in v1; introduce GLB only if it materially improves the visual.
- Avoid shadows by default. The Keyboard casts real ones from one light, because it only draws while it moves. Limit lights and costly transparent/transmission materials.
- Pause when off-screen or `document.hidden`.
- Dispose the animation loop, renderer, geometry, material, texture, observer, and event resources on unmount.
- Development targets: `<50` mobile draw calls, `<100` desktop draw calls, and `<100k` visible mobile triangles.
- Profile first. Adjust particles, material quality, pixel ratio, and texture size based on measurements.

## Accessibility and fallback contract

- Include a skip link and semantic `header`, `nav`, `main`, `section`, `article`, and `footer` landmarks.
- Preserve a logical heading order and one meaningful `h1` per page.
- All controls need visible focus, accessible names, correct state attributes, and practical `44px` touch targets.
- Mobile menu must support keyboard focus, escape dismissal, outside dismissal where appropriate, and focus return.
- Canvas must be marked decorative/supplementary as appropriate; duplicate all project identity and links in HTML.
- Do not encode active state by color alone.
- Respect `prefers-reduced-motion` in CSS, GSAP media contexts, ScrollTrigger setup, and Three.js loop behavior.
- Keep content visible if JavaScript, images, WebGL, or animation initialization fails.
- Never add autoplay audio. Video must be muted/inline when autoplaying, have a poster, and remain user-controllable.

## Content policy

- Canonical personal, professional, project, education, navigation, and contact data lives in `src/constant/data.ts`.
- Import `portfolioData` for the complete model or its named section exports for focused components.
- Components render content; they do not own or duplicate professional facts.
- Missing data is omitted, not guessed.
- Every media record has intrinsic dimensions and meaningful alt text or an explicit decorative flag.
- External links use descriptive text. “Click here” is not acceptable.

## Skill routing

Skills are stored in `.agents/skills`. Read the complete relevant `SKILL.md` and any reference it marks as required before implementing that area.

| Work type | Required skill(s) | Notes |
| --- | --- | --- |
| Visual direction, typography, palette, composition | `frontend-design` | Use before creating or substantially reshaping a section. Self-critique against generic AI portfolio patterns. |
| UI transitions, menus, feedback, easing, timing | `ui-animation` | Use its decision framework first; CSS is the default for frequent interactions. |
| Scroll reveals, parallax, sticky story | `scroll-animations` | Use the gate; do not animate every section or hijack scroll. |
| GSAP pin/scrub/progress orchestration | `gsap-scrolltrigger` | Register once, scope/clean up in React, pin wrappers, use linear scroll mapping. |
| Scene/camera/renderer/lifecycle | `threejs-fundamentals` | Required when changing core scene setup or transforms. |
| Materials, renderer integration, profiling | `threejs-webgl` | Read its optimization/material references for quality or performance changes. |
| Procedural/object/pose animation | `threejs-animation` | Use frame delta, named poses, and pause off-screen work. |
| Authored SVG logo/path animation | `svg-animations` | Use only if the personal mark is actually SVG-based. |
| Motion library layouts/gestures | `motion` | Not planned for v1; use only after documenting why CSS/GSAP cannot own the interaction. |
| JSON-driven R3F scene | `react-three-fiber` | Not planned; it is relevant only if the project explicitly adopts `@json-render/react-three-fiber`. |

Do not load every skill reflexively. Load the skill that owns the current decision so its rules remain specific and testable.

## Required work sequence

Follow `implementation.md` in order. The condensed sequence is:

1. Confirm real content.
2. Prove a clean Next.js baseline.
3. Add typed content and routes.
4. Establish design tokens and typography.
5. Finish the static responsive page.
6. Add accessible interaction states.
7. Establish and test GSAP cleanup.
8. Add the hero intro.
9. Prototype and profile Three.js in isolation.
10. Refine and integrate The Keyboard.
11. Enhance selected work with ScrollTrigger.
12. Add only the remaining high-value motion.
13. Complete case studies and metadata.
14. Audit accessibility/fallbacks.
15. Profile performance.
16. Complete multi-browser visual QA.

An agent must not use future animation/3D work to compensate for an unfinished static page.

## Verification expectations

At the end of every step:

- Run `pnpm run build`.
- Inspect the diff and preserve unrelated user changes.
- Check for TypeScript errors, hydration warnings, browser console errors, and broken routes.
- Verify the changed area at mobile and desktop widths.

When motion changes:

- Test normal, fast, and reverse scroll.
- Test reduced motion.
- Resize across breakpoints and ensure old triggers/pin spacers are removed.
- Navigate away/back and ensure timelines do not duplicate.
- Search changed styles for `transition: all` and layout-property animation.

When Three.js changes:

- Test the live scene and the still image: no WebGL, lost context, Save-Data, no JavaScript.
- Check renderer draw calls, triangles, memory, and cleanup after repeated mount/unmount.
- Test tab hiding and off-screen pause behavior.

Before launch:

- Run and inspect a production build.
- Target Lighthouse category scores around `90+` in the agreed environment.
- Target LCP `<2.5s`, CLS `<0.1`, and INP `<200ms` under representative conditions.
- Perform keyboard-only and manual screen-reader spot checks.
- Check all target viewports and current Chrome/Safari/Firefox/Edge classes.
- Verify every external link, résumé, email address, project claim, and preview image.

## Definition of done

The portfolio is done only when:

- It clearly communicates identity, work, capability, and contact information.
- Every published fact and link is verified.
- The static page is complete before enhancement.
- The Keyboard and selected-work sequence are original, purposeful, and performant.
- JavaScript-off, reduced-motion, mobile, keyboard, no-WebGL, and renderer-failure paths remain usable.
- No build, type, hydration, console, accessibility, broken-link, or cleanup defect is knowingly left behind.
- The result reflects SpaceFS's restraint and pacing while remaining unmistakably this portfolio's own design.

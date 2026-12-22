import type { CSSProperties } from "react";
import { getImageProps } from "next/image";
import { heroProjects, profile, projects } from "../../constant/data";
import Container from "../layout/Container";
import SmartLink from "../ui/SmartLink";
import NoBreak from "../ui/NoBreak";
import MosaicStage from "../three/MosaicStage";

/** Stagger slot for the CSS page-load entrance (see `.intro` in src/app/styles). */
const step = (index: number) => ({ "--i": index }) as CSSProperties;

/** Width of the picture in each form of the display, in CSS pixels. */
const PICTURE_WIDTH = { wide: 640, tall: 256, icon: 384 };

// Built here so the image loader and the data model stay out of the client bundle.
const showcase = heroProjects.map(({ form, title, href, src, width, height }) => {
  const shown = PICTURE_WIDTH[form];
  const { props } = getImageProps({
    src,
    alt: "",
    width: shown,
    height: Math.round((shown * height) / width),
  });
  const project = projects.find(({ slug }) => href === `/work/${slug}`);
  return { form, title, href, category: project?.category ?? null, picture: props.src };
});

/**
 * Identity beside a 3D display of blocks that plays the projects. The
 * entrance is pure CSS: it plays on first paint, needs no hydration, and
 * always ends on the visible server-rendered copy.
 */
export default function Hero() {
  const [primaryRole, ...specialties] = profile.roles;

  return (
    <section aria-labelledby="intro-heading" className="hero-section">
      <Container className="hero-grid">
        <div className="hero-copy">
          {specialties.length > 0 ? (
            <p className="eyebrow intro" style={step(0)}>
              {specialties.join(" · ")}
            </p>
          ) : null}
          <h1 id="intro-heading" className="hero-title">
            <span className="hero-line">
              <span style={step(1)}>{profile.fullName}</span>
            </span>{" "}
            <span className="hero-line hero-line-muted">
              <span style={step(2)}>{primaryRole}</span>
            </span>
          </h1>
          <p className="hero-bio intro" style={step(3)}>
            <NoBreak text={profile.heroDescription} />
          </p>
          <p className="btn-row intro" style={step(4)}>
            <SmartLink href="/#work" className="btn btn-primary" arrow="down">
              View selected work
            </SmartLink>
            <SmartLink href="/#contact" className="btn btn-secondary">
              Contact me
            </SmartLink>
          </p>
        </div>
        <MosaicStage items={showcase} />
      </Container>
    </section>
  );
}

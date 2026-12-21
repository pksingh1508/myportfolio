import type { CSSProperties } from "react";
import { getImageProps } from "next/image";
import { heroProjects, profile } from "../../constant/data";
import Container from "../layout/Container";
import SmartLink from "../ui/SmartLink";
import NoBreak from "../ui/NoBreak";
import DevicesStage from "../three/DevicesStage";

/** Stagger slot for the CSS page-load entrance (see `.intro` in globals.css). */
const step = (index: number) => ({ "--i": index }) as CSSProperties;

/** Longest side a device screen needs, in pixels at double density. */
const SCREEN_WIDTH = { laptop: 600, phone: 192 };

const pictureFor = (
  device: keyof typeof SCREEN_WIDTH,
  { src, width, height }: { readonly src: string; readonly width: number; readonly height: number },
) => {
  const shown = SCREEN_WIDTH[device];
  const { props } = getImageProps({
    src,
    alt: "",
    width: shown,
    height: Math.round((shown * height) / width),
  });
  return props.src;
};

// Built here so the image loader and the data model stay out of the client bundle.
const devices = heroProjects.map((project) => ({
  device: project.device,
  title: project.title,
  href: project.href,
  icon: project.icon ?? false,
  picture: pictureFor(project.device, project),
  website: project.website ? pictureFor("laptop", project.website) : null,
}));

/**
 * Identity beside a 3D laptop and phone that play the projects. The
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
        <DevicesStage items={devices} />
      </Container>
    </section>
  );
}

import Image from "next/image";
import type { Project } from "../../types/portfolio";
import { projects, thumbnailSource } from "../../constant/data";
import { PROJECT_OPEN } from "../../lib/view-transitions";
import Container from "../layout/Container";
import DeckShot from "../motion/DeckShot";
import PointerSpot from "../motion/PointerSpot";
import Reveal from "../motion/Reveal";
import WorkExpand from "../motion/WorkExpand";
import WorkReel from "../motion/WorkReel";
import ProjectFrame from "../ui/ProjectFrame";
import SmartLink from "../ui/SmartLink";

/**
 * The server sends a complete list. WorkReel moves the same frames in 3D.
 * Each card opens its case study in the project modal (an intercepted
 * `/work/[slug]` route) and its browser frame flies into the modal. Without
 * JavaScript the same link loads the full case-study page. Server Component.
 */
export default function SelectedWork() {
  const featured: readonly Project[] = projects.filter((project) => project.featured);
  return (
    <WorkExpand>
      <Container className="work-shell">
        <span className="companion-slot" data-companion-slot="work" aria-hidden="true" />
        <Reveal className="work-heading-grid" stagger>
          <h2 id="work-heading">Selected work</h2>
        </Reveal>
      </Container>
      <WorkReel
        titles={featured.map((project) => project.title)}
        thumbnails={featured.map((project) => {
          const media = project.media[0];
          const image = media?.type === "image" ? media : project.artwork?.icon;
          return image ? (
            <Image
              key={project.slug}
              src={thumbnailSource(image.src)}
              alt=""
              width={112}
              height={72}
              className={media ? undefined : "slide-icon"}
            />
          ) : null;
        })}
      >
        {featured.map((project, index) => {
          const live = project.links.find((link) => link.kind === "live");
          return (
            <article
              key={project.slug}
              className="stack-slot"
              data-active={index === 0 ? "" : undefined}
              aria-labelledby={`${project.slug}-title`}
            >
              <div className="stack-card">
                <PointerSpot className="art-glare" />
                <div className="stack-copy">
                  <p className="stack-meta">
                    <span className="stack-num tnum" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="stack-category">{project.category}</span>
                    <span className="tnum">{project.date.slice(0, 4)}</span>
                    {project.status === "In development" ? (
                      <span>{project.status}</span>
                    ) : null}
                  </p>
                  <h3 id={`${project.slug}-title`}>{project.title}</h3>
                  <p className="stack-summary">{project.summary}</p>
                  {project.metrics.length > 0 ? (
                    <ul className="stack-metrics" aria-label={`${project.title} outcomes`}>
                      {project.metrics.slice(0, 2).map((metric) => (
                        <li key={metric.label}>
                          <strong>{metric.value}</strong>
                          <span>{metric.label}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <ul className="stack-tags" aria-label={`${project.title} stack`}>
                    {project.techStack.slice(0, 4).map((technology) => (
                      <li key={technology}>{technology}</li>
                    ))}
                  </ul>
                  <div className="stack-actions">
                    <SmartLink
                      className="btn btn-primary stack-cta"
                      href={`/work/${project.slug}`}
                      arrow
                      ariaLabel={`Open the ${project.title} case study`}
                      transitionTypes={[PROJECT_OPEN]}
                      scroll={false}
                    >
                      View case study
                    </SmartLink>
                    {live ? (
                      <SmartLink
                        className="text-link stack-live"
                        href={live.href}
                        external
                        arrow
                        ariaLabel={`${live.label} (opens in a new tab)`}
                      >
                        Visit live site
                      </SmartLink>
                    ) : null}
                  </div>
                </div>
                <div className="slide-mount" aria-hidden="true">
                  <DeckShot slug={project.slug}>
                    <ProjectFrame project={project} />
                  </DeckShot>
                  <div className="slide-edge">
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <span>{project.title}</span>
                    <i />
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </WorkReel>
      <Container className="work-shell">
        <div className="work-stage-footer">
          <p className="tnum">Selected work / {featured.length} projects</p>
          <SmartLink href="/#skills" className="text-link" arrow="down">
            Continue to skills
          </SmartLink>
        </div>
      </Container>
    </WorkExpand>
  );
}

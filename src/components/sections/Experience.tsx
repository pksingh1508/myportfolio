import { experience, projects } from "../../constant/data";
import Container from "../layout/Container";
import DecodeText from "../motion/DecodeText";
import Reveal from "../motion/Reveal";
import TimelineProgress from "../motion/TimelineProgress";
import Figures, { firstFigure } from "../ui/Figures";
import Odometer from "../ui/Odometer";
import SmartLink from "../ui/SmartLink";

/**
 * Chronological experience timeline. Each point is a card that lies back until
 * the arrow on the path (TimelineProgress) reaches it. Server Component.
 */
export default function Experience() {
  return (
    <section id="experience" aria-labelledby="experience-heading">
      <Container className="section-grid">
        <Reveal className="section-heading" stagger>
          <p className="eyebrow">
            <DecodeText text="In production" />
          </p>
          <h2 id="experience-heading">Experience</h2>
          <span className="companion-slot" data-companion-slot="experience" aria-hidden="true" />
        </Reveal>
        <div className="timeline-track">
          <TimelineProgress />
          <ol className="timeline">
            {experience.map((job) => {
              const related = job.relatedProjectSlug
                ? projects.find((project) => project.slug === job.relatedProjectSlug)
                : undefined;
              const current = job.period.end === null;
              return (
                <li key={job.id} className="timeline-item" data-current={current}>
                  <span className="timeline-node" data-role="" aria-hidden="true" />
                  <Reveal stagger>
                    <p className="timeline-period">{job.period.label}</p>
                    <h3>{job.role}</h3>
                    <p className="timeline-org">
                      <span>{job.company}</span> <span>{job.engagementType}</span>{" "}
                      <span>{job.workplace}</span>
                    </p>
                    <ul className="timeline-points">
                      {job.highlights.map((highlight) => {
                        const figure = firstFigure(highlight);
                        return (
                        <li key={highlight}>
                          <span className="timeline-node" aria-hidden="true" />
                          <div className="timeline-card" data-tilt="2">
                            {figure ? (
                              // Said again in the sentence beside it.
                              <span className="timeline-figure" aria-hidden="true">
                                <Odometer value={figure} />
                              </span>
                            ) : null}
                            <p>
                              <Figures text={highlight} />
                            </p>
                          </div>
                        </li>
                        );
                      })}
                    </ul>
                    <ul className="tag-list" aria-label={`${job.company} stack`}>
                      {job.techStack.map((technology) => (
                        <li key={technology}>{technology}</li>
                      ))}
                    </ul>
                    {related ? (
                      <p className="timeline-link">
                        <SmartLink href={`/work/${related.slug}`} className="text-link" arrow="right">
                          Related project: {related.title}
                        </SmartLink>
                      </p>
                    ) : null}
                  </Reveal>
                </li>
              );
            })}
          </ol>
        </div>
      </Container>
    </section>
  );
}

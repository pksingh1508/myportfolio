import { buildStackData } from "../../lib/stack-data";
import { experience, projects, skillGroups } from "../../constant/data";
import type { Project } from "../../types/portfolio";
import Container from "../layout/Container";
import DecodeText from "../motion/DecodeText";
import Reveal from "../motion/Reveal";
import SkillsIndex, { type SkillEvidence } from "../motion/SkillsIndex";

/**
 * Where each skill was used, read from the stacks of the projects and roles.
 * A role whose project is already listed is left out. Skills that appear in
 * no stack get no entry, so nothing is claimed that the data does not show.
 */
function collectEvidence(): Record<string, SkillEvidence[]> {
  const evidence: Record<string, SkillEvidence[]> = {};
  const work: readonly Project[] = projects;
  for (const item of skillGroups.flatMap((group): readonly string[] => group.items)) {
    const used = work.filter((project) => project.techStack.includes(item));
    const roles = experience.filter(
      (job) =>
        (job.techStack as readonly string[]).includes(item) &&
        !used.some((project) => project.slug === job.relatedProjectSlug),
    );
    const entries = [
      ...used.map((project) => ({ label: project.title, href: `/work/${project.slug}` })),
      ...roles.map((job) => ({ label: job.company, href: "/#experience" })),
    ];
    if (entries.length > 0) evidence[item] = entries;
  }
  return evidence;
}

/**
 * Skills index rendered from verified skill groups; each skill leads to the
 * work that used it. Server Component; SkillsIndex owns the interaction.
 */
export default function Skills() {
  return (
    <section id="skills" aria-labelledby="skills-heading">
      <Container className="skills-shell">
        <span className="companion-slot" data-companion-slot="skills" aria-hidden="true" />
        <SkillsIndex groups={skillGroups} evidence={collectEvidence()} stack={buildStackData()}>
          <Reveal className="section-heading" stagger>
            <p className="eyebrow">
              <DecodeText text="How I build" />
            </p>
            <h2 id="skills-heading">Skills</h2>
            <p className="section-lede">
              The technologies behind my web and mobile projects.
              <a className="text-link skills-trace-jump" href="#skill-trace-title">
                Trace a project ↓
              </a>
            </p>
          </Reveal>
        </SkillsIndex>
      </Container>
    </section>
  );
}

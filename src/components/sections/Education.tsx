import type { CSSProperties } from "react";
import { education } from "../../constant/data";
import Container from "../layout/Container";
import DecodeText from "../motion/DecodeText";
import Reveal from "../motion/Reveal";

/**
 * Education as four solid blocks that climb from the first certificate to the
 * latest degree. Institutions are omitted until the owner supplies them.
 */
export default function Education() {
  // The data is newest first; a path reads the other way.
  const steps = [...education].reverse();
  return (
    <section id="education" aria-labelledby="education-heading">
      <Container className="edu-shell">
        <Reveal className="section-heading" stagger>
          <p className="eyebrow">
            <DecodeText text="Learning path" />
          </p>
          <h2 id="education-heading">Education</h2>
          <span className="companion-slot" data-companion-slot="education" aria-hidden="true" />
        </Reveal>
        <Reveal as="ol" className="edu-steps" delay={120} stagger>
          {steps.map((item, index) => (
            <li key={item.id} style={{ "--step": index } as CSSProperties}>
              <div className="edu-block" data-latest={index === steps.length - 1 || undefined}>
                <span className="edu-short">{item.shortName}</span>
                <div>
                  <p className="edu-title">{item.qualification}</p>
                  <p className="edu-period">{item.period.label}</p>
                </div>
              </div>
            </li>
          ))}
        </Reveal>
      </Container>
    </section>
  );
}

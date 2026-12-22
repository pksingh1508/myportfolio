import type { CSSProperties } from "react";
import { contact, profile, site } from "../../constant/data";
import { describeLink } from "../../lib/describe-link";
import Container from "./Container";
import SmartLink from "../ui/SmartLink";
import PointerSpot from "../motion/PointerSpot";
import Reveal from "../motion/Reveal";

/**
 * Server-rendered footer with small, progressive entrance boundaries.
 *
 * Reference-inspired composition: the shared navbar brand (same 44px mark
 * plus pill-reveal hover), positioning line, and the primary conversion
 * pair on the left; two link columns on the right; and an oversized
 * first-name backdrop that a pointer lights up. Its letters rise one after
 * another when the footer arrives (CSS). Dark in both color modes: it carries
 * on the contact finale.
 *
 * Social labels stay short in the visible UI ("Email", "LinkedIn",
 * "GitHub") with the contact-section arrow affordance, while the
 * accessible name keeps the full "Email Pawan Kumar" phrasing.
 */
export default function SiteFooter() {
  const year = new Date().getFullYear();
  const socialLinks = profile.links.filter(
    (link) => link.kind === "email" || link.kind === "social",
  );

  return (
    <footer className="site-footer" data-header-theme="dark">
      <span className="footer-bg" aria-hidden="true" />
      <PointerSpot className="footer-light" />
      <Container className="footer-shell">
        <span className="companion-slot" data-companion-slot="footer" aria-hidden="true" />
        <Reveal className="footer-top" stagger>
          <div className="footer-brand">
            <SmartLink href="/" className="brand" ariaLabel={profile.fullName}>
              <span aria-hidden="true" className="brand-mark">
                {profile.initials}
              </span>
              <span aria-hidden="true" className="brand-name-window">
                <span className="brand-name">{profile.fullName}</span>
              </span>
            </SmartLink>
            <p className="footer-tagline">{profile.headline}</p>
            <div className="btn-row footer-actions">
              <SmartLink
                href={contact.primaryAction.href}
                external={contact.primaryAction.external}
                className="btn btn-primary"
              >
                Say hello
              </SmartLink>
              <SmartLink href="/#work" className="btn btn-secondary">
                View selected work
              </SmartLink>
            </div>
          </div>
          <nav aria-label="Footer" className="footer-columns">
            <div>
              <h2 className="footer-heading">Links</h2>
              <ul className="footer-list">
                {site.navigation.map((item) => (
                  <li key={item.href}>
                    <SmartLink href={`/${item.href}`} className="footer-link">
                      {item.label}
                    </SmartLink>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="footer-heading">Social</h2>
              <ul className="footer-list" aria-label="Profiles and contact">
                {socialLinks.map((link) => (
                  <li key={link.href}>
                    <SmartLink
                      href={link.href}
                      external={link.external}
                      ariaLabel={describeLink(link, profile.fullName)}
                      className="text-link footer-social-link"
                      arrow
                    >
                      {link.label}
                    </SmartLink>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </Reveal>
        <Reveal className="footer-giant">
          <div aria-hidden="true" className="footer-wordmark">
            {Array.from(profile.firstName).map((letter, index) => (
              <span
                className="footer-letter"
                key={`${letter}-${index}`}
                style={{ "--i": index } as CSSProperties}
              >
                <span className="footer-letter-glyph">
                  {letter}
                </span>
              </span>
            ))}
          </div>
        </Reveal>
        <div className="footer-bottom">
          <p suppressHydrationWarning>
            © {year} {profile.fullName}
          </p>
          <SmartLink href="#top" className="text-link" arrow="up">
            Back to top
          </SmartLink>
        </div>
      </Container>
    </footer>
  );
}

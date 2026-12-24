import { profile, projects, site, thumbnailSource } from "../../constant/data";
import type { Project } from "../../types/portfolio";
import PortfolioSearch from "../motion/PortfolioSearch";
import DesktopNav from "../motion/DesktopNav";
import HeaderState from "../motion/HeaderState";
import SiteMenu from "../motion/SiteMenu";
import ThemeToggle from "../motion/ThemeToggle";
import Container from "./Container";
import SmartLink from "../ui/SmartLink";

/**
 * Static global header shell. Scroll backdrop lives in HeaderState and the
 * mobile disclosure in SiteMenu, the color mode in ThemeToggle; brand and
 * desktop nav stay server-rendered.
 */
export default function SiteHeader() {
  const items = site.navigation.map((item) => ({
    label: item.label,
    href: `/${item.href}`,
  }));

  const index = projects.map((project: Project) => {
    const media = project.media[0];
    const shot = media?.type === "image" ? media.src : undefined;
    return {
      label: project.title,
      href: `/work/${project.slug}`,
      category: project.category,
      year: project.date.slice(0, 4),
      stack: project.techStack,
      image: shot ? thumbnailSource(shot) : project.artwork?.icon.src,
      icon: !shot,
    };
  });

  return (
    <HeaderState>
      <Container className="site-header-inner">
        <SmartLink href="/" className="brand" ariaLabel={profile.fullName}>
          <span aria-hidden="true" className="brand-mark">
            {profile.initials}
          </span>
          <span aria-hidden="true" className="brand-name-window">
            <span className="brand-name">{profile.fullName}</span>
          </span>
        </SmartLink>
        {/* One unit: the switch rides beside the nav wherever it travels. */}
        <div className="header-controls">
          <DesktopNav items={items} />
          <PortfolioSearch
            projects={index}
            sections={[...items, { label: "About", href: "/#about" }]}
          />
          <ThemeToggle />
          <SiteMenu items={items} />
        </div>
      </Container>
    </HeaderState>
  );
}

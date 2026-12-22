const PREFIX = "#trace-";

/** Homepage link that opens The Keyboard with this project traced. */
export const traceHref = (slug: string) => `/${PREFIX}${slug}`;

/** Project named by a trace link, or null for any other hash. */
export const tracedSlug = (hash: string) =>
  hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null;

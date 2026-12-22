import { projects, experience, skillGroups } from "../constant/data";

export type StackBlock = {
  /** Full skill name, as shown in the HTML. */
  readonly name: string;
  /** Name as printed on the key. */
  readonly label: string;
  /** Index into `groups`. */
  readonly group: number;
  /** Appears in a project or job stack, so it has work to show. */
  readonly used: boolean;
};

export type StackProject = {
  readonly slug: string;
  readonly title: string;
  /** Indices into `blocks`. */
  readonly blocks: readonly number[];
  /** Technologies in the project that are not in the skills list. */
  readonly rest: readonly string[];
};

export type StackData = {
  readonly groups: readonly { readonly id: string; readonly label: string }[];
  readonly blocks: readonly StackBlock[];
  readonly projects: readonly StackProject[];
};

/**
 * Skills and projects reshaped for the 3D keyboard. Call it from a Server
 * Component and pass the result down, so `data.ts` stays out of the client.
 */
export function buildStackData(): StackData {
  const stacks: readonly (readonly string[])[] = [...projects, ...experience].map(
    (item) => item.techStack,
  );
  const blocks = skillGroups.flatMap((entry, group) =>
    entry.items.map((name) => ({
      name,
      label: name.replace(/(-assisted|-based) development$/, (_, suffix: string) =>
        suffix === "-assisted" ? suffix : "",
      ),
      group,
      used: stacks.some((stack) => stack.includes(name)),
    })),
  );
  const names = blocks.map((block): string => block.name);
  return {
    groups: skillGroups.map(({ id, label }) => ({ id, label })),
    blocks,
    projects: projects.map(({ slug, title, techStack }) => ({
      slug,
      title,
      blocks: names.flatMap((name, index) =>
        (techStack as readonly string[]).includes(name) ? [index] : [],
      ),
      rest: techStack.filter((item) => !names.includes(item)),
    })),
  };
}

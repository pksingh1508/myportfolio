/**
 * Keeps hyphenated compounds ("Full-stack") on one line. A non-breaking
 * hyphen would do the same, but it is missing from some font subsets.
 */
export default function NoBreak({ text }: { readonly text: string }) {
  return text.split(/(\S+-\S+)/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="no-break">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

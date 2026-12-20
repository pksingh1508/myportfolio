/**
 * Sets the figures inside a sentence ("20%", "1,000+") in ink, so results
 * can be scanned without reading every line. The text itself is unchanged.
 */
export default function Figures({ text }: { readonly text: string }) {
  return text.split(/(\d[\d,]*(?:%|\+)?)/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="figure">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

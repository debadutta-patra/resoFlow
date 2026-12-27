/** A symbol that starts with a Greek letter, with its index: "τm", "ωN", "χ²", "Δω". */
const GREEK = /([\u0370-\u03ff][\w²₀-₉\u0370-\u03ff]*)/;

/**
 * A label for a style in capitals that leaves the Greek symbols alone: in capitals ω (a frequency)
 * would read as Ω and τm as TM.
 */
export const KeepGreek = ({ children }: { children: string }) => (
  <>{children.split(GREEK).map((part, i) => (i % 2 ? <span key={i} className="normal-case">{part}</span> : part))}</>
);

/**
 * Fixed light-field + circuit-trace layer the glass surfaces refract.
 * Pure CSS (see src/styles/glass.css); hidden under reduced transparency.
 */
export function AmbientBackdrop() {
  return (
    <div aria-hidden="true" className="ambient">
      <div className="ambient-light ambient-light--crimson" />
      <div className="ambient-light ambient-light--rose" />
      <div className="ambient-light ambient-light--steel" />
      <div className="ambient-circuit" />
    </div>
  );
}

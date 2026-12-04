/** Platzhalter für Ansichten, die in späteren Tasks entstehen. */
export function Pending({ name }: { name: string }) {
  return (
    <section className="px-6 py-16">
      <h1 className="text-xl font-semibold">{name}</h1>
    </section>
  );
}

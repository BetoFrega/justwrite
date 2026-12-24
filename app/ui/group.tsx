/** Part of a list under its own heading; nothing when it has no items. */
export function Group<Item>(props: { name: string; why?: string; items: Item[]; children: (item: Item) => React.ReactNode }) {
  const { name, why, items, children } = props;
  if (items.length === 0) return null;
  return (
    <section className="grupo">
      <h2>{name}</h2>
      {why && <p>{why}</p>}
      <ul className="lista">{items.map(children)}</ul>
    </section>
  );
}

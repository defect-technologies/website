import type { ReactNode } from "react";

type DisclosureTableProps = { caption: string; head: string[]; rows: ReactNode[][] };

function WideTable({ caption, head, rows }: DisclosureTableProps) {
  return (
    <table className="hidden w-full border-collapse text-left text-sm leading-normal sm:table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-ink border-b-2">
          {head.map((label) => (
            <th key={label} scope="col" className="py-2 pr-4 align-bottom font-semibold">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-ink/10 divide-y">
        {rows.map((cells, row) => (
          <tr key={row}>
            {cells.map((cell, column) => {
              const Cell = column === 0 ? "th" : "td";
              return (
                <Cell key={column} scope={column === 0 ? "row" : undefined} className={`py-3 pr-4 align-top ${column === 0 ? "font-semibold" : "text-ink-soft"}`}>
                  {cell}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A phone has no room for four columns, so each row becomes its own block that names every value. */
function StackedRows({ caption, head, rows }: DisclosureTableProps) {
  const [rowHeading, ...valueHeadings] = head;
  return (
    <section aria-label={caption} className="divide-ink/10 border-ink flex flex-col divide-y border-t-2 sm:hidden">
      {rows.map(([title, ...values], row) => (
        <div key={row} className="flex flex-col gap-3 py-4">
          <p className="font-semibold">
            <span className="sr-only">{rowHeading}: </span>
            {title}
          </p>
          <dl className="flex flex-col gap-2 text-sm leading-normal">
            {values.map((value, column) => (
              <div key={valueHeadings[column]}>
                <dt className="font-medium">{valueHeadings[column]}</dt>
                <dd className="text-ink-soft">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}

/** A disclosure table: columns on a wide screen, one block per row on a phone. */
export default function DisclosureTable(props: DisclosureTableProps) {
  return (
    <div>
      <WideTable {...props} />
      <StackedRows {...props} />
    </div>
  );
}

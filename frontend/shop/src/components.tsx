import type { ReactNode } from "react";
import { label } from "./format";

export function Timestamp({ value }: { value?: string }) {
  if (!value) return null;
  return <time dateTime={value}>{new Date(value).toISOString().slice(0, 19).replace("T", " ") + " UTC"}</time>;
}

/** Shows both ends of an ID but keeps all of it in the text for copying and screen readers. */
export function Reference({ id }: { id?: string }) {
  if (!id) return null;
  return <span className="id" title={id}>{id.slice(0, 8)}<span className="id-middle">{id.slice(8, -4)}</span>{id.slice(-4)}</span>;
}

export function Status({ value }: { value: string }) {
  return <span className={"status status-" + value}>{label(value)}</span>;
}

export function Feedback({ id, children }: { id: string; children: string }) {
  return <p id={id} role="status">{children}</p>;
}

export interface Row { key: string; cells: ReactNode[] }

interface TableProps {
  id?: string;
  headings: string[];
  rows?: Row[];
  /** Shown once the rows have loaded and there are none. */
  empty?: ReactNode;
}

/** Phones restyle rows as cards, which hides table semantics, so the roles are explicit. */
export function Table({ id, headings, rows, empty = <p className="empty-note">No records yet.</p> }: TableProps) {
  if (!rows?.length) return <div id={id}>{rows && empty}</div>;
  return (
    <div id={id} className="table-wrap">
      <table role="table">
        <thead>
          <tr role="row">{headings.map((heading) => <th key={heading} scope="col" role="columnheader">{heading}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} role="row">
              {cells.map((cell, index) => <td key={headings[index]} role="cell" data-label={headings[index]}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

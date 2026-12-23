import { useCallback, useState, type ReactNode } from "react";
import { codeLabel } from "./format";
import { useLang } from "./lang";
import type { Messages } from "./messages";

/** Feedback is kept as a message, not finished text, so a language switch rewords it. */
export type Say = (t: Messages) => string;

/** Feedback state. The setter is wrapped, because React would call a bare function as an updater. */
export function useSay() {
  const [say, setSayState] = useState<Say | null>(null);
  const setSay = useCallback((next: Say | null) => setSayState(() => next), []);
  return [say, setSay] as const;
}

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
  const { t } = useLang();
  return <span className={"status status-" + value}>{codeLabel(t, value)}</span>;
}

/** Renders the message in the current language, or nothing. */
export function Feedback({ id, say }: { id: string; say: Say | null }) {
  const { t } = useLang();
  return <p id={id} role="status">{say ? say(t) : ""}</p>;
}

export interface Row { key: string; cells: ReactNode[] }

interface TableProps {
  id?: string;
  headings: readonly string[];
  rows?: Row[];
  /** Shown once the rows have loaded and there are none. */
  empty?: ReactNode;
}

/**
 * Phones restyle rows as cards, which hides table semantics, so the roles are explicit. Cells are
 * keyed by column index, not heading text, so a language switch never remounts them.
 */
export function Table({ id, headings, rows, empty }: TableProps) {
  const { t } = useLang();
  if (!rows?.length) return <div id={id}>{rows && (empty ?? <p className="empty-note">{t.noRecords}</p>)}</div>;
  return (
    <div id={id} className="table-wrap">
      <table role="table">
        <thead>
          <tr role="row">{headings.map((heading, index) => <th key={index} scope="col" role="columnheader">{heading}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} role="row">
              {cells.map((cell, index) => <td key={index} role="cell" data-label={headings[index]}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

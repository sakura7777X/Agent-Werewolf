import type { ReactNode } from 'react';

/** 简单表格；窄屏时在自己的框里左右滑动 */
export function DataTable({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border" tabIndex={0}>
      <table className="w-full text-sm">
        <thead className="bg-raised text-left text-muted">
          <tr>{head.map((cell, i) => <th key={i} className="px-3 py-2 font-medium whitespace-nowrap">{cell}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="px-3 py-2 whitespace-nowrap tabular-nums">{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

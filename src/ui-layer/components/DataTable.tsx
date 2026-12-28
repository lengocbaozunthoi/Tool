import React from 'react';

interface DataTableProps {
  headers: Array<{ label: string; align?: 'left' | 'right' }>;
  children: React.ReactNode;
}

export const DataTable: React.FC<DataTableProps> = ({ headers, children }) => {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
          <tr>
            {headers.map((h) => (
              <th
                key={h.label}
                className={`py-2 pr-3 font-medium ${
                  h.align === 'right' ? 'text-right pr-0' : ''
                }`}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {children}
        </tbody>
      </table>
    </div>
  );
};

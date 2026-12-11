import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { EmptyState, ErrorState, Pagination, TableSkeleton } from './ui';

/**
 * Server-paginated table on TanStack Table. Pass the react-query result whose data is the API
 * envelope ({ data: rows, pagination }).
 */
export default function DataTable({ columns, query, onPage, emptyTitle = 'No results', emptyDescription, onRowClick, rowsKey }) {
  const rows = (rowsKey ? query.data?.data?.[rowsKey] : query.data?.data) || [];
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel(), manualPagination: true });
  if (query.isLoading) return <TableSkeleton cols={Math.min(columns.length, 6)} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!rows.length) return <EmptyState title={emptyTitle} description={emptyDescription} />;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>{hg.headers.map((h) => <th key={h.id} scope="col" className="th">{flexRender(h.column.columnDef.header, h.getContext())}</th>)}</tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className={onRowClick ? 'cursor-pointer hover:bg-slate-50' : 'hover:bg-slate-50/60'} onClick={onRowClick ? () => onRowClick(row.original) : undefined}>
                {row.getVisibleCells().map((cell) => <td key={cell.id} className="td">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {onPage && <Pagination pagination={query.data?.pagination} onPage={onPage} />}
      {query.isFetching && !query.isLoading && <div className="h-0.5 animate-pulse bg-brand-500" aria-hidden="true" />}
    </>
  );
}

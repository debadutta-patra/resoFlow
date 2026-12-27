import React from 'react';

type SortableHeaderProps = {
  /** Which way the table is sorted by this column; empty when it is sorted by another. */
  sorted?: 'asc' | 'desc' | false;
  onSort: () => void;
  title?: string;
  /** Padding and hover of the button, which fills the cell. */
  className?: string;
  children: React.ReactNode;
};

/** A column header that sorts the table, with the mouse and the keyboard, and tells screen readers how it is sorted. */
const SortableHeader: React.FC<SortableHeaderProps> = ({ sorted, onSort, title, className = '', children }) => (
  <th scope="col" aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined} className="p-0">
    <button
      type="button"
      title={title}
      onClick={onSort}
      className={`flex items-center w-full text-left uppercase select-none [&>svg]:shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${className}`}
    >
      {children}
    </button>
  </th>
);

export default SortableHeader;

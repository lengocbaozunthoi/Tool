import React from 'react';
import { UserPlus, X } from 'lucide-react';
import { SeatAssignmentRow, StudentRow } from '../../core/types';

interface SeatSlotProps {
  seatNumber: number;
  seat?: SeatAssignmentRow;
  student?: StudentRow;
  isDropReady: boolean;
  onDropStudent: () => void;
  onClickEmpty: () => void;
  onClear: (seatId: string) => void;
}

export const SeatSlot: React.FC<SeatSlotProps> = ({
  seatNumber,
  seat,
  student,
  isDropReady,
  onDropStudent,
  onClickEmpty,
  onClear,
}) => {
  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDropStudent}
      onClick={() => {
        if (!seat) onClickEmpty();
      }}
      className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition-colors ${
        student
          ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
          : isDropReady
          ? 'border-dashed border-blue-400 bg-blue-50/40 dark:bg-blue-950/30 cursor-pointer'
          : 'border-dashed border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/50'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
          Ghế {seatNumber}
        </span>
        {student ? (
          <div className="truncate">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {student.fullName}
            </span>{' '}
            <span className="text-slate-400 dark:text-slate-500">
              ({seat?.assignedBy === 'student' ? 'HS tự chọn' : 'GV xếp'})
            </span>
          </div>
        ) : (
          <span className="text-slate-400 dark:text-slate-500 inline-flex items-center gap-1">
            <UserPlus className="h-3 w-3" />
            Ghế trống
          </span>
        )}
      </div>

      {seat && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClear(seat.id);
          }}
          title="Hủy chỗ ngồi"
          className="text-slate-400 hover:text-red-600 p-0.5"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

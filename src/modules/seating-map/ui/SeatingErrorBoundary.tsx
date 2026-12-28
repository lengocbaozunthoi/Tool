import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { seatingMapModuleStore } from '../services/seatingStore';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

/**
 * ErrorBoundary độc lập của module `seating-map`:
 * Khoanh vùng mọi lỗi UI trong module Sơ đồ phòng máy mà không làm sập App Shell hay module khác.
 */
export class SeatingErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Lỗi hiển thị trong module Sơ đồ phòng máy.',
    };
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-red-900 dark:text-red-100">
                Đã cô lập sự cố tại Module Sơ đồ phòng máy (seating-map)
              </h3>
              <p className="text-xs text-red-700 dark:text-red-300">
                Các phân hệ khác (Sổ điểm TT27, Kết nối mạng, Giám sát lớp) vẫn hoạt động bình thường.
              </p>
              <div className="rounded-md border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-red-800 dark:text-red-300">
                {this.state.errorMessage}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Thử tải lại giao diện
            </button>
            <button
              type="button"
              onClick={() => {
                seatingMapModuleStore.resetToCleanData();
                this.setState({ hasError: false, errorMessage: '' });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Đặt lại dữ liệu sạch
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

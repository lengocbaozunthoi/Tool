import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

/**
 * ErrorBoundary độc lập cho Module Quản lý lớp (`class-monitor`).
 * Cô lập hoàn toàn sự cố render cục bộ, không làm gián đoạn các module khác.
 */
export class ClassMonitorErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message:
        error?.message ||
        'Đã xảy ra sự cố cục bộ trong giao diện Giám sát & Quản lý lớp.',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[class-monitor] Đã cô lập lỗi render:', error, info);
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-6 text-xs space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Đã cô lập sự cố tại Module Quản lý lớp (class-monitor)
              </h3>
              <p className="text-rose-700 dark:text-rose-300">
                {this.state.message}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Các module khác (Sổ điểm TT27, Sơ đồ phòng máy, Trình chiếu, Kết nối mạng) vẫn hoạt động bình thường.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 hover:bg-rose-700 px-3 py-1.5 font-semibold text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Khởi động lại khung giám sát</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

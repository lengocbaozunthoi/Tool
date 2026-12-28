import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface BoundaryProps {
  moduleId: string;
  moduleName: string;
  onRecover: () => void;
  onRollbackLatest: () => void;
  children: React.ReactNode;
}

interface BoundaryState {
  hasError: boolean;
  errorMsg: string;
}

export class ModuleErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      errorMsg: error.message || 'Lỗi thực thi không xác định trong module.',
    };
  }

  componentDidUpdate(prevProps: BoundaryProps): void {
    if (prevProps.moduleId !== this.props.moduleId && this.state.hasError) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/40 p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div className="flex-1 space-y-3">
              <div>
                <h3 className="text-base font-semibold text-red-900 dark:text-red-100">
                  Cô lập lỗi tại module: {this.props.moduleName}
                </h3>
                <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                  Module này đã gặp sự cố giao diện và được khoanh vùng an toàn. Lớp nghiệp vụ
                  và các module khác vẫn hoạt động bình thường.
                </p>
              </div>
              <div className="rounded border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-red-800 dark:text-red-300">
                Mã lỗi: {this.state.errorMsg}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, errorMsg: '' });
                    this.props.onRecover();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Khởi động lại module
                </button>
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, errorMsg: '' });
                    this.props.onRollbackLatest();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Khôi phục bản ổn định (Rollback)
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

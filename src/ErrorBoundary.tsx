import React from "react";

type ErrorBoundaryState = {
  hasError: boolean;
  message: string;
};

export default class ErrorBoundary extends React.Component<any, ErrorBoundaryState> {
  declare props: { children?: React.ReactNode };

  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Unknown rendering error",
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Application crashed:", error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    const { children } = this.props as { children?: React.ReactNode };

    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
            <div className="text-sm font-bold text-rose-700">页面出现运行错误</div>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              我们已经拦截了这次前端异常，页面不会继续白屏。你可以先刷新重试；如果问题持续出现，当前错误信息也会保留在控制台里便于继续排查。
            </p>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-600 break-all">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-600"
            >
              刷新并重试
            </button>
          </div>
        </div>
      );
    }

    return children;
  }
}

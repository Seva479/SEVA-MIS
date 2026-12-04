import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

function parseFriendlyError(error: Error): string {
  const raw = error?.message || '';
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.operationType) {
      if (parsed.error.toLowerCase().includes('permission') || parsed.error.toLowerCase().includes('insufficient')) {
        return 'You do not have permission to perform this cloud sync action. Please sign in with a verified account or contact your administrator.';
      }
      return 'A cloud sync error occurred while updating your workspace. Please reload and try again.';
    }
  } catch {
    // Non-JSON error message
  }
  return 'Something went wrong while loading SEVA MIS. Please reload the page to continue.';
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      friendlyMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      friendlyMessage: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('SEVA MIS ErrorBoundary caught error:', error, errorInfo);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, friendlyMessage: '' });
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 text-center">
            <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6 text-amber-600" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900 mb-2">
              Workspace interrupted
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              {this.state.friendlyMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload SEVA MIS
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

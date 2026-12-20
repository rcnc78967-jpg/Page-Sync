import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert3D, Rotate3D } from './Icons3D';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let displayMessage = error.message || 'មានបញ្ហាបច្ចេកទេសបានកើតឡើង។';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        displayMessage = `សកម្មភាពទិន្នន័យត្រូវបានបដិសេធ (${parsed.operationType}): ${parsed.error}`;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="animate-card-in card-hover-lift max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-lg">
            <div className="w-11 h-11 rounded-xl bg-red-50 flex items-center justify-center mb-4">
              <Alert3D className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mb-2">
              មានបញ្ហាក្នុងការដំណើរការកម្មវិធី
            </h2>
            <p className="text-sm text-slate-600 mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="btn-animated inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors shadow-sm"
            >
              <Rotate3D className="w-4 h-4" />
              សាកល្បងម្ដងទៀត
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

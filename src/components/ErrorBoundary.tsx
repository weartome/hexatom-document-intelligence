import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected interface error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8F8F6] dark:bg-[#121413]">
          <div className="max-w-md w-full bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Workspace encountered an error
            </h1>
            <p className="text-sm text-[#525A54] dark:text-[#9CA59E]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-4 text-sm font-medium rounded-md bg-[#1B5E3F] text-white hover:bg-[#144830] transition-colors"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

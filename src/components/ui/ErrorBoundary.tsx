import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { resetDemoState } from '../../utils/storage.ts';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Menangkap galat runtime React agar aplikasi tidak menampilkan layar kosong
 * dan tetap menyediakan pemulihan aman ke kondisi awal demo.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Terjadi kesalahan tak terduga pada tampilan.',
    };
  }

  override componentDidCatch(_error: unknown, _info: ErrorInfo): void {
    // Error sudah direkam ke state untuk ditampilkan dengan aman ke pengguna.
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  private handleResetDemo = () => {
    resetDemoState();
    window.location.reload();
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6 text-ink">
        <section
          role="alert"
          className="w-full max-w-md rounded-2xl border border-[#FBCACA] bg-white p-6 text-center shadow-xl"
        >
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-[#FBCACA] bg-danger-soft text-danger-ink">
            <AlertTriangle aria-hidden="true" className="size-6" />
          </div>
          <h1 className="text-base font-bold text-ink">Terjadi Gangguan Tampilan</h1>
          <p className="mt-1.5 text-sm text-[#5B5B73]">
            Data inventori Anda tetap aman di penyimpanan lokal. Coba muat ulang tampilan atau kembalikan data demo.
          </p>
          {this.state.message ? (
            <p className="mt-3 rounded-xl border border-[#FBCACA] bg-danger-soft px-3 py-2 text-xs text-danger-ink">
              {this.state.message}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="cta-tangerine inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white"
            >
              Muat Ulang Tampilan
            </button>
            <button
              type="button"
              onClick={this.handleResetDemo}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#D8D6E6] bg-white px-4 text-sm font-semibold text-ink hover:bg-surface-hover"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset Data Demo
            </button>
          </div>
        </section>
      </div>
    );
  }
}

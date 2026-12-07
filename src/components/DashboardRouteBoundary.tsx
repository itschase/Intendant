import { Component, Suspense, type ReactNode } from 'react';
import { DashboardLoadingSkeleton } from '@/components/StateScreens';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DashboardModuleLoadError } from '@/lib/dashboard-module';

type Failure = 'module' | 'render';

export class DashboardRouteBoundary extends Component<
  { label: string; children: ReactNode },
  { failure: Failure | null; triedAgain: boolean }
> {
  state: { failure: Failure | null; triedAgain: boolean } = { failure: null, triedAgain: false };

  static getDerivedStateFromError(error: unknown): { failure: Failure } {
    return { failure: error instanceof DashboardModuleLoadError ? 'module' : 'render' };
  }

  render() {
    const { failure, triedAgain } = this.state;
    if (failure) {
      const reload = failure === 'module' || triedAgain;
      return (
        <Alert variant="destructive">
          <AlertTitle>Could not load {this.props.label}</AlertTitle>
          <AlertDescription>
            {reload && <p>Refresh to reopen this workspace. Unsaved changes may be lost.</p>}
            {reload ? (
              <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
                Refresh page
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => this.setState({ failure: null, triedAgain: true })}>
                Try again
              </Button>
            )}
          </AlertDescription>
        </Alert>
      );
    }
    return <Suspense fallback={<DashboardLoadingSkeleton />}>{this.props.children}</Suspense>;
  }
}

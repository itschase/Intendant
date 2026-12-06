import { Component, Suspense, type ReactNode } from 'react';
import { DashboardLoadingSkeleton } from '@/components/StateScreens';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export class DashboardRouteBoundary extends Component<
  { label: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Alert variant="destructive">
          <AlertTitle>Could not load {this.props.label}</AlertTitle>
          <AlertDescription>
            <p>Refresh this page to load the latest version.</p>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              Refresh page
            </Button>
          </AlertDescription>
        </Alert>
      );
    }
    return <Suspense fallback={<DashboardLoadingSkeleton />}>{this.props.children}</Suspense>;
  }
}

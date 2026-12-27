import React, { Suspense, lazy, type ComponentType } from 'react';

const Loading: React.FC = () => (
  <div role="status" aria-label="Loading page" className="flex justify-center items-center min-h-[400px]">
    <div className="animate-spin motion-reduce:animate-none rounded-full h-8 w-8 border-b-2 border-indigo-600" />
  </div>
);

/** After an update the server no longer has the files that a tab opened before it asks for. */
const NotLoaded: React.FC = () => (
  <div role="alert" className="flex flex-col justify-center items-center gap-4 min-h-[400px] px-4 text-center">
    <p className="text-sm text-slate-900 dark:text-slate-200">
      This page could not be loaded. resoFlow may have been updated, or the server cannot be reached.
    </p>
    <button type="button" onClick={() => window.location.reload()} className="btn-primary text-sm">
      Reload
    </button>
  </div>
);

/** A page whose code is fetched when it is first opened, so that signing in does not wait for the plots. */
export function lazyPage(load: () => Promise<{ default: ComponentType }>): React.FC {
  const Page = lazy(() =>
    load().catch((err: unknown) => {
      console.error('Loading a page failed:', err);
      return { default: NotLoaded };
    })
  );
  return function LazyPage() {
    return (
      <Suspense fallback={<Loading />}>
        <Page />
      </Suspense>
    );
  };
}

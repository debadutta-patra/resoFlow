import { useEffect } from 'react';

/** Names the browser tab after the page. Leave the name out while it is still loading. */
export function usePageTitle(name?: string | null) {
  useEffect(() => {
    document.title = name ? `${name} | resoFlow` : 'resoFlow';
  }, [name]);
}

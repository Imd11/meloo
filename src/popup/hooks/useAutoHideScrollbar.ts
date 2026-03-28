import { useEffect, useRef, useState } from 'react';

const HIDE_DELAY_MS = 900;

export function useAutoHideScrollbar() {
  const [isScrollbarVisible, setIsScrollbarVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  const showScrollbar = () => {
    setIsScrollbarVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setIsScrollbarVisible(false);
      hideTimerRef.current = null;
    }, HIDE_DELAY_MS);
  };

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  return {
    scrollbarClassName: `auto-hide-scrollbar${isScrollbarVisible ? ' is-scrolling' : ''}`,
    handleScroll: showScrollbar,
  };
}

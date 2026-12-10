import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import './scroll-tabs.css';

export function useScrollTabs(items: readonly unknown[], selected: number) {
  const tabStrip = useRef<HTMLDivElement>(null);
  const [tabScroll, setTabScroll] = useState({ overflow: false, previous: false, next: false });
  const updateTabScroll = useCallback(() => {
    const strip = tabStrip.current;
    if (!strip?.parentElement) return;
    const overflow = strip.scrollWidth - strip.parentElement.clientWidth > 1;
    const previous = overflow && strip.scrollLeft > 1;
    const next = overflow && strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
    setTabScroll(current => current.overflow === overflow && current.previous === previous && current.next === next
      ? current : { overflow, previous, next });
  }, []);

  useLayoutEffect(() => {
    const strip = tabStrip.current;
    if (!strip?.parentElement) return;
    updateTabScroll();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateTabScroll);
      return () => window.removeEventListener('resize', updateTabScroll);
    }
    const observer = new ResizeObserver(updateTabScroll);
    observer.observe(strip.parentElement);
    observer.observe(strip);
    for (const tab of strip.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [items, updateTabScroll]);

  function scrollTabs(direction: 'previous' | 'next') {
    const strip = tabStrip.current;
    if (!strip) return;
    const { left } = strip.getBoundingClientRect();
    const position = strip.scrollLeft;
    const starts = Array.from(strip.children, tab => tab.getBoundingClientRect().left - left + position);
    const target = direction === 'previous'
      ? starts.reverse().find(start => start < position - 1) ?? 0
      : starts.find(start => start > position + 1) ?? strip.scrollWidth;
    strip.scrollTo({ left: target });
  }
  useLayoutEffect(() => {
    const strip = tabStrip.current;
    const tab = strip?.children[selected];
    if (!strip || !tab) return;
    const view = strip.getBoundingClientRect();
    const bounds = tab.getBoundingClientRect();
    if (bounds.left < view.left) strip.scrollLeft += bounds.left - view.left;
    else if (bounds.right > view.right) strip.scrollLeft += bounds.right - view.right;
  }, [items, selected, tabScroll.overflow]);
  return { tabStrip, tabScroll, updateTabScroll, scrollTabs };
}

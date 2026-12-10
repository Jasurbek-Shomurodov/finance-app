"use client";
import { useCallback, useRef, type ComponentPropsWithoutRef } from 'react';

/** A side column beside a longer one stays on screen while the page scrolls, so the long column never runs beside a
 * blank strip. The ref publishes the column's height as `--side-height`; the `.sticky-side` rule (app/styles/shell.css)
 * pins a column that fits the screen under the top bar, and lets a taller one scroll with the page until its foot
 * shows, then holds it there. */
export function useStickySide<T extends HTMLElement>() {
 const stop = useRef<(() => void) | undefined>(undefined);
 return useCallback((node: T | null) => { stop.current?.(); stop.current = node ? watchSideHeight(node) : undefined; }, []);
}

/** Publishes `node`'s height as `--side-height` now and whenever it changes; returns the way to stop. */
export function watchSideHeight(node: HTMLElement): (() => void) | undefined {
 if (typeof ResizeObserver === 'undefined') return undefined;
 const publish = () => node.style.setProperty('--side-height', `${node.offsetHeight}px`);
 const observer = new ResizeObserver(publish);
 observer.observe(node);
 publish();
 return () => observer.disconnect();
}

type Props = ComponentPropsWithoutRef<'div'> & { as?: 'div' | 'aside' };

/** A page's side column beside a longer one, kept on screen by `useStickySide`. Its stylesheet drops the pin where the
 * page falls to one column. */
export function StickySide({ as: Tag = 'div', className, ...props }: Props) {
 const ref = useStickySide<HTMLDivElement>();
 return <Tag ref={ref} className={className ? `sticky-side ${className}` : 'sticky-side'} {...props}/>;
}

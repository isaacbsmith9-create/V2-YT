import type { AnchorHTMLAttributes, ReactNode } from 'react';

/** Hash-based link. Routes are '#/today', '#/plan', ... so the app needs no router dependency. */
export function Link({ to, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; children: ReactNode }) {
  return <a href={`#${to}`} {...rest}>{children}</a>;
}

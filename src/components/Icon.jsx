import { memo } from 'react';
import sprite from '../assets/icons.svg?raw';

// Static, bundled SVG sprite (trusted local asset). Rendered once at the app root.
export function IconSprite() {
  return <div hidden dangerouslySetInnerHTML={{ __html: sprite }} />;
}

// Memoized: icons take only strings, and there are hundreds on the page; a parent's re-render
// (progress during an import) no longer re-renders each of them.
export const Icon = memo(function Icon({ name, className = '' }) {
  return (
    <svg className={`icon ${className}`.trim()} aria-hidden="true" focusable="false">
      <use href={`#i-${name}`} />
    </svg>
  );
});

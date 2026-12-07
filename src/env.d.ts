/// <reference types="astro/client" />

// `pnpm typecheck` runs plain tsc over the .ts and .tsx files, which doesn't
// read .astro files: an imported component is typed loosely here.
declare module '*.astro' {
  const component: (props: Record<string, unknown>) => unknown;
  export default component;
}

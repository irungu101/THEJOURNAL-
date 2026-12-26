declare module 'jest-axe' {
  import type { AxeResults, RunOptions } from 'axe-core'

  export function axe(
    container: Element | Document | string,
    options?: RunOptions,
  ): Promise<AxeResults>
}

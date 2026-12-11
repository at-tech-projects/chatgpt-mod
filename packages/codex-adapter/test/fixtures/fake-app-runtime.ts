/**
 * Stands for the app's bundler runtime module: a page module script exporting the require
 * function whose `c` property is the module cache (rspack/webpack shape). The adapter imports
 * it by URL; the test fills the cache.
 */
let cache: unknown = null

/** @public Read by the adapter through a dynamic import of this file's URL. */
export const __webpack_require__ = {
  get c(): unknown {
    return cache
  },
}

export const setFakeModules = (modules: unknown) => {
  cache = modules
}

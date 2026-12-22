module.exports = [{
  files: ['**/*.js'],
  languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: {
    window: 'readonly', innerHeight: 'readonly', innerWidth: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly', localStorage: 'readonly', history: 'readonly', console: 'readonly',
    fetch: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
    AbortController: 'readonly', Intl: 'readonly', crypto: 'readonly', Blob: 'readonly', File: 'readonly', FileReader: 'readonly', Image: 'readonly', XMLHttpRequest: 'readonly',
    IntersectionObserver: 'readonly', ResizeObserver: 'readonly', matchMedia: 'readonly', confirm: 'readonly', prompt: 'readonly', alert: 'readonly',
    createImageBitmap: 'readonly', requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', OffscreenCanvas: 'readonly', DOMParser: 'readonly',
    getComputedStyle: 'readonly', CSS: 'readonly', Event: 'readonly', CustomEvent: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', Response: 'readonly', DecompressionStream: 'readonly', HTMLElement: 'readonly', screen: 'readonly', Node: 'readonly',
    performance: 'readonly', requestIdleCallback: 'readonly', queueMicrotask: 'readonly', structuredClone: 'readonly', btoa: 'readonly', atob: 'readonly', DataTransfer: 'readonly', HTMLCanvasElement: 'readonly', MediaRecorder: 'readonly', MediaStream: 'readonly' } },
  rules: { 'no-undef': 'error', 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }], 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-const-assign': 'error', 'no-use-before-define': 'off', 'no-dupe-else-if': 'error', 'no-unreachable': 'warn', 'no-func-assign': 'error', 'no-self-assign': 'warn' }
}];

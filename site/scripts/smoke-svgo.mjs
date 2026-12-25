import { optimize } from 'svgo';

// Exercise the overridden css-select/css-what/domutils graph through SVGO's
// public API. The selector and class-to-style paths are the compatibility
// boundary; element-to-path conversion is an intentional SVGO optimization.
const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
  <style>.primary { fill: #ff0000; }</style>
  <rect class="primary" width="10" height="10" />
</svg>`;
const result = optimize(input, { multipass: true });

if (result.error) {
  throw new Error(result.error);
}
if (!result.data.includes('<svg') || !result.data.includes('viewBox="0 0 10 10"')) {
  throw new Error(`SVGO returned an invalid SVG document: ${result.data}`);
}
if (!result.data.includes('fill:red') || !result.data.includes('<path')) {
  throw new Error(`SVGO did not resolve and optimize the styled rectangle: ${result.data}`);
}

console.log('SVGO dependency override smoke passed.');

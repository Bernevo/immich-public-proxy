# Photo Sphere Viewer bundle

Used by `app/src/client/sphere.ts` to show 360° photos (photo spheres).

- `photo-sphere-viewer.esm.js`: @photo-sphere-viewer/core 5.15.1 and
  @photo-sphere-viewer/gyroscope-plugin 5.15.1 with three.js 0.185.1, bundled
  into one minified ES module (all MIT licensed; licence headers at the end of
  the file).
- `photo-sphere-viewer.css`: `@photo-sphere-viewer/core/index.css`.

Rebuild:

```sh
npm i @photo-sphere-viewer/core @photo-sphere-viewer/gyroscope-plugin esbuild
printf "export { Viewer } from '@photo-sphere-viewer/core'\nexport { GyroscopePlugin } from '@photo-sphere-viewer/gyroscope-plugin'\n" > entry.js
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=eof --outfile=photo-sphere-viewer.esm.js
cp node_modules/@photo-sphere-viewer/core/index.css photo-sphere-viewer.css
```

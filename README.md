# Nametag generator

A page that turns a name into a 3D-printable name tag and downloads it as an STL file. It runs in your browser, and the names, fonts and SVG files you give it stay there.

## Run it

You need [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

Open the address it prints.

## Modes

- **Plate**: raised text on a flat plate, with or without a frame, and with an optional ribbon hole. An uploaded SVG can be a decoration next to the name or the shape of the plate.
- **Letters only**: just the letters, with an optional ribbon ring and an optional backing that holds separate letters together. An uploaded SVG can be a decoration next to the name.
- **SVG only**: your uploaded SVG printed on its own as a solid shape, with an optional ribbon ring.

If a model would come out in several loose pieces, the page says so before you download it.

## Your own fonts

Put `.ttf` or `.otf` files in `fonts/`. Git ignores them. The dev server lists them next to the bundled fonts, and `bun run build` always leaves them out. A font with a personal-use licence therefore stays on your machine.

## Tests and samples

```sh
bun run test
bun run sample
```

The sample script writes three STL files to `out/` and prints the size, piece count and warnings for each. It uses Pacifico unless the personal font named at the top of `scripts/sample.ts` is in `fonts/`.

## Bundled fonts

Pacifico, Merriweather and Roboto come from the [Fontsource](https://fontsource.org) packages. All three are under the SIL Open Font License 1.1, and each package includes its licence text.

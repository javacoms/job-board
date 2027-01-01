import { plugin } from "bun";
import path from "path";
import { mkdir, writeFile } from "fs/promises";

// Tailwind CSS plugin for Bun bundler
const tailwindPlugin = {
  name: "tailwind-css",
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, async (args) => {
      // Use bun's native css handling via postcss-like transform
      const { default: postcss } = await import("postcss");
      const { default: tailwindcss } = await import("tailwindcss");
      const css = await Bun.file(args.path).text();
      const result = await postcss([tailwindcss]).process(css, {
        from: args.path,
      });
      return {
        contents: result.css,
        loader: "text",
      };
    });
  },
};

const outdir = path.join(import.meta.dir, "dist");
await mkdir(outdir, { recursive: true });

// Process CSS with Bun's built-in Tailwind support
const cssResult = await Bun.build({
  entrypoints: [path.join(import.meta.dir, "src/theme.css")],
  outdir,
  naming: "[name]-[hash].[ext]",
  minify: true,
});

let cssFile = "";
for (const output of cssResult.outputs) {
  cssFile = path.basename(output.path);
}

// Build JS bundle
const result = await Bun.build({
  entrypoints: [path.join(import.meta.dir, "src/main.tsx")],
  outdir,
  target: "browser",
  format: "esm",
  splitting: false,
  minify: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  naming: "[name]-[hash].[ext]",
});

if (!result.success) {
  for (const msg of result.logs) {
    console.error(msg);
  }
  process.exit(1);
}

let jsFile = "";
for (const output of result.outputs) {
  if (output.path.endsWith(".js")) {
    jsFile = path.basename(output.path);
  }
}

// Write index.html referencing hashed assets
const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <link rel="icon" href="data:," />
    <title>职位汇总</title>
    ${cssFile ? `<link rel="stylesheet" href="/${cssFile}" />` : ""}
    <script type="module" src="/${jsFile}"></script>
  </head>
  <body>
    <div id="root" data-app-root=""></div>
  </body>
</html>
`;

await writeFile(path.join(outdir, "index.html"), html);
console.log("Client built:", outdir);
console.log("  JS :", jsFile);
console.log("  CSS:", cssFile);

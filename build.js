// Builds dist/index.html from src/template.html + content/<category>/*.mdx
//
// - Each folder in content/ is a category. Put <!-- mdx:<folder> --> in the
//   template where that category's list items should go.
// - Each .mdx file becomes one <li><button> that opens a <dialog> (no js needed
//   in the browser, it uses the html command/commandfor attributes).
// - Frontmatter: title (required), date (YYYY-MM-DD, used for sorting), link.

import { readdir, readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, basename } from "node:path";
import { evaluate } from "@mdx-js/mdx";
import remarkFrontmatter from "remark-frontmatter";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import remarkGfm from "remark-gfm";
import * as runtime from "react/jsx-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const CONTENT = "content";
const OUT = "dist";

const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// links inside mdx bodies open in a new tab, like the rest of the site
const components = { a: (props) => createElement("a", { ...props, target: "_blank" }) };

let template = await readFile("src/template.html", "utf8");
const dialogs = [];

for (const category of (await readdir(CONTENT, { withFileTypes: true })).filter((d) => d.isDirectory())) {
    const dir = join(CONTENT, category.name);
    const entries = [];

    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".mdx"))) {
        const source = await readFile(join(dir, file), "utf8");
        const { default: Content, frontmatter = {} } = await evaluate(source, {
            ...runtime,
            remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkGfm],
        });
        if (!frontmatter.title) throw new Error(`${dir}/${file} is missing a title in its frontmatter`);

        entries.push({
            id: `${category.name}-${basename(file, ".mdx")}`,
            ...frontmatter,
            date: frontmatter.date ? new Date(frontmatter.date).toISOString().slice(0, 10) : "",
            body: renderToStaticMarkup(createElement(Content, { components })),
        });
    }

    entries.sort((a, b) => b.date.localeCompare(a.date)); // newest first

    const items = entries
        .map((e) => `<li><button commandfor="${e.id}" command="show-modal">${esc(e.title)}</button></li>`)
        .join("\n            ");

    for (const e of entries) {
        const meta = [e.date, e.link && `<a href="${esc(e.link)}" target="_blank">${esc(e.link)}</a>`]
            .filter(Boolean)
            .join(" · ");
        dialogs.push(`<dialog id="${e.id}" closedby="any">
            <h4>${esc(e.title)}</h4>
            ${meta ? `<p><small>${meta}</small></p>` : ""}
            ${e.body}
            <button commandfor="${e.id}" command="close">[close]</button>
        </dialog>`);
    }

    const marker = `<!-- mdx:${category.name} -->`;
    if (!template.includes(marker)) console.warn(`warning: no ${marker} in template, skipping ${dir}`);
    template = template.replace(marker, items);
}

template = template.replace("<!-- mdx:dialogs -->", dialogs.join("\n\n        "));

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "index.html"), template);
if (existsSync("CNAME")) await copyFile("CNAME", join(OUT, "CNAME"));
console.log(`built ${OUT}/index.html (${dialogs.length} dialogs)`);

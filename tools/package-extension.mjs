import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";

const folder = "zhaixing-extension";
const source = new URL("../extension/" + folder + "/", import.meta.url);
const target = new URL("../web/public/rednoter-extension.zip", import.meta.url);
const files = Object.fromEntries(readdirSync(source).filter(name => /\.(?:js|json|html|css|png|txt)$/.test(name))
  .map(name => [folder + "/" + name, readFileSync(new URL(name, source))]));
const manifest = JSON.parse(files[folder + "/manifest.json"].toString());
assert(files[folder + "/" + manifest.side_panel.default_path]);
const zip = zipSync(files, { level: 9, mtime: new Date(2020, 0, 1) });
for (const [file, data] of Object.entries(unzipSync(zip))) assert(files[file].equals(data));
writeFileSync(target, zip);
console.log("已打包", manifest.name, manifest.version, Object.keys(files).length, "个文件");


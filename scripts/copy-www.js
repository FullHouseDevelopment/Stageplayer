const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const www = path.join(root, "www");

function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www);

["index.html", "sw.js", "manifest.webmanifest"].forEach((file) => {
  copy(path.join(root, file), path.join(www, file));
});
copy(path.join(root, "css"), path.join(www, "css"));
copy(path.join(root, "js"), path.join(www, "js"));
copy(path.join(root, "icons"), path.join(www, "icons"));
copy(path.join(root, "fonts"), path.join(www, "fonts"));
console.log("www ready");

// Membuat daftar lagu dari isi folder public/sound setiap kali deploy.
const fs = require("fs");
const dir = "public/sound";
fs.mkdirSync(dir, { recursive: true });
const files = fs.readdirSync(dir).filter((f) => /\.(mp3|ogg|wav|m4a)$/i.test(f)).sort();
fs.writeFileSync(`${dir}/list.json`, JSON.stringify(files));
console.log(`sound: ${files.length} lagu`);

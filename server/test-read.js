// server/test-read.js
// Usage: node test-read.js "C:\path\to\test-bill.jpg"
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];

if (!file || !fs.existsSync(file)) {
  console.log('Give a real picture path. Example:');
  console.log('node test-read.js "C:\\Users\\Manushree\\Pictures\\bill.jpg"');
  process.exit(1);
}

const types = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const mimeType = types[path.extname(file).toLowerCase()];

if (!mimeType) {
  console.log('Only .jpg, .png or .webp pictures.');
  process.exit(1);
}

const image = fs.readFileSync(file).toString('base64');
console.log(`Sending ${(image.length / 1024).toFixed(0)} KB ...`);

const started = Date.now();

try {
  const response = await fetch('http://localhost:5000/api/read-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, mimeType }),
  });

  const data = await response.json();
  console.log(`Status ${response.status} in ${Date.now() - started} ms`);
  console.log(JSON.stringify(data, null, 2));
} catch (error) {
  console.log('Could not reach the server. Is "npm run dev" running?');
}
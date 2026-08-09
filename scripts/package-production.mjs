import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const destination = path.join(root, 'output', 'production', 'astralrift');

fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(destination, { recursive: true });
fs.cpSync(path.join(root, 'dist'), destination, { recursive: true });
const rootHtaccess = path.join(root, '.htaccess');
if (fs.existsSync(rootHtaccess)) {
  fs.copyFileSync(rootHtaccess, path.join(destination, '.htaccess'));
}
fs.cpSync(path.join(root, 'api'), path.join(destination, 'api'), {
  recursive: true,
  filter(source) {
    return path.basename(source) !== 'config.local.php';
  },
});
fs.mkdirSync(path.join(destination, 'data'), { recursive: true });
fs.copyFileSync(path.join(root, 'data', 'reward-cards.json'), path.join(destination, 'data', 'reward-cards.json'));
fs.copyFileSync(path.join(root, 'data', 'vector-modifiers.json'), path.join(destination, 'data', 'vector-modifiers.json'));

console.log(`Production package created at ${destination}`);

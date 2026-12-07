// VS Code's terminal sets ELECTRON_RUN_AS_NODE, which makes Electron boot as plain Node.
const { spawn } = require('child_process');
const path = require('path');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

// Optional argument: another Electron entry script (e.g. scripts/build-icons.js).
const entry = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');

spawn(electron, [entry], { env, stdio: 'inherit', windowsHide: false })
  .on('exit', (code) => process.exit(code ?? 0));

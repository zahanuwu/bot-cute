const { spawn } = require("child_process");
function runBot(dir) {
  const p = spawn("node", ["index.js"], { cwd: dir, stdio: "inherit", env: process.env });
  p.on("exit", (code) => { console.log(dir + " exited with " + code + ", restarting..."); setTimeout(() => runBot(dir), 3000); });
}
runBot("bot-welcome");
runBot("bot-room");

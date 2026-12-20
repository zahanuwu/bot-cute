const { spawn } = require("child_process");

function runBot(dir, customPort) {
  const botEnv = { ...process.env };
  if (customPort) botEnv.PORT = String(customPort);

  const p = spawn("node", ["index.js"], { cwd: dir, stdio: "inherit", env: botEnv });
  p.on("exit", (code) => {
    console.log(dir + " exited with " + code + ", restarting...");
    setTimeout(() => runBot(dir, customPort), 3000);
  });
}

// bot-welcome chạy cổng nội bộ 3001, nhường cổng chính của Render (10000) cho bot-room
runBot("bot-welcome", 3001);
runBot("bot-room");

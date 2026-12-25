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

runBot("bot-welcome", 3001);
runBot("bot-automod", 3002);

if (process.env.ENABLE_PRICECHECK === "true") {
  runBot("bot-pricecheck", 3003);
}

runBot("bot-bulkrole");
runBot("bot-room");

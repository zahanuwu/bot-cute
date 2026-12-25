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

// bot-welcome chạy cổng nội bộ 3001, bot-automod chạy 3002, bot-pricecheck chạy 3003, bot-bulkrole chạy 3004, nhường cổng chính của Render cho bot-room
runBot("bot-welcome", 3001);
runBot("bot-automod", 3002);

if (process.env.ENABLE_PRICECHECK === "true") {
  console.log("[start.js] Starting bot-pricecheck on port 3003...");
  runBot("bot-pricecheck", 3003);
} else {
  console.log("[start.js] bot-pricecheck skipped (ENABLE_PRICECHECK != true)");
}

if (process.env.ENABLE_BULKROLE === "true") {
  console.log("[start.js] Starting bot-bulkrole on port 3004...");
  runBot("bot-bulkrole", 3004);
} else {
  console.log("[start.js] bot-bulkrole skipped (ENABLE_BULKROLE != true)");
}

runBot("bot-room");

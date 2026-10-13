import { parentPort, workerData } from "node:worker_threads";
import { LocalDatabase } from "../apps/api/dist/local-data/database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";

if (!parentPort) throw new Error("Concurrent writer requires a worker port.");

const db = LocalDatabase.getInstance().db;
const repository = new TasksRepository();

parentPort.postMessage({ type: "ready" });
await new Promise((resolve) => {
  parentPort.once("message", (message) => {
    if (message?.type === "start") resolve();
  });
});

try {
  for (let index = 0; index < workerData.writesPerWorker; index += 1) {
    repository.create(workerData.ownerId, {
      title: `Concurrent worker ${workerData.workerId} task ${index}`,
      priority: index % 2 === 0 ? "high" : "medium",
    });
  }
  parentPort.postMessage({
    type: "written",
    count: workerData.writesPerWorker,
  });
} catch (error) {
  parentPort.postMessage({
    type: "failed",
    error: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
} finally {
  db.close();
  parentPort.close();
}
